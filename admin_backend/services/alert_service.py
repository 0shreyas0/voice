"""Alert Management Service (M19) + the impure half of routing (M20).

Shared by the REST routes, the queue consumer and the escalation sweep:
  * fetch_alert / to_admin_alert  — AdminAlert shape (CONTRACTS §6)
  * TRANSITIONS                   — allowed status changes
  * apply_routing                 — lock record, run the pure route(), write status/assignment + audit
  * sweep_open_alerts             — re-run routing on open alerts (escalations, late assignments)
"""
import logging
from datetime import datetime, timezone

from admin_backend.db.database import get_conn
from admin_backend.services.audit_service import record_audit, system_actor_id
from admin_backend.services.routing_engine import route, severity

log = logging.getLogger(__name__)

TARGET_TYPE = "admin_alert_records"
STATUSES = ("new", "assigned", "acknowledged", "escalated", "closed")
TRANSITIONS = {
    "new": {"assigned", "acknowledged", "escalated", "closed"},
    "assigned": {"acknowledged", "escalated", "closed"},
    "acknowledged": {"escalated", "closed"},
    "escalated": {"acknowledged", "closed"},
    "closed": set(),
}

ALERT_SELECT = """
    SELECT r.*, a.email AS assigned_operator_email
    FROM admin_alert_records r LEFT JOIN admin_accounts a ON a.id = r.assigned_operator_id
"""


def to_admin_alert(row: dict) -> dict:
    return {
        "id": row["id"],
        "source_alert_event_id": row["source_alert_event_id"],
        "user_id": row["user_id"],
        "triggered_at": row["triggered_at"],
        "confidence_breakdown": row["confidence_breakdown"],
        "location_lat": row["location_lat"],
        "location_lng": row["location_lng"],
        "status": row["status"],
        "assigned_operator_id": row["assigned_operator_id"],
        "assigned_operator_email": row["assigned_operator_email"],
        "received_at": row["received_at"],
        "resolution": row["resolution"],
        "resolved_at": row["resolved_at"],
        "is_test": row["is_test"],
        "severity": severity(row["confidence_breakdown"]),
    }


def fetch_alert(conn, alert_id) -> dict | None:
    row = conn.execute(ALERT_SELECT + " WHERE r.id = %s", (alert_id,)).fetchone()
    return to_admin_alert(row) if row else None


def list_operators(conn) -> list[dict]:
    """Operator accounts with their count of non-closed assigned alerts, ordered by email."""
    return conn.execute(
        """
        SELECT a.id::text AS id, a.email, count(r.id) AS active_assignments
        FROM admin_accounts a
        LEFT JOIN admin_alert_records r ON r.assigned_operator_id = a.id AND r.status <> 'closed'
        WHERE a.role = 'operator'
        GROUP BY a.id, a.email
        ORDER BY a.email
        """
    ).fetchall()


def load_routing_context(conn, now: datetime) -> dict:
    return {"now": now, "operators": list_operators(conn)}


def apply_routing(conn, record_id, now: datetime | None = None) -> dict:
    """Route one record inside the caller's transaction and apply the decision."""
    now = now or datetime.now(timezone.utc)
    record = conn.execute("SELECT * FROM admin_alert_records WHERE id = %s FOR UPDATE", (record_id,)).fetchone()
    rules = conn.execute("SELECT * FROM routing_rules").fetchall()
    decision = route(record, rules, load_routing_context(conn, now))
    details = {**decision, "from": record["status"], "source_alert_event_id": str(record["source_alert_event_id"])}
    if decision["action"] == "assign":
        conn.execute(
            "UPDATE admin_alert_records SET assigned_operator_id = %s, status = 'assigned' WHERE id = %s",
            (decision["operator_id"], record_id),
        )
        record_audit(conn, system_actor_id(conn), "assign_alert", TARGET_TYPE, record_id, {**details, "to": "assigned"})
    elif decision["action"] == "escalate":
        conn.execute("UPDATE admin_alert_records SET status = 'escalated' WHERE id = %s", (record_id,))
        record_audit(conn, system_actor_id(conn), "escalate_alert", TARGET_TYPE, record_id, {**details, "to": "escalated"})
    if decision["action"] != "none":
        log.info("routing alert_event_id=%s record=%s decision=%s", record["source_alert_event_id"], record_id, decision)
    return decision


def sweep_open_alerts(now: datetime | None = None) -> list[tuple[str, dict]]:
    """Re-route every open, unresolved record (one transaction each). Returns applied decisions."""
    with get_conn() as conn:
        ids = [r["id"] for r in conn.execute(
            "SELECT id FROM admin_alert_records WHERE status IN ('new', 'assigned') AND resolved_at IS NULL"
        ).fetchall()]
    applied = []
    for record_id in ids:
        with get_conn() as conn:
            decision = apply_routing(conn, record_id, now)
        if decision["action"] != "none":
            applied.append((str(record_id), decision))
    return applied
