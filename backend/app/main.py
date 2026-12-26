import os
import uuid
from typing import Literal, Optional

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from sqlalchemy import create_engine, text

from app.audit import write_audit_log
from app.security import (
    create_access_token,
    decode_access_token,
    decrypt_note,
    encrypt_note,
    hash_password,
    pseudonymize_patient,
    verify_password,
)

ENV = os.getenv("ENV", "development").lower()
IS_PROD = ENV == "production"

DB_USER = os.getenv("POSTGRES_USER", "trial_app")
DB_PASSWORD = os.getenv("POSTGRES_PASSWORD", "")
DB_NAME = os.getenv("POSTGRES_DB", "clinical_trial")
DATABASE_URL = f"postgresql://{DB_USER}:{DB_PASSWORD}@db:5432/{DB_NAME}"

engine = create_engine(DATABASE_URL, pool_pre_ping=True)

limiter = Limiter(key_func=get_remote_address)
app = FastAPI(
    title="Secure Clinical Trial Platform API",
    docs_url=None if IS_PROD else "/docs",
    redoc_url=None if IS_PROD else "/redoc",
    openapi_url=None if IS_PROD else "/openapi.json",
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

bearer_scheme = HTTPBearer()


# ---------- Schemas ----------
class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)
    role: Literal["DOCTOR", "SPONSOR_ANALYST"]
    site_id: Optional[str] = Field(default=None, max_length=64)


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class SubmissionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_identifier: str = Field(min_length=2, max_length=128)
    dosage_mg: int = Field(gt=0, le=10000)
    adverse_event: bool = False
    severity: Literal["NONE", "MILD", "MODERATE", "SEVERE"] = "NONE"
    notes: str = Field(min_length=1, max_length=2000)


# ---------- Auth / RBAC Dependencies ----------
def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme)) -> dict:
    try:
        payload = decode_access_token(credentials.credentials)
        return {"id": payload["sub"], "role": payload["role"]}
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")


def require_role(*allowed_roles: str):
    def _checker(request: Request, user: dict = Depends(get_current_user)) -> dict:
        if user["role"] not in allowed_roles:
            with engine.begin() as conn:
                write_audit_log(
                    conn,
                    action="ACCESS_DENIED",
                    actor_id=user["id"],
                    actor_role=user["role"],
                    resource_id=request.url.path,
                    source_ip=get_remote_address(request),
                )
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
        return user
    return _checker


# ---------- Endpoints ----------
@app.get("/health")
def health_check():
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"status": "ok", "db": "connected"}
    except Exception:
        raise HTTPException(status_code=503, detail="Database unavailable")


@app.post("/auth/register", status_code=201)
@limiter.limit("10/minute")
def register(request: Request, body: RegisterRequest):
    user_id = str(uuid.uuid4())
    pw_hash = hash_password(body.password)
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO users (id, email, password_hash, role, site_id)
                    VALUES (:id, :email, :password_hash, :role, :site_id)
                    """
                ),
                {
                    "id": user_id,
                    "email": body.email.lower(),
                    "password_hash": pw_hash,
                    "role": body.role,
                    "site_id": body.site_id,
                },
            )
            write_audit_log(
                conn,
                action="USER_REGISTERED",
                actor_id=user_id,
                actor_role=body.role,
                resource_id=user_id,
                source_ip=get_remote_address(request),
            )
    except Exception:
        raise HTTPException(status_code=409, detail="Email already registered")
    return {"id": user_id, "role": body.role}


@app.post("/auth/login")
@limiter.limit("5/minute")
def login(request: Request, body: LoginRequest):
    ip = get_remote_address(request)
    auth_failed = False
    with engine.begin() as conn:
        row = conn.execute(
            text("SELECT id, password_hash, role FROM users WHERE email = :email"),
            {"email": body.email.lower()},
        ).fetchone()
        if not row or not verify_password(body.password, row[1]):
            write_audit_log(
                conn,
                action="LOGIN_FAILED",
                actor_id=str(row[0]) if row else None,
                actor_role=row[2] if row else None,
                source_ip=ip,
                details={"email": body.email.lower()},
            )
            auth_failed = True
        else:
            user_id, _, role = str(row[0]), row[1], row[2]
            write_audit_log(conn, action="LOGIN_SUCCESS", actor_id=user_id, actor_role=role, source_ip=ip)

    if auth_failed:
        raise HTTPException(status_code=401, detail="Invalid credentials")

    token = create_access_token(user_id=user_id, role=role)
    return {"access_token": token, "token_type": "bearer", "role": role}



@app.post("/submissions", status_code=201)
@limiter.limit("20/minute")
def create_submission(
    request: Request,
    body: SubmissionCreate,
    user: dict = Depends(require_role("DOCTOR")),
):
    sub_id = str(uuid.uuid4())
    subject_code = pseudonymize_patient(body.patient_identifier)
    encrypted_notes = encrypt_note(body.notes)

    with engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO submissions (id, doctor_id, subject_code, dosage_mg, adverse_event, severity, encrypted_notes)
                VALUES (:id, :doctor_id, :subject_code, :dosage_mg, :adverse_event, :severity, :encrypted_notes)
                """
            ),
            {
                "id": sub_id,
                "doctor_id": user["id"],
                "subject_code": subject_code,
                "dosage_mg": body.dosage_mg,
                "adverse_event": body.adverse_event,
                "severity": body.severity,
                "encrypted_notes": encrypted_notes,
            },
        )
        write_audit_log(
            conn,
            action="SUBMISSION_CREATED",
            actor_id=user["id"],
            actor_role=user["role"],
            resource_id=sub_id,
            source_ip=get_remote_address(request),
            details={"subject_code": subject_code, "adverse_event": body.adverse_event},
        )
    return {"id": sub_id, "subject_code": subject_code}


@app.get("/submissions/{submission_id}")
def get_submission(
    request: Request,
    submission_id: str,
    user: dict = Depends(require_role("DOCTOR")),
):
    """Doctor-only read with BOLA check: doctors can only access their own records."""
    bola_blocked = False
    with engine.begin() as conn:
        row = conn.execute(
            text(
                """
                SELECT id, doctor_id, subject_code, dosage_mg, adverse_event, severity, encrypted_notes, created_at
                FROM submissions WHERE id = :id
                """
            ),
            {"id": submission_id},
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Submission not found")
        if str(row[1]) != user["id"]:
            write_audit_log(
                conn,
                action="BOLA_BLOCKED",
                actor_id=user["id"],
                actor_role=user["role"],
                resource_id=submission_id,
                source_ip=get_remote_address(request),
            )
            bola_blocked = True
        else:
            notes = decrypt_note(bytes(row[6]))
            result = {
                "id": str(row[0]),
                "subject_code": row[2],
                "dosage_mg": row[3],
                "adverse_event": row[4],
                "severity": row[5],
                "notes": notes,
                "created_at": row[7].isoformat(),
            }

    if bola_blocked:
        raise HTTPException(status_code=403, detail="Not authorized to access this submission")

    return result


@app.get("/sponsor/submissions")
def sponsor_overview(
    request: Request,
    user: dict = Depends(require_role("SPONSOR_ANALYST", "ADMIN")),
):
    """Sponsor view: returns only pseudonymized, non-note clinical trial data."""
    with engine.begin() as conn:
        rows = conn.execute(
            text(
                """
                SELECT id, subject_code, dosage_mg, adverse_event, severity, created_at
                FROM submissions ORDER BY created_at DESC LIMIT 100
                """
            )
        ).fetchall()
        write_audit_log(
            conn,
            action="SPONSOR_EXPORT",
            actor_id=user["id"],
            actor_role=user["role"],
            source_ip=get_remote_address(request),
            details={"row_count": len(rows)},
        )
    return [
        {
            "id": str(r[0]),
            "subject_code": r[1],
            "dosage_mg": r[2],
            "adverse_event": r[3],
            "severity": r[4],
            "created_at": r[5].isoformat(),
        }
        for r in rows
    ]

@app.get("/submissions")
def list_my_submissions(
    request: Request,
    user: dict = Depends(require_role("DOCTOR")),
):
    """Doctor-only list: returns metadata for the logged-in doctor's own records (no decrypted notes)."""
    with engine.begin() as conn:
        rows = conn.execute(
            text(
                """
                SELECT id, subject_code, dosage_mg, adverse_event, severity, created_at
                FROM submissions
                WHERE doctor_id = :doctor_id
                ORDER BY created_at DESC
                LIMIT 100
                """
            ),
            {"doctor_id": user["id"]},
        ).fetchall()
    return [
        {
            "id": str(r[0]),
            "subject_code": r[1],
            "dosage_mg": r[2],
            "adverse_event": r[3],
            "severity": r[4],
            "created_at": r[5].isoformat(),
        }
        for r in rows
    ]

@app.get("/audit/verify")
def verify_audit_chain(user: dict = Depends(require_role("ADMIN"))):
    """Recompute every prev_hash -> entry_hash link in audit_logs."""
    genesis = "0" * 64
    with engine.begin() as conn:
        rows = conn.execute(
            text(
                """
                SELECT id, actor_id, actor_role, action, resource_id, source_ip, details, prev_hash, entry_hash
                FROM audit_logs
                ORDER BY id ASC
                """
            )
        ).fetchall()

    expected_prev = genesis
    for idx, r in enumerate(rows, start=1):
        row_id, actor_id, actor_role, action, resource_id, source_ip, details, prev_hash, entry_hash = r
        if prev_hash != expected_prev:
            return {
                "valid": False,
                "checked": idx,
                "broken_id": int(row_id),
                "reason": "prev_hash mismatch (chain break)",
            }

        details_json = json.dumps(details or {}, sort_keys=True)
        actor_id_val = str(actor_id) if actor_id is not None else None
        source_ip_val = str(source_ip) if source_ip is not None else None
        payload_str = f"{prev_hash}|{actor_id_val}|{actor_role}|{action}|{resource_id}|{source_ip_val}|{details_json}"
        recomputed = hashlib.sha256(payload_str.encode("utf-8")).hexdigest()
        if recomputed != entry_hash:
            return {
                "valid": False,
                "checked": idx,
                "broken_id": int(row_id),
                "reason": "entry_hash mismatch (row tampered)",
            }
        expected_prev = entry_hash

    return {"valid": True, "checked": len(rows), "head_hash": expected_prev}
