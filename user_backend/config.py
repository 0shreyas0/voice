"""User backend settings, read from environment (.env at repo root).

Not cached on purpose: tests override env vars (e.g. CANCEL_WINDOW_SECONDS) at runtime.
"""
import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(REPO_ROOT / ".env")


def _bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw == "":
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


@dataclass(frozen=True)
class Settings:
    database_url: str
    redis_url: str
    alert_queue_url: str
    alert_queue_stream: str
    jwt_secret: str
    token_ttl_minutes: int
    internal_api_key: str
    backend_url: str
    cancel_window_seconds: float
    twilio_account_sid: str
    twilio_auth_token: str
    twilio_from_number: str
    twilio_whatsapp_from: str
    twilio_whatsapp_content_sid: str
    sms_dry_run: bool
    liaison_enabled: bool
    review_enabled: bool
    gemini_api_key: str
    gemini_model: str
    gemini_liaison_model: str
    cors_origins: list[str]
    beacon_private_key: str


def get_settings() -> Settings:
    env = os.environ.get
    twilio_sid = env("TWILIO_ACCOUNT_SID", "")
    twilio_token = env("TWILIO_AUTH_TOKEN", "")
    twilio_from = env("TWILIO_FROM_NUMBER", "")
    twilio_wa_from = env("TWILIO_WHATSAPP_FROM", "whatsapp:+14155238886")
    twilio_wa_content_sid = env("TWILIO_WHATSAPP_CONTENT_SID", "")
    twilio_configured = bool(twilio_sid and twilio_token and twilio_from)
    return Settings(
        database_url=env("USER_DATABASE_URL", "postgresql://silentsignal:silentsignal@localhost:5442/silentsignal_user"),
        redis_url=env("USER_REDIS_URL", "redis://localhost:6389/0"),
        alert_queue_url=env("ALERT_QUEUE_URL", "redis://localhost:6389/0"),
        alert_queue_stream=env("ALERT_QUEUE_STREAM") or "silentsignal:alert_events",
        jwt_secret=env("USER_JWT_SECRET", "dev-user-secret"),
        token_ttl_minutes=int(env("USER_TOKEN_TTL_MINUTES", "1440")),
        internal_api_key=env("INTERNAL_API_KEY", "dev-internal-key"),
        backend_url=env("USER_BACKEND_URL", "http://127.0.0.1:8000"),
        cancel_window_seconds=float(env("CANCEL_WINDOW_SECONDS", "30")),
        twilio_account_sid=twilio_sid,
        twilio_auth_token=twilio_token,
        twilio_from_number=twilio_from,
        twilio_whatsapp_from=twilio_wa_from,
        twilio_whatsapp_content_sid=twilio_wa_content_sid,
        # Without Twilio credentials we can only dry-run, whatever the flag says.
        sms_dry_run=_bool("SMS_DRY_RUN", True) or not twilio_configured,
        liaison_enabled=_bool("LIAISON_ENABLED", True),
        review_enabled=_bool("REVIEW_ENABLED", True),
        # google-genai also accepts GOOGLE_API_KEY; prefer GEMINI_API_KEY.
        gemini_api_key=env("GEMINI_API_KEY") or env("GOOGLE_API_KEY") or "",
        gemini_model=env("GEMINI_MODEL") or "gemini-3.8-flash",
        # The Liaison must answer inside a hard 3s window, so it gets a fast model.
        gemini_liaison_model=env("GEMINI_LIAISON_MODEL") or "gemini-3.5-flash-lite",
        cors_origins=[o.strip() for o in env("CORS_ORIGINS", "").split(",") if o.strip()],
        beacon_private_key=env("BEACON_PRIVATE_KEY", ""),
    )
