"""Phase A checkpoint: all four data stores reachable independently (M1–M4).

Run: .venv/Scripts/python scripts/verify_stores.py
Exits non-zero if any check fails.
"""
import sys
import time
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import psycopg  # noqa: E402
import redis  # noqa: E402

from admin_backend.config import get_settings as admin_settings  # noqa: E402
from user_backend.config import get_settings as user_settings  # noqa: E402

USER_TABLES = {"users", "devices", "trusted_contacts", "safety_config", "alert_events", "alert_dispatches", "sessions"}
ADMIN_TABLES = {"admin_accounts", "admin_alert_records", "routing_rules", "audit_log", "analytics_daily_rollup"}

failures: list[str] = []


def check(label: str, ok: bool, detail: str = "") -> None:
    print(f"[{'PASS' if ok else 'FAIL'}] {label}{' - ' + detail if detail else ''}")
    if not ok:
        failures.append(label)


def check_postgres(label: str, url: str, expected: set[str], forbidden: set[str]) -> None:
    try:
        with psycopg.connect(url, connect_timeout=3) as conn:
            tables = {
                r[0]
                for r in conn.execute(
                    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"
                ).fetchall()
            }
            port = conn.info.port
    except Exception as exc:
        check(f"{label} reachable", False, str(exc))
        return
    check(f"{label} reachable", True, f"port {port}")
    check(f"{label} has all tables", expected <= tables, f"missing: {sorted(expected - tables)}" if expected - tables else "")
    check(f"{label} isolated (no foreign tables)", not (tables & forbidden), f"unexpected: {sorted(tables & forbidden)}" if tables & forbidden else "")


def check_redis(label: str, url: str) -> None:
    try:
        client = redis.Redis.from_url(url, decode_responses=True, socket_timeout=3, socket_connect_timeout=3)
        key = f"verify:{uuid.uuid4()}"
        client.set(key, "ok", ex=30)
        got = client.get(key)
        ttl = client.ttl(key)
        client.delete(key)
        check(f"{label} SET/GET with EX 30", got == "ok" and 0 < ttl <= 30, f"ttl={ttl}")
        short = f"verify-expiry:{uuid.uuid4()}"
        client.set(short, "gone-soon", px=300)
        time.sleep(0.6)
        check(f"{label} key expires", client.get(short) is None)
    except Exception as exc:
        check(f"{label} reachable", False, str(exc))


def main() -> int:
    u, a = user_settings(), admin_settings()
    check_postgres("user Postgres (M1)", u.database_url, USER_TABLES, ADMIN_TABLES)
    check_postgres("admin Postgres (M2)", a.database_url, ADMIN_TABLES, USER_TABLES)
    check_redis("user Redis (M3)", u.redis_url)
    check_redis("admin Redis (M4)", a.redis_url)
    check("user and admin Postgres are separate instances", u.database_url != a.database_url)
    check("user and admin Redis are separate instances", u.redis_url != a.redis_url)
    print(f"\n{'ALL STORES OK' if not failures else f'{len(failures)} FAILURE(S)'}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
