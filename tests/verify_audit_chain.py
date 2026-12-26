import hashlib
import json
import os
import sys
from sqlalchemy import create_engine, text

GENESIS_HASH = "0" * 64


def get_engine():
    try:
        from app.main import engine
        return engine
    except ImportError:
        pass

    db_url = os.getenv("DATABASE_URL")
    if db_url:
        return create_engine(db_url)

    user = os.getenv("POSTGRES_USER")
    password = os.getenv("POSTGRES_PASSWORD")
    db = os.getenv("POSTGRES_DB")
    host = os.getenv("POSTGRES_HOST", "db")
    port = os.getenv("POSTGRES_PORT", "5432")
    if user and password and db:
        return create_engine(f"postgresql://{user}:{password}@{host}:{port}/{db}")

    print("[ERROR] Could not determine database connection.")
    sys.exit(1)


def compute_entry_hash(
    prev_hash: str,
    actor_id,
    actor_role,
    action: str,
    resource_id,
    source_ip,
    details,
) -> str:
    details_json = json.dumps(details or {}, sort_keys=True)
    payload_str = f"{prev_hash}|{actor_id}|{actor_role}|{action}|{resource_id}|{source_ip}|{details_json}"
    return hashlib.sha256(payload_str.encode("utf-8")).hexdigest()


def verify_chain() -> int:
    engine = get_engine()
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT id, actor_id, actor_role, action, resource_id, source_ip, details, prev_hash, entry_hash
                FROM audit_logs
                ORDER BY id ASC
                """
            )
        ).fetchall()

    if not rows:
        print("[INFO] audit_logs is empty — nothing to verify.")
        return 0

    expected_prev = GENESIS_HASH
    for idx, row in enumerate(rows, start=1):
        row_id, actor_id, actor_role, action, resource_id, source_ip, details, prev_hash, entry_hash = row

        if prev_hash != expected_prev:
            print(f"[FAIL] Chain break at row id={row_id} (#{idx})")
            print(f"       expected prev_hash: {expected_prev}")
            print(f"       actual   prev_hash: {prev_hash}")
            return 1

        recomputed = compute_entry_hash(
            prev_hash,
            str(actor_id) if actor_id is not None else None,
            actor_role,
            action,
            resource_id,
            str(source_ip) if source_ip is not None else None,
            details,
        )
        if recomputed != entry_hash:
            print(f"[FAIL] Tampered content at row id={row_id} (#{idx})")
            print(f"       expected entry_hash: {recomputed}")
            print(f"       actual   entry_hash: {entry_hash}")
            return 1

        expected_prev = entry_hash

    print(f"[PASS] Verified {len(rows)} audit_logs entries. Hash chain is intact.")
    print(f"       Head hash: {expected_prev}")
    return 0


if __name__ == "__main__":
    sys.exit(verify_chain())
