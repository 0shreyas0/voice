"""User-side repository helpers (CONTRACTS.md §3). All user-backend SQL lives here.

This is the only code that writes alert_events, alert_dispatches, trusted_contacts and
safety_config. Every function opens its own pooled connection (committed on return) and
returns dicts with UUIDs/datetimes as Python types, or None when the row doesn't exist.
IDs may be passed as UUID or str.
"""
from psycopg.types.json import Jsonb

from user_backend.db.database import get_conn
from user_backend.services.collision_check import collision_check

CONTACT_COLUMNS = "id, name, phone, role, priority_order, is_verified, verified_at, created_at"
# Fields of the API `Alert` object (CONTRACTS §2). Repo rows also carry user_id.
ALERT_FIELDS = (
    "id", "triggered_at", "resolved_at", "resolution", "resolution_method", "confidence_breakdown",
    "location_lat", "location_lng", "is_test", "summary_text", "queue_published_at",
)
ALERT_COLUMNS = "user_id, " + ", ".join(ALERT_FIELDS)


def alert_public(row: dict) -> dict:
    """Shape an alert_events row as the API `Alert` object (drops user_id)."""
    return {k: row[k] for k in ALERT_FIELDS}


# ── users & sessions ─────────────────────────────────────────────


def create_user(email: str, password_hash: str, name: str) -> dict | None:
    """Create a user plus their default safety_config row. None if the email is taken."""
    with get_conn() as conn:
        user = conn.execute(
            """
            INSERT INTO users (email, password_hash, name) VALUES (%s, %s, %s)
            ON CONFLICT (email) DO NOTHING
            RETURNING id, email, name, created_at
            """,
            (email, password_hash, name),
        ).fetchone()
        if user is not None:
            conn.execute("INSERT INTO safety_config (user_id) VALUES (%s)", (user["id"],))
        return user


def get_user(user_id) -> dict | None:
    with get_conn() as conn:
        return conn.execute(
            "SELECT id, email, name, created_at FROM users WHERE id = %s", (user_id,)
        ).fetchone()


def get_user_credentials(email: str) -> dict | None:
    """User row including password_hash — for login only."""
    with get_conn() as conn:
        return conn.execute(
            "SELECT id, email, name, password_hash FROM users WHERE email = %s", (email,)
        ).fetchone()


def create_session(session_id, user_id, token_hash: str, scope: str, expires_at) -> None:
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO sessions (id, user_id, token_hash, scope, expires_at) VALUES (%s, %s, %s, %s, %s)",
            (session_id, user_id, token_hash, scope, expires_at),
        )


def get_session_user(session_id, user_id, token_hash: str, scope: str) -> dict | None:
    """The user behind an unexpired session matching every token claim, else None."""
    with get_conn() as conn:
        return conn.execute(
            """
            SELECT u.id, u.email, u.name, s.scope
            FROM sessions s JOIN users u ON u.id = s.user_id
            WHERE s.id = %s AND s.user_id = %s AND s.token_hash = %s AND s.scope = %s
              AND s.expires_at > now()
            """,
            (session_id, user_id, token_hash, scope),
        ).fetchone()


# ── contacts ─────────────────────────────────────────────────────


def list_contacts(user_id) -> list[dict]:
    with get_conn() as conn:
        return conn.execute(
            f"SELECT {CONTACT_COLUMNS} FROM trusted_contacts WHERE user_id = %s "
            "ORDER BY priority_order, created_at",
            (user_id,),
        ).fetchall()


def get_contact(user_id, contact_id) -> dict | None:
    with get_conn() as conn:
        return conn.execute(
            f"SELECT {CONTACT_COLUMNS} FROM trusted_contacts WHERE id = %s AND user_id = %s",
            (contact_id, user_id),
        ).fetchone()


def create_contact(user_id, name: str, phone: str, role: str, priority_order: int) -> dict | None:
    """None if this user already has a contact with that phone."""
    with get_conn() as conn:
        return conn.execute(
            f"""
            INSERT INTO trusted_contacts (user_id, name, phone, role, priority_order)
            VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (user_id, phone) DO NOTHING
            RETURNING {CONTACT_COLUMNS}
            """,
            (user_id, name, phone, role, priority_order),
        ).fetchone()


def verify_contact(user_id, contact_id) -> dict | None:
    """Marks a contact as verified. None if missing or not owned by user."""
    with get_conn() as conn:
        return conn.execute(
            f"""
            UPDATE trusted_contacts
            SET is_verified = true, verified_at = now()
            WHERE id = %s AND user_id = %s
            RETURNING {CONTACT_COLUMNS}
            """,
            (contact_id, user_id),
        ).fetchone()


def update_contact(user_id, contact_id, *, name: str | None = None, role: str | None = None, priority_order: int | None = None) -> dict | None:
    """Partial-update a contact's mutable fields. Returns None if missing or not owned by user."""
    if name is None and role is None and priority_order is None:
        return get_contact(user_id, contact_id)
    parts = []
    values: list = []
    if name is not None:
        parts.append("name = %s")
        values.append(name)
    if role is not None:
        parts.append("role = %s")
        values.append(role)
    if priority_order is not None:
        parts.append("priority_order = %s")
        values.append(priority_order)
    values.extend([contact_id, user_id])
    with get_conn() as conn:
        return conn.execute(
            f"UPDATE trusted_contacts SET {', '.join(parts)} WHERE id = %s AND user_id = %s RETURNING {CONTACT_COLUMNS}",
            tuple(values),
        ).fetchone()


def delete_contact(user_id, contact_id) -> bool:
    """False if missing or owned by someone else. Dispatch rows keep history (contact_id → NULL)."""
    with get_conn() as conn:
        row = conn.execute(
            "DELETE FROM trusted_contacts WHERE id = %s AND user_id = %s RETURNING id", (contact_id, user_id)
        ).fetchone()
        return row is not None


# ── safety config ────────────────────────────────────────────────


def get_safety_config(user_id) -> dict | None:
    """Plaintext code/cancel words (locked decision: plaintext storage)."""
    with get_conn() as conn:
        return conn.execute(
            "SELECT user_id, codeword, cancelword, sensitivity_level, updated_at FROM safety_config "
            "WHERE user_id = %s",
            (user_id,),
        ).fetchone()


def set_phrase(user_id, field: str, phrase: str) -> tuple[dict | None, str]:
    """Set `field` ("codeword" | "cancelword") after collision-checking it against the other word.

    Check and write happen in one transaction with the config row locked, so two concurrent
    updates can't leave a colliding pair. Returns (config_row, "") or (None, reason).
    """
    if field not in ("codeword", "cancelword"):
        raise ValueError(f"unknown phrase field: {field}")
    with get_conn() as conn:
        conn.execute("INSERT INTO safety_config (user_id) VALUES (%s) ON CONFLICT DO NOTHING", (user_id,))
        current = conn.execute(
            "SELECT codeword, cancelword FROM safety_config WHERE user_id = %s FOR UPDATE", (user_id,)
        ).fetchone()
        pair = {**current, field: phrase}
        ok, reason = collision_check(pair["codeword"], pair["cancelword"])
        if not ok:
            return None, reason
        row = conn.execute(
            f"UPDATE safety_config SET {field} = %s, updated_at = now() WHERE user_id = %s "
            "RETURNING user_id, codeword, cancelword, sensitivity_level, updated_at",
            (phrase, user_id),
        ).fetchone()
        return row, ""


def set_sensitivity(user_id, level: str) -> dict:
    with get_conn() as conn:
        return conn.execute(
            """
            INSERT INTO safety_config (user_id, sensitivity_level) VALUES (%s, %s)
            ON CONFLICT (user_id) DO UPDATE SET sensitivity_level = EXCLUDED.sensitivity_level, updated_at = now()
            RETURNING user_id, codeword, cancelword, sensitivity_level, updated_at
            """,
            (user_id, level),
        ).fetchone()


# ── alert events ─────────────────────────────────────────────────


def create_alert_event(
    user_id,
    *,
    triggered_at=None,
    confidence_breakdown=None,
    location_lat=None,
    location_lng=None,
    is_test=False,
) -> dict:
    """Record an alert. triggered_at defaults to now()."""
    with get_conn() as conn:
        return conn.execute(
            f"""
            INSERT INTO alert_events (user_id, triggered_at, confidence_breakdown, location_lat, location_lng, is_test)
            VALUES (%s, COALESCE(%s::timestamptz, now()), %s, %s, %s, %s)
            RETURNING {ALERT_COLUMNS}
            """,
            (
                user_id,
                triggered_at,
                Jsonb(confidence_breakdown) if confidence_breakdown is not None else None,
                location_lat,
                location_lng,
                is_test,
            ),
        ).fetchone()


def get_alert_event(alert_id, user_id=None) -> dict | None:
    """Fetch an alert; when user_id is given, only if that user owns it."""
    with get_conn() as conn:
        return conn.execute(
            f"SELECT {ALERT_COLUMNS} FROM alert_events WHERE id = %s AND (%s::uuid IS NULL OR user_id = %s::uuid)",
            (alert_id, user_id, user_id),
        ).fetchone()


def list_alert_events(user_id, *, since=None, before=None, limit: int = 10) -> list[dict]:
    """Newest first. since: triggered_at >= since; before: triggered_at < before."""
    with get_conn() as conn:
        return conn.execute(
            f"""
            SELECT {ALERT_COLUMNS} FROM alert_events
            WHERE user_id = %s
              AND (%s::timestamptz IS NULL OR triggered_at >= %s::timestamptz)
              AND (%s::timestamptz IS NULL OR triggered_at < %s::timestamptz)
            ORDER BY triggered_at DESC, id DESC
            LIMIT %s
            """,
            (user_id, since, since, before, before, limit),
        ).fetchall()


def get_latest_alert_event(user_id) -> dict | None:
    """Newest non-test alert."""
    with get_conn() as conn:
        return conn.execute(
            f"SELECT {ALERT_COLUMNS} FROM alert_events WHERE user_id = %s AND NOT is_test "
            "ORDER BY triggered_at DESC, id DESC LIMIT 1",
            (user_id,),
        ).fetchone()


def resolve_alert_event(alert_id, resolution: str, resolution_method: str | None = None) -> dict | None:
    """Atomically resolve an unresolved alert. None if missing or already resolved."""
    with get_conn() as conn:
        return conn.execute(
            f"""
            UPDATE alert_events SET resolution = %s, resolution_method = %s, resolved_at = now()
            WHERE id = %s AND resolved_at IS NULL
            RETURNING {ALERT_COLUMNS}
            """,
            (resolution, resolution_method, alert_id),
        ).fetchone()


def mark_queue_published(alert_id) -> dict | None:
    with get_conn() as conn:
        return conn.execute(
            f"UPDATE alert_events SET queue_published_at = now() WHERE id = %s RETURNING {ALERT_COLUMNS}",
            (alert_id,),
        ).fetchone()


def set_summary(alert_id, summary_text: str) -> dict | None:
    with get_conn() as conn:
        return conn.execute(
            f"UPDATE alert_events SET summary_text = %s WHERE id = %s RETURNING {ALERT_COLUMNS}",
            (summary_text, alert_id),
        ).fetchone()


# ── dispatches ───────────────────────────────────────────────────


def create_dispatch(
    alert_event_id,
    contact_id,
    message_sent: str,
    sent_via: str,
    used_fallback_template: bool,
    delivery_status: str,
) -> dict:
    with get_conn() as conn:
        return conn.execute(
            """
            INSERT INTO alert_dispatches
                (alert_event_id, contact_id, message_sent, sent_via, used_fallback_template, delivery_status)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING *
            """,
            (alert_event_id, contact_id, message_sent, sent_via, used_fallback_template, delivery_status),
        ).fetchone()


def list_dispatches(alert_event_id) -> list[dict]:
    """Dispatch rows for an alert, oldest first, with contact_name (None if the contact was deleted)."""
    with get_conn() as conn:
        return conn.execute(
            """
            SELECT d.id, d.contact_id, c.name AS contact_name, d.message_sent, d.sent_via, d.sent_at,
                   d.used_fallback_template, d.contact_reply, d.delivery_status
            FROM alert_dispatches d LEFT JOIN trusted_contacts c ON c.id = d.contact_id
            WHERE d.alert_event_id = %s
            ORDER BY d.sent_at, d.id
            """,
            (alert_event_id,),
        ).fetchall()


# ── beacon link ──────────────────────────────────────────────────

DELIVERY_COLUMNS = ("id, msg_id, packet_type, user_id, client_alert_id, alert_event_id, device_id, hop_count, "
                    "relay_path, packet_created_at, received_at")


def upsert_device_key(user_id, device_id: str, public_key: str) -> dict | None:
    with get_conn() as conn:
        return conn.execute(
            """
            INSERT INTO device_keys (user_id, device_id, public_key) VALUES (%s, %s, %s)
            ON CONFLICT (device_id) DO UPDATE SET public_key = EXCLUDED.public_key
            WHERE device_keys.user_id = EXCLUDED.user_id
            RETURNING user_id, device_id, public_key, created_at
            """,
            (user_id, device_id, public_key),
        ).fetchone()


def get_device_key(device_id: str) -> dict | None:
    with get_conn() as conn:
        return conn.execute(
            "SELECT user_id, device_id, public_key FROM device_keys WHERE device_id = %s", (device_id,)
        ).fetchone()


def create_beacon_delivery(*, msg_id: str, packet_type: str, user_id, client_alert_id: str, device_id: str,
                           hop_count: int, relay_path: list, packet_created_at) -> dict | None:
    with get_conn() as conn:
        return conn.execute(
            f"""
            INSERT INTO beacon_deliveries
                (msg_id, packet_type, user_id, client_alert_id, device_id, hop_count, relay_path, packet_created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (msg_id) DO NOTHING
            RETURNING {DELIVERY_COLUMNS}
            """,
            (msg_id, packet_type, user_id, client_alert_id, device_id, hop_count, Jsonb(relay_path), packet_created_at),
        ).fetchone()


def delete_beacon_delivery(delivery_id) -> None:
    with get_conn() as conn:
        conn.execute("DELETE FROM beacon_deliveries WHERE id = %s", (delivery_id,))


def set_beacon_delivery_alert(delivery_id, alert_event_id) -> None:
    with get_conn() as conn:
        conn.execute("UPDATE beacon_deliveries SET alert_event_id = %s WHERE id = %s", (alert_event_id, delivery_id))


def find_beacon_alert_id(user_id, client_alert_id: str):
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT alert_event_id FROM beacon_deliveries
            WHERE user_id = %s AND client_alert_id = %s AND alert_event_id IS NOT NULL
            ORDER BY received_at LIMIT 1
            """,
            (user_id, client_alert_id),
        ).fetchone()
    return row["alert_event_id"] if row else None


def beacon_cancel_seen(user_id, client_alert_id: str) -> bool:
    with get_conn() as conn:
        return conn.execute(
            "SELECT 1 FROM beacon_deliveries WHERE user_id = %s AND client_alert_id = %s AND packet_type = 'cancel'",
            (user_id, client_alert_id),
        ).fetchone() is not None


def beacon_msg_seen(msg_id: str) -> bool:
    with get_conn() as conn:
        return conn.execute("SELECT 1 FROM beacon_deliveries WHERE msg_id = %s", (msg_id,)).fetchone() is not None


def list_beacon_deliveries(alert_event_id) -> list[dict]:
    with get_conn() as conn:
        return conn.execute(
            f"SELECT {DELIVERY_COLUMNS} FROM beacon_deliveries WHERE alert_event_id = %s ORDER BY received_at",
            (alert_event_id,),
        ).fetchall()
