"""System Monitoring Service (M23): one health signal per dependency.

Each check opens its own short-timeout connection (so a dead dependency is reported instead of
hanging on a pool) and returns {status: healthy|unhealthy|unconfigured, checked_at, detail}.
Results are cached; the background poller refreshes them every HEALTH_POLL_INTERVAL_SECONDS, and
a read finding a result older than that interval re-checks live — so a dead dependency shows as
unhealthy within one poll interval either way.

twilio is a configuration check only (credentials present?), not a live provider call.
"""
from datetime import datetime, timezone

import psycopg
import redis

from admin_backend.config import get_settings

TIMEOUT_SECONDS = 2
_cache: dict[str, dict] = {}


def _result(status: str, detail: str) -> dict:
    return {"status": status, "checked_at": datetime.now(timezone.utc), "detail": detail}


def _redis_client(url: str) -> redis.Redis:
    return redis.Redis.from_url(url, decode_responses=True, socket_timeout=TIMEOUT_SECONDS,
                                socket_connect_timeout=TIMEOUT_SECONDS)


def check_postgres() -> dict:
    with psycopg.connect(get_settings().database_url, connect_timeout=TIMEOUT_SECONDS) as conn:
        conn.execute("SELECT 1")
    return _result("healthy", "admin postgres reachable")


def check_redis() -> dict:
    with _redis_client(get_settings().redis_url) as client:
        client.ping()
    return _result("healthy", "admin redis reachable")


def check_queue() -> dict:
    settings = get_settings()
    with _redis_client(settings.alert_queue_url) as client:
        length = client.xlen(settings.alert_queue_stream)
    return _result("healthy", f"stream {settings.alert_queue_stream} reachable, length {length}")


def check_twilio() -> dict:
    if get_settings().twilio_configured:
        return _result("healthy", "twilio credentials configured")
    return _result("unconfigured", "TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER not all set")


CHECKS = {
    "postgres": check_postgres,
    "redis": check_redis,
    "queue": check_queue,
    "twilio": check_twilio,
}


def run_check(name: str) -> dict:
    try:
        result = CHECKS[name]()
    except Exception as exc:
        result = _result("unhealthy", f"{type(exc).__name__}: {exc}")
    _cache[name] = result
    return result


def poll_all() -> dict[str, dict]:
    return {name: run_check(name) for name in CHECKS}


def get_component(name: str) -> dict:
    cached = _cache.get(name)
    max_age = get_settings().health_poll_interval_seconds
    if cached is None or (datetime.now(timezone.utc) - cached["checked_at"]).total_seconds() >= max_age:
        return run_check(name)
    return cached


def get_overall() -> dict:
    components = {name: get_component(name) for name in CHECKS}
    unhealthy = any(c["status"] == "unhealthy" for c in components.values())
    return {"status": "unhealthy" if unhealthy else "healthy", "components": components}
