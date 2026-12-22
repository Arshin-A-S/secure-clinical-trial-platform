import hashlib
import json
from typing import Any, Optional
from sqlalchemy import text
from sqlalchemy.engine import Connection

GENESIS_HASH = "0" * 64


def write_audit_log(
    conn: Connection,
    action: str,
    actor_id: Optional[str] = None,
    actor_role: Optional[str] = None,
    resource_id: Optional[str] = None,
    source_ip: Optional[str] = None,
    details: Optional[dict[str, Any]] = None,
) -> None:
    last_row = conn.execute(
        text("SELECT entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1")
    ).fetchone()
    prev_hash = last_row[0] if last_row else GENESIS_HASH

    details_json = json.dumps(details or {}, sort_keys=True)
    payload_str = f"{prev_hash}|{actor_id}|{actor_role}|{action}|{resource_id}|{source_ip}|{details_json}"
    entry_hash = hashlib.sha256(payload_str.encode("utf-8")).hexdigest()

    conn.execute(
        text(
            """
            INSERT INTO audit_logs (actor_id, actor_role, action, resource_id, source_ip, details, prev_hash, entry_hash)
            VALUES (:actor_id, :actor_role, :action, :resource_id, :source_ip, CAST(:details AS jsonb), :prev_hash, :entry_hash)
            """
        ),
        {
            "actor_id": actor_id,
            "actor_role": actor_role,
            "action": action,
            "resource_id": resource_id,
            "source_ip": source_ip,
            "details": details_json,
            "prev_hash": prev_hash,
            "entry_hash": entry_hash,
        },
    )
