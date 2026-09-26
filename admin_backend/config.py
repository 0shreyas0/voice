"""Admin backend settings, read from environment (.env at repo root).

Separate from user_backend.config on purpose: the admin service has its own secrets
and must not import anything from user_backend.
"""
import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(REPO_ROOT / ".env")


@dataclass(frozen=True)
class Settings:
    database_url: str
    redis_url: str
    alert_queue_url: str
    alert_queue_stream: str
    jwt_secret: str
    token_ttl_minutes: int
    analytics_rollup_interval_seconds: int
    health_poll_interval_seconds: int
    twilio_configured: bool
    cors_origins: list[str]


def get_settings() -> Settings:
    env = os.environ.get
    return Settings(
        database_url=env(
            "ADMIN_DATABASE_URL",
            "postgresql://silentsignal_admin:silentsignal_admin@localhost:5443/silentsignal_admin",
        ),
        redis_url=env("ADMIN_REDIS_URL", "redis://localhost:6390/0"),
        alert_queue_url=env("ALERT_QUEUE_URL", "redis://localhost:6389/0"),
        alert_queue_stream=env("ALERT_QUEUE_STREAM") or "silentsignal:alert_events",
        jwt_secret=env("ADMIN_JWT_SECRET", "dev-admin-secret"),
        token_ttl_minutes=int(env("ADMIN_TOKEN_TTL_MINUTES", "720")),
        analytics_rollup_interval_seconds=int(env("ANALYTICS_ROLLUP_INTERVAL_SECONDS", "300")),
        health_poll_interval_seconds=int(env("HEALTH_POLL_INTERVAL_SECONDS", "10")),
        twilio_configured=bool(env("TWILIO_ACCOUNT_SID") and env("TWILIO_AUTH_TOKEN") and env("TWILIO_FROM_NUMBER")),
        cors_origins=[o.strip() for o in env("CORS_ORIGINS", "").split(",") if o.strip()],
    )
