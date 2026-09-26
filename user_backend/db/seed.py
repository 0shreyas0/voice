"""Apply user schema and seed one test user, one contact, one safety_config row (Phase A.1–A.2).

Run: .venv/Scripts/python -m user_backend.db.seed
Idempotent: re-running leaves exactly one of each seed row.
"""
import bcrypt

from user_backend.db.database import apply_schema, get_conn

SEED_EMAIL = "demo@silentsignal.dev"
SEED_PASSWORD = "demo-password-123"
SEED_NAME = "Demo User"
SEED_CONTACT = {"name": "Priya", "phone": "+15555550100", "role": "primary"}


def seed() -> dict:
    apply_schema()
    password_hash = bcrypt.hashpw(SEED_PASSWORD.encode(), bcrypt.gensalt()).decode()
    with get_conn() as conn:
        user = conn.execute(
            """
            INSERT INTO users (email, password_hash, name) VALUES (%s, %s, %s)
            ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
            RETURNING id, email, name
            """,
            (SEED_EMAIL, password_hash, SEED_NAME),
        ).fetchone()
        conn.execute(
            """
            INSERT INTO trusted_contacts (user_id, name, phone, role, priority_order)
            VALUES (%s, %s, %s, %s, 0)
            ON CONFLICT (user_id, phone) DO NOTHING
            """,
            (user["id"], SEED_CONTACT["name"], SEED_CONTACT["phone"], SEED_CONTACT["role"]),
        )
        conn.execute(
            """
            INSERT INTO safety_config (user_id, sensitivity_level) VALUES (%s, 'medium')
            ON CONFLICT (user_id) DO NOTHING
            """,
            (user["id"],),
        )
        contacts = conn.execute(
            "SELECT name, phone, role FROM trusted_contacts WHERE user_id = %s", (user["id"],)
        ).fetchall()
        config = conn.execute(
            "SELECT sensitivity_level FROM safety_config WHERE user_id = %s", (user["id"],)
        ).fetchone()
    return {"user": user, "contacts": contacts, "safety_config": config}


if __name__ == "__main__":
    result = seed()
    print(f"user: {result['user']['email']} ({result['user']['id']})")
    print(f"contacts: {[c['name'] for c in result['contacts']]}")
    print(f"safety_config: {result['safety_config']}")
