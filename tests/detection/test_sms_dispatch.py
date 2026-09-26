import os
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
import requests
from twilio.base.exceptions import TwilioRestException

from user_backend.services import sms_dispatch
from user_backend.services.sms_dispatch import delivery_status, location_link, render_fallback, send_sms


# ── render_fallback / location_link ──────────────────────────────────────────

def test_render_fallback_is_exact_template():
    msg = render_fallback("Asha", "2026-09-26 22:05 UTC", "https://maps.google.com/?q=42.3398,-71.0892")
    assert msg == (
        "SilentSignal Alert: Asha may need help. Detected at 2026-09-26 22:05 UTC.\n"
        "Location: https://maps.google.com/?q=42.3398,-71.0892. This is an automated safety alert."
    )


def test_render_fallback_contains_all_three_fields():
    msg = render_fallback("Demo User", "12:34:56", "location unavailable")
    for field in ("Demo User", "12:34:56", "location unavailable"):
        assert field in msg


def test_render_fallback_formats_datetime():
    ts = datetime(2026, 9, 26, 22, 5, 7, tzinfo=timezone.utc)
    assert "Detected at 2026-09-26 22:05:07 UTC." in render_fallback("A", ts, "x")


@pytest.mark.parametrize("lat,lng,expected", [
    (42.3398, -71.0892, "https://maps.google.com/?q=42.3398,-71.0892"),
    ("42.5", "-71", "https://maps.google.com/?q=42.5,-71.0"),
    (0, 0, "https://maps.google.com/?q=0.0,0.0"),
    (None, -71.0892, "location unavailable"),
    (42.3398, None, "location unavailable"),
    ("north", "west", "location unavailable"),
    (float("nan"), 1.0, "location unavailable"),
])
def test_location_link(lat, lng, expected):
    assert location_link(lat, lng) == expected


def test_delivery_status_mapping():
    assert delivery_status("sent") == "sent"
    assert delivery_status("failed") == "failed"
    assert delivery_status("dry_run") == "unknown"
    assert delivery_status("weird") == "unknown"


# ── send_sms ─────────────────────────────────────────────────────────────────

@pytest.fixture
def dry_run_env(monkeypatch):
    for key in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"):
        monkeypatch.setenv(key, "")
    monkeypatch.setenv("SMS_DRY_RUN", "false")  # forced back to dry-run because creds are missing


@pytest.fixture
def live_env(monkeypatch):
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "ACtest")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "token")
    monkeypatch.setenv("TWILIO_FROM_NUMBER", "+15550000000")
    monkeypatch.setenv("SMS_DRY_RUN", "false")


class FakeClock:
    def __init__(self):
        self.now = 0.0
        self.sleeps = []

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds


def install_fake_twilio(monkeypatch, outcomes, clock, cost_per_call=0.1):
    """Replace twilio Client; each create() pops the next outcome (exception or sid)."""
    calls = []

    class FakeClient:
        def __init__(self, sid, token, http_client=None):
            self.http_client = http_client
            self.messages = self

        def create(self, to, from_, body):
            calls.append({"to": to, "from_": from_, "body": body, "timeout": self.http_client.timeout})
            clock.now += cost_per_call
            outcome = outcomes.pop(0)
            if isinstance(outcome, Exception):
                raise outcome
            return SimpleNamespace(sid=outcome)

    monkeypatch.setattr(sms_dispatch, "Client", FakeClient)
    monkeypatch.setattr(sms_dispatch, "monotonic", clock.monotonic)
    monkeypatch.setattr(sms_dispatch, "sleep", clock.sleep)
    return calls


def test_dry_run_when_no_credentials(dry_run_env, monkeypatch, caplog):
    monkeypatch.setattr(sms_dispatch, "Client", lambda *a, **k: pytest.fail("Twilio must not be called"))
    with caplog.at_level("INFO"):
        result = send_sms("+15555550100", "hello", is_test=True)
    assert result == {"status": "dry_run", "provider_id": None, "error": None}
    assert "dry-run" in caplog.text and "0100" in caplog.text


def test_sent(live_env, monkeypatch):
    clock = FakeClock()
    calls = install_fake_twilio(monkeypatch, ["SM123"], clock)
    result = send_sms("+15555550100", "hello")
    assert result == {"status": "sent", "provider_id": "SM123", "error": None}
    assert calls == [{"to": "+15555550100", "from_": "+15550000000", "body": "hello", "timeout": 5.0}]


def test_retries_transient_errors_then_succeeds(live_env, monkeypatch):
    clock = FakeClock()
    outcomes = [TwilioRestException(503, "uri", "unavailable"), requests.exceptions.ConnectionError("reset"), "SM9"]
    calls = install_fake_twilio(monkeypatch, outcomes, clock)
    result = send_sms("+15555550100", "hello")
    assert result["status"] == "sent" and result["provider_id"] == "SM9"
    assert len(calls) == 3
    assert clock.sleeps == [0.5, 1.0]
    assert all(c["timeout"] <= 5.0 for c in calls)


def test_permanent_error_is_not_retried(live_env, monkeypatch):
    clock = FakeClock()
    calls = install_fake_twilio(monkeypatch, [TwilioRestException(400, "uri", "invalid 'To' number")], clock)
    result = send_sms("+1bad", "hello")
    assert result["status"] == "failed" and result["provider_id"] is None
    assert "400" in result["error"] and "invalid" in result["error"]
    assert len(calls) == 1 and clock.sleeps == []


def test_all_attempts_fail(live_env, monkeypatch):
    clock = FakeClock()
    outcomes = [requests.exceptions.ConnectionError("down")] * 3
    calls = install_fake_twilio(monkeypatch, outcomes, clock)
    result = send_sms("+15555550100", "hello")
    assert result["status"] == "failed" and "ConnectionError" in result["error"]
    assert len(calls) == 3


def test_timeouts_respect_total_budget(live_env, monkeypatch):
    """A request that hangs for the full 5 s timeout leaves no room for a retry inside the ~6 s budget."""
    clock = FakeClock()
    outcomes = [requests.exceptions.ReadTimeout("read timed out")] * 3
    calls = install_fake_twilio(monkeypatch, outcomes, clock, cost_per_call=5.0)
    result = send_sms("+15555550100", "hello")
    assert result["status"] == "failed" and "Timeout" in result["error"]
    assert len(calls) == 1
    assert clock.now <= sms_dispatch.SMS_TOTAL_BUDGET_SECONDS


def test_retry_timeout_shrinks_to_remaining_budget(live_env, monkeypatch):
    clock = FakeClock()
    outcomes = [requests.exceptions.ReadTimeout("slow"), "SM1"]
    calls = install_fake_twilio(monkeypatch, outcomes, clock, cost_per_call=2.0)
    assert send_sms("+15555550100", "hello")["status"] == "sent"
    assert calls[0]["timeout"] == 5.0
    assert calls[1]["timeout"] == pytest.approx(6.0 - 2.0 - 0.5)


def test_never_raises(monkeypatch):
    def boom():
        raise RuntimeError("config exploded")

    monkeypatch.setattr(sms_dispatch, "get_settings", boom)
    result = send_sms("+15555550100", "hello")
    assert result["status"] == "failed" and "config exploded" in result["error"]


@pytest.mark.parametrize("to,message", [("", "hello"), (None, "hello"), ("+15555550100", "")])
def test_missing_recipient_or_message(to, message):
    assert send_sms(to, message)["status"] == "failed"


# ── TODO C.6: real SMS via Twilio (skipped unless credentials + TEST_SMS_TO exist) ──

@pytest.mark.live
def test_live_twilio_sms(monkeypatch):
    needed = ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER", "TEST_SMS_TO")
    missing = [k for k in needed if not os.environ.get(k)]
    if missing:
        pytest.skip(f"live Twilio test needs {', '.join(missing)}")
    monkeypatch.setenv("SMS_DRY_RUN", "false")
    message = "[TEST] " + render_fallback(
        "SilentSignal live test", datetime.now(timezone.utc), location_link(42.3398, -71.0892)
    )
    result = send_sms(os.environ["TEST_SMS_TO"], message, is_test=True)
    assert result["status"] == "sent", result
    assert result["provider_id"]
