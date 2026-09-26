"""Apply admin schema and seed admin accounts + default routing rules (Phase A.3–A.4).

Run: .venv/Scripts/python -m admin_backend.db.seed
Passwords are bcrypt-hashed — never stored in plaintext, even for seed data.
The 'system' account is the audit actor for automated actions (routing engine, consumer);
its hash is not a valid bcrypt string, so it can never log in.
"""
import json

import bcrypt

from admin_backend.db.database import apply_schema, get_conn

SEED_ACCOUNTS = [
    ("super@silentsignal.dev", "super-password-123", "super_admin"),
    ("admin@silentsignal.dev", "admin-password-123", "admin"),
    ("operator@silentsignal.dev", "operator-password-123", "operator"),
]
SYSTEM_ACCOUNT_EMAIL = "system@silentsignal.internal"

DEFAULT_ROUTING_RULES = [
    ("Assign to available operator", "assign_available_operator", {}, 10),
    ("Escalate if unacknowledged for 2 minutes", "escalate_unacknowledged", {"timeout_seconds": 120}, 20),
]


def seed() -> list[dict]:
    apply_schema()
    with get_conn() as conn:
        for email, password, role in SEED_ACCOUNTS:
            password_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
            conn.execute(
                """
                INSERT INTO admin_accounts (email, password_hash, role) VALUES (%s, %s, %s)
                ON CONFLICT (email) DO NOTHING
                """,
                (email, password_hash, role),
            )
        conn.execute(
            """
            INSERT INTO admin_accounts (email, password_hash, role) VALUES (%s, '!disabled', 'admin')
            ON CONFLICT (email) DO NOTHING
            """,
            (SYSTEM_ACCOUNT_EMAIL,),
        )
        if conn.execute("SELECT count(*) AS n FROM routing_rules").fetchone()["n"] == 0:
            for name, rule_type, config, priority in DEFAULT_ROUTING_RULES:
                conn.execute(
                    "INSERT INTO routing_rules (name, rule_type, config, priority) VALUES (%s, %s, %s, %s)",
                    (name, rule_type, json.dumps(config), priority),
                )
        return conn.execute("SELECT id, email, role, password_hash FROM admin_accounts ORDER BY email").fetchall()


if __name__ == "__main__":
    for acct in seed():
        hashed = acct["password_hash"].startswith("$2")
        print(f"{acct['role']:<12} {acct['email']:<32} bcrypt={hashed}")
