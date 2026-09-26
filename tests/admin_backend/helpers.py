"""Shared helpers for admin backend tests."""
import json
import uuid
from datetime import datetime, timezone

from admin_backend.db.database import get_conn

SEED = {
    "super_admin": ("super@silentsignal.dev", "super-password-123"),
    "admin": ("admin@silentsignal.dev", "admin-password-123"),
    "operator": ("operator@silentsignal.dev", "operator-password-123"),
}


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def login(client, email: str, password: str) -> dict:
    response = client.post("/admin/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.json()


def make_message(event_type: str = "triggered", **overrides) -> dict:
    """A queue message exactly as CONTRACTS §5 describes it (all values strings)."""
    now = datetime.now(timezone.utc).isoformat()
    fields = {
        "event_type": event_type,
        "alert_event_id": str(uuid.uuid4()),
        "user_id": str(uuid.uuid4()),
        "triggered_at": now,
        "confidence_breakdown": json.dumps({"stress": 0.7, "breathing": 0.6, "silence_seconds": 12, "codeword_used": False,
                                            "score": 0.62, "threshold": 0.5, "sensitivity_level": "medium",
                                            "indicators": ["stress", "breathing"]}),
        "location_lat": "42.3601",
        "location_lng": "-71.0589",
        "resolution": "",
        "resolution_method": "",
        "resolved_at": "",
        "is_test": "true",
        "published_at": now,
    }
    fields.update(overrides)
    return fields


def insert_record(**overrides) -> dict:
    """Seed an admin_alert_records row directly (fixture setup that bypasses the consumer + routing)."""
    row = {
        "source_alert_event_id": str(uuid.uuid4()),
        "user_id": str(uuid.uuid4()),
        "triggered_at": datetime.now(timezone.utc),
        "confidence_breakdown": {"score": 0.6, "codeword_used": False},
        "location_lat": None,
        "location_lng": None,
        "status": "new",
        "assigned_operator_id": None,
        "received_at": datetime.now(timezone.utc),
        "resolution": None,
        "resolved_at": None,
        "is_test": True,
    }
    row.update(overrides)
    row["confidence_breakdown"] = json.dumps(row["confidence_breakdown"])
    columns = ", ".join(row)
    placeholders = ", ".join(f"%({c})s" for c in row)
    with get_conn() as conn:
        return conn.execute(f"INSERT INTO admin_alert_records ({columns}) VALUES ({placeholders}) RETURNING *", row).fetchone()


def fetch_record(record_id) -> dict:
    with get_conn() as conn:
        return conn.execute("SELECT * FROM admin_alert_records WHERE id = %s", (record_id,)).fetchone()


def audit_rows(target_id=None, actor_id=None) -> list[dict]:
    where, params = [], []
    if target_id is not None:
        where.append("l.target_id = %s")
        params.append(target_id)
    if actor_id is not None:
        where.append("l.actor_id = %s")
        params.append(actor_id)
    with get_conn() as conn:
        return conn.execute(
            "SELECT l.*, a.email AS actor_email FROM audit_log l JOIN admin_accounts a ON a.id = l.actor_id"
            " WHERE " + " AND ".join(where) + " ORDER BY l.occurred_at, l.id",
            params,
        ).fetchall()
