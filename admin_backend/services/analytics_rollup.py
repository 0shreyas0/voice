"""Analytics Engine (M21): scheduled job that (re)computes analytics_daily_rollup rows.

Dashboards read only the rollup table — never a live aggregate. A day's row covers alerts whose
triggered_at falls on that UTC date, excluding is_test records:
  total_alerts            all alerts that day
  alerts_cancelled        resolution = 'cancelled'
  alerts_confirmed        resolution = 'confirmed'
  alerts_escalated        alerts that were ever moved to 'escalated' (per audit_log), whatever their status now
  avg_resolution_seconds  mean(resolved_at - triggered_at) over resolved alerts, NULL if none

Run: .venv/Scripts/python -m admin_backend.services.analytics_rollup [--day YYYY-MM-DD]
"""
import argparse
from datetime import date, datetime, timedelta, timezone

from admin_backend.db.database import get_conn

ROLLUP_SQL = """
    INSERT INTO analytics_daily_rollup (day, total_alerts, alerts_cancelled, alerts_confirmed,
                                        alerts_escalated, avg_resolution_seconds)
    SELECT %(day)s,
           count(*),
           count(*) FILTER (WHERE r.resolution = 'cancelled'),
           count(*) FILTER (WHERE r.resolution = 'confirmed'),
           count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM audit_log l
               WHERE l.target_type = 'admin_alert_records' AND l.target_id = r.id AND l.details->>'to' = 'escalated')),
           round(avg(extract(epoch FROM r.resolved_at - r.triggered_at)), 2)
    FROM admin_alert_records r
    WHERE (r.triggered_at AT TIME ZONE 'UTC')::date = %(day)s AND NOT r.is_test
    ON CONFLICT (day) DO UPDATE SET
        total_alerts = EXCLUDED.total_alerts,
        alerts_cancelled = EXCLUDED.alerts_cancelled,
        alerts_confirmed = EXCLUDED.alerts_confirmed,
        alerts_escalated = EXCLUDED.alerts_escalated,
        avg_resolution_seconds = EXCLUDED.avg_resolution_seconds
    RETURNING *
"""


def rollup_day(conn, day: date) -> dict:
    """Upsert one day's row on the caller's connection and return it."""
    return conn.execute(ROLLUP_SQL, {"day": day}).fetchone()


def run_rollup(day: date | None = None) -> dict:
    with get_conn() as conn:
        return rollup_day(conn, day or datetime.now(timezone.utc).date())


def run_scheduled() -> list[dict]:
    """Scheduler tick: refresh today and yesterday (late resolutions can land after midnight)."""
    today = datetime.now(timezone.utc).date()
    return [run_rollup(today - timedelta(days=1)), run_rollup(today)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Recompute analytics_daily_rollup")
    parser.add_argument("--day", type=date.fromisoformat, help="UTC day (YYYY-MM-DD); default: yesterday and today")
    args = parser.parse_args()
    for row in [run_rollup(args.day)] if args.day else run_scheduled():
        print(row)
