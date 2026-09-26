"""Suite-wide test settings, applied before any app module (and its .env load) is imported.

Startup recovery re-arms *every* pending alert in the shared dev Redis, so a test app or a
test-launched server would pick up other processes' alerts. Recovery tests call it directly.
"""
import os

import pytest

os.environ["ALERT_RECOVERY_ON_STARTUP"] = "false"

# Gemini-side capacity errors: free-tier rate limits (429) and overload (503).
GEMINI_UNAVAILABLE = ("429 RESOURCE_EXHAUSTED", "503 UNAVAILABLE")


def pytest_configure(config):
    # Also declared in pytest.ini; registering here too keeps runs from a parent folder warning-free.
    config.addinivalue_line("markers", "live: requires real external credentials (Twilio / Gemini); skipped when missing")


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    """A live test that failed because Gemini was rate-limited or overloaded is reported as skipped.

    That says nothing about our code (the agents fall back correctly), so it shouldn't read as a failure.
    """
    report = (yield).get_result()
    if report.when != "call" or not report.failed or item.get_closest_marker("live") is None:
        return
    output = report.longreprtext + "".join(content for _, content in report.sections)
    reason = next((sig for sig in GEMINI_UNAVAILABLE if sig in output), None)
    if reason:
        report.outcome = "skipped"
        report.longrepr = (str(item.path), item.location[1] or 0,
                           f"Skipped: Gemini unavailable ({reason}) - provider-side limit/overload, retry later")
