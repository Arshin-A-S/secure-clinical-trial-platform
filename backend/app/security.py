import base64
import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

JWT_SECRET_KEY = os.environ["JWT_SECRET_KEY"]
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30

_raw_key = base64.b64decode(os.environ["FIELD_ENCRYPTION_KEY"])
if len(_raw_key) != 32:
    raise ValueError("FIELD_ENCRYPTION_KEY must decode to exactly 32 bytes (AES-256).")
_aesgcm = AESGCM(_raw_key)

ph = PasswordHasher()


def hash_password(password: str) -> str:
    return ph.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return ph.verify(password_hash, plain_password)
    except VerifyMismatchError:
        return False


def create_access_token(user_id: str, role: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "role": role,
        "iat": now,
        "exp": now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    return jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])


def encrypt_note(plaintext: str) -> bytes:
    """Encrypt sensitive clinical feedback with AES-256-GCM (12-byte nonce prepended)."""
    nonce = secrets.token_bytes(12)
    ciphertext = _aesgcm.encrypt(nonce, plaintext.encode("utf-8"), None)
    return nonce + ciphertext


def decrypt_note(blob: bytes) -> str:
    nonce, ciphertext = blob[:12], blob[12:]
    return _aesgcm.decrypt(nonce, ciphertext, None).decode("utf-8")


def pseudonymize_patient(patient_identifier: str) -> str:
    """One-way HMAC-style salted token so raw patient names/CPRs never enter the DB."""
    digest = hashlib.sha256(
        f"{JWT_SECRET_KEY}:{patient_identifier.strip().lower()}".encode("utf-8")
    ).hexdigest()[:10].upper()
    return f"SUBJ-{digest}"
