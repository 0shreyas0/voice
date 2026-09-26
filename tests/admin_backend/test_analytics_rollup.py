"""F.6 — scheduled analytics rollup writes analytics_daily_rollup with correct aggregates."""
import random
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

from admin_backend.db.database import get_conn
from admin_backend.services.analytics_rollup import run_rollup, run_scheduled
from tests.admin_backend.helpers import auth, insert_record


def _empty_far_past_day() -> date:
    """A random 20th-century UTC day with no alert records, so parallel/previous runs can't collide."""
    with get_conn() as conn:
        while True:
            day = date(1900, 1, 1) + timedelta(days=random.randrange(36_000))
            used = conn.execute(
                "SELECT 1 FROM admin_alert_records WHERE (triggered_at AT TIME ZONE 'UTC')::date = %s LIMIT 1", (day,)
            ).fetchone()
            if not used:
                return day


def _at(day: date, hh: int, mm: int = 0, ss: int = 0) -> datetime:
    return datetime.combine(day, time(hh, mm, ss), tzinfo=timezone.utc)


def test_rollup_matches_expected_aggregates(client, tokens):
    day = _empty_far_past_day()
    t0 = _at(day, 0, 0, 0)
    insert_record(is_test=False, triggered_at=t0, resolution="cancelled", resolved_at=t0 + timedelta(seconds=30))
    t1 = _at(day, 9, 15)
    insert_record(is_test=False, triggered_at=t1, resolution="confirmed", resolved_at=t1 + timedelta(seconds=90))
    escalated = insert_record(is_test=False, triggered_at=_at(day, 12))
    escalated_then_acked = insert_record(is_test=False, triggered_at=_at(day, 23, 59, 59))
    # excluded: a test alert on the same day, and a real alert one second before the day starts
    insert_record(is_test=True, triggered_at=_at(day, 10), resolution="cancelled", resolved_at=_at(day, 10, 1))
    insert_record(is_test=False, triggered_at=t0 - timedelta(seconds=1), resolution="cancelled", resolved_at=t0)

    admin = auth(tokens["admin"])
    for record in (escalated, escalated_then_acked):
        response = client.patch(f"/admin/alerts/{record['id']}/status", json={"status": "escalated"}, headers=admin)
        assert response.status_code == 200
    assert client.patch(f"/admin/alerts/{escalated_then_acked['id']}/acknowledge", headers=admin).status_code == 200

    expected = {"day": day, "total_alerts": 4, "alerts_cancelled": 1, "alerts_confirmed": 1,
                "alerts_escalated": 2, "avg_resolution_seconds": Decimal("60.00")}
    assert run_rollup(day) == expected
    assert run_rollup(day) == expected, "re-running the rollup is idempotent"
    with get_conn() as conn:
        assert conn.execute("SELECT count(*) AS n FROM analytics_daily_rollup WHERE day = %s", (day,)).fetchone()["n"] == 1

    via_api = client.post("/admin/analytics/rollup", json={"day": day.isoformat()}, headers=admin)
    assert via_api.status_code == 200
    assert via_api.json()["total_alerts"] == 4 and via_api.json()["alerts_escalated"] == 2
    assert float(via_api.json()["avg_resolution_seconds"]) == 60.0


def test_empty_day_rolls_up_to_zero():
    day = _empty_far_past_day()
    assert run_rollup(day) == {"day": day, "total_alerts": 0, "alerts_cancelled": 0, "alerts_confirmed": 0,
                               "alerts_escalated": 0, "avg_resolution_seconds": None}


def test_scheduled_job_feeds_daily_endpoint(client, tokens):
    rows = run_scheduled()
    today = datetime.now(timezone.utc).date()
    assert [r["day"] for r in rows] == [today - timedelta(days=1), today]

    response = client.get("/admin/analytics/daily?days=2", headers=auth(tokens["operator"]))
    assert response.status_code == 200
    assert [r["day"] for r in response.json()] == [today.isoformat(), (today - timedelta(days=1)).isoformat()]
