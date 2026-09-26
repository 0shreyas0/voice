"""SMS dispatch (M10) + the non-LLM fallback template (MASTER_PROMPT §5.3).

`render_fallback` and `location_link` are pure and may be imported by agents/.
`send_sms` never raises: it always returns {"status", "provider_id", "error"}.
"""
import logging
import math
from datetime import datetime
from time import monotonic, sleep

from twilio.base.exceptions import TwilioRestException
from twilio.http.http_client import TwilioHttpClient
from twilio.rest import Client

from user_backend.config import get_settings

log = logging.getLogger(__name__)

FALLBACK_TEMPLATE = (
    "SilentSignal Alert: {user_name} may need help. Detected at {timestamp}.\n"
    "Location: {location_link}. This is an automated safety alert."
)

SMS_TIMEOUT_SECONDS = 5.0  # per Twilio request (socket connect/read timeout)
SMS_TOTAL_BUDGET_SECONDS = 6.0  # all attempts + backoff
SMS_MAX_ATTEMPTS = 3
SMS_BACKOFF_SECONDS = (0.5, 1.0)  # before attempt 2, 3
MIN_ATTEMPT_SECONDS = 1.0  # don't start an attempt with less time than this left

_DELIVERY_STATUS = {"sent": "sent", "failed": "failed", "dry_run": "unknown"}


def delivery_status(status: str) -> str:
    """Map a send_sms status to an alert_dispatches.delivery_status value."""
    return _DELIVERY_STATUS.get(status, "unknown")


def location_link(lat, lng) -> str:
    try:
        lat, lng = float(lat), float(lng)
    except (TypeError, ValueError):
        return "location unavailable"
    if not (math.isfinite(lat) and math.isfinite(lng)):
        return "location unavailable"
    return f"https://maps.google.com/?q={lat},{lng}"


def render_fallback(user_name, timestamp, location_link) -> str:
    """Exactly the §5.3 template. `timestamp` may be a datetime or a preformatted string."""
    if isinstance(timestamp, datetime):
        timestamp = timestamp.strftime("%Y-%m-%d %H:%M:%S %Z").rstrip()
    return FALLBACK_TEMPLATE.format(user_name=user_name, timestamp=timestamp, location_link=location_link)


def _result(status: str, provider_id=None, error=None) -> dict:
    return {"status": status, "provider_id": provider_id, "error": error}


def _mask(phone: str) -> str:
    return "***" + str(phone)[-4:]


def _send_via_twilio(settings, to: str, message: str) -> dict:
    http_client = TwilioHttpClient(timeout=SMS_TIMEOUT_SECONDS)
    client = Client(settings.twilio_account_sid, settings.twilio_auth_token, http_client=http_client)
    deadline = monotonic() + SMS_TOTAL_BUDGET_SECONDS
    error = "no attempt made"
    for attempt in range(SMS_MAX_ATTEMPTS):
        if attempt:
            backoff = SMS_BACKOFF_SECONDS[attempt - 1]
            if deadline - monotonic() - backoff < MIN_ATTEMPT_SECONDS:
                break
            sleep(backoff)
        http_client.timeout = min(SMS_TIMEOUT_SECONDS, deadline - monotonic())
        try:
            sms = client.messages.create(to=to, from_=settings.twilio_from_number, body=message)
            return _result("sent", provider_id=sms.sid)
        except TwilioRestException as exc:
            error = f"twilio {exc.status}: {exc.msg}"
            if exc.status < 500 and exc.status != 429:
                break  # permanent (bad number, auth, ...): retrying won't help
        except Exception as exc:  # network error / timeout
            error = f"{type(exc).__name__}: {exc}"
        log.warning("SMS to %s attempt %d failed: %s", _mask(to), attempt + 1, error)
    return _result("failed", error=error)


def send_sms(to: str, message: str, is_test: bool = False) -> dict:
    """Send one SMS. Returns {"status": "sent"|"failed"|"dry_run", "provider_id", "error"}. Never raises."""
    try:
        if not to or not message:
            return _result("failed", error="missing recipient or message")
        settings = get_settings()
        if settings.sms_dry_run:
            log.info("[dry-run] SMS to %s (is_test=%s): %s", _mask(to), is_test, message)
            return _result("dry_run")
        result = _send_via_twilio(settings, to, message)
        log.info("SMS to %s (is_test=%s): %s %s", _mask(to), is_test, result["status"], result["error"] or "")
        return result
    except Exception as exc:
        log.exception("send_sms failed unexpectedly")
        return _result("failed", error=f"{type(exc).__name__}: {exc}")
