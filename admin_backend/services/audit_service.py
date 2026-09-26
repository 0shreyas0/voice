"""Audit Service (M22): the single function every admin write path calls.

record_audit runs on the caller's connection, so the audit row commits (or rolls back) in the
same transaction as the write it records. Automated actions (queue consumer, routing engine)
use the system account as actor.
"""
import json

SYSTEM_ACCOUNT_EMAIL = "system@silentsignal.internal"


def record_audit(conn, actor_id, action: str, target_type: str, target_id, details: dict | None) -> None:
    conn.execute(
        "INSERT INTO audit_log (actor_id, action, target_type, target_id, details) VALUES (%s, %s, %s, %s, %s)",
        (actor_id, action, target_type, target_id, json.dumps(details, default=str) if details is not None else None),
    )


def system_actor_id(conn):
    row = conn.execute("SELECT id FROM admin_accounts WHERE email = %s", (SYSTEM_ACCOUNT_EMAIL,)).fetchone()
    if row is None:
        raise RuntimeError(f"system audit account {SYSTEM_ACCOUNT_EMAIL} missing; run admin_backend.db.seed")
    return row["id"]
