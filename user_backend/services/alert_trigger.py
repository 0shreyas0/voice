"""Calling layer (TODO C.3): fusion trigger -> alert row -> cancel-window countdown -> dispatch.

handle_trigger        create the alert_events row, set ss:pending_alert, start the in-process
                      countdown (threading.Timer), publish the `triggered` queue event in the background.
on_countdown_expired  re-read the alert; if it was resolved, stop. Otherwise claim it (exactly-once,
                      across threads and processes), run the Liaison Agent (optional: lazily imported,
                      guarded, overall deadline), then send the fallback template to every contact
                      still lacking a dispatch row. Then ss:active_alert.
resolve               atomically resolve, stop the countdown, clear keys, publish `resolved` in the
                      background, run the Incident Review Agent in the background (optional).
dispatch_to_contact   the single send-and-record path, shared by the fallback path and
                      POST /api/alerts/{id}/dispatch.

No LLM takes part in deciding to trigger or to dispatch (R1). Agents may be missing or broken;
the fallback SMS still goes out (MASTER_PROMPT §8 degradation rule 1). Queue publishing never
blocks or breaks dispatch.

"confirmed" (user says it is a real emergency) during the countdown dispatches immediately;
"cancelled" stops it. The DB row is the source of truth: the countdown re-reads it before sending.

Restarts: countdown timers live in this process, but the pending state is durable
(ss:pending_alert:{user_id} = {alert_event_id, dispatch_at}, TTL 1 h, deleted on dispatch/resolve).
On startup recover_pending_alerts() re-arms every unresolved pending alert for
max(0, dispatch_at - now), so an alert whose countdown was lost still dispatches (immediately if
overdue). The ss:dispatch_claim:{alert_id} SET NX claim makes dispatch exactly-once even when
several processes re-arm the same alert. Limit: if a process dies mid-dispatch while holding the
claim, the remaining contacts are not retried until the claim expires (1 h).
"""
import json
import logging
import os
import queue
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone

from user_backend import repo
from user_backend.config import get_settings
from user_backend.db.database import get_redis
from user_backend.services.alert_queue_producer import publish_alert_event
from user_backend.services.sms_dispatch import (
    delivery_status,
    location_link,
    render_fallback,
    send_alert_message,
    send_sms,
    send_whatsapp,
)

log = logging.getLogger(__name__)

LIAISON_DEADLINE_SECONDS = 10.0  # after this, the fallback goes to every contact not yet dispatched
ACTIVE_ALERT_TTL_SECONDS = 3600
PENDING_ALERT_TTL_SECONDS = 3600  # long enough for a restarted server to recover the countdown
DISPATCH_CLAIM_TTL_SECONDS = 3600
QUEUE_RETRY_DELAYS = (1.0, 3.0)  # background re-publish attempts after the first failure
BACKGROUND_THREAD_NAME = "alert-trigger-bg"
PUBLISHER_THREAD_NAME = "alert-queue-publisher"
BEACON_TEST_TEMPLATE = "[TEST] Beacon Link demo from {user_name}. No action needed."

_timers: dict[str, threading.Timer] = {}
_lock = threading.Lock()  # guards _timers, _publisher and handle_trigger's check-then-create
_publish_queue: queue.Queue = queue.Queue()
_publisher: threading.Thread | None = None
_CLAIM_OWNER = f"{os.getpid()}:{uuid.uuid4()}"


# ── Redis keys (CONTRACTS §4) ────────────────────────────────────


def protection_key(user_id) -> str:
    return f"ss:protection:{user_id}"


def pending_key(user_id) -> str:
    return f"ss:pending_alert:{user_id}"


def active_key(user_id) -> str:
    return f"ss:active_alert:{user_id}"


def dispatch_claim_key(alert_id) -> str:
    return f"ss:dispatch_claim:{alert_id}"


def is_beacon(alert: dict) -> bool:
    return (alert.get("confidence_breakdown") or {}).get("source") == "beacon_link"


def pending_alert_id(user_id) -> str | None:
    raw = get_redis().get(pending_key(user_id))
    return json.loads(raw)["alert_event_id"] if raw else None


def current_alert_id(user_id) -> str | None:
    """The user's pending (counting down) or active (dispatched, unresolved) alert, if any."""
    return pending_alert_id(user_id) or get_redis().get(active_key(user_id))


def _clear_keys(user_id, alert_id: str) -> None:
    r = get_redis()
    if pending_alert_id(user_id) == alert_id:
        r.delete(pending_key(user_id))
    if r.get(active_key(user_id)) == alert_id:
        r.delete(active_key(user_id))


# ── background work ──────────────────────────────────────────────


def _background(target, *args) -> None:
    threading.Thread(target=target, args=args, name=BACKGROUND_THREAD_NAME, daemon=True).start()


def _enqueue_publish(alert: dict, event_type: str) -> None:
    """Queue events are sent in order by one worker thread, so `resolved` never overtakes `triggered`."""
    global _publisher
    with _lock:
        if _publisher is None or not _publisher.is_alive():
            _publisher = threading.Thread(target=_publisher_loop, name=PUBLISHER_THREAD_NAME, daemon=True)
            _publisher.start()
    _publish_queue.put((alert, event_type))


def _publisher_loop() -> None:
    while True:
        alert, event_type = _publish_queue.get()
        try:
            _publish(alert, event_type)
        finally:
            _publish_queue.task_done()


def _publish(alert: dict, event_type: str) -> None:
    for delay in (0.0, *QUEUE_RETRY_DELAYS):
        time.sleep(delay)
        if publish_alert_event(alert, event_type):
            try:
                repo.mark_queue_published(alert["id"])
            except Exception:
                log.exception("alert_event_id=%s: mark_queue_published failed", alert["id"])
            return
    log.error("alert_event_id=%s: gave up publishing %s event", alert["id"], event_type)


def _review(alert_id: str) -> None:
    try:
        from agents.review_agent import review_alert

        review_alert(alert_id)
    except Exception:  # includes ImportError: agents may degrade
        log.exception("alert_event_id=%s: review agent failed", alert_id)


# ── trigger → countdown ──────────────────────────────────────────


def _start_countdown(alert_id: str, delay: float) -> None:
    """Caller holds _lock."""
    timer = threading.Timer(delay, on_countdown_expired, args=(alert_id,))
    timer.daemon = True
    _timers[alert_id] = timer
    timer.start()


def handle_trigger(user_id, fusion_result: dict, location=(None, None), is_test: bool = False) -> dict:
    """Start an alert for a fusion trigger, unless one is already pending/active for this user.

    Returns {"alert_event_id", "dispatch_at", "cancel_window_seconds", "pending_alert_id"}:
    the first three for a new alert, only pending_alert_id when an existing one blocked it.
    """
    window = get_settings().cancel_window_seconds
    lat, lng = location
    with _lock:
        existing = current_alert_id(user_id)
        if existing:
            return {"alert_event_id": None, "dispatch_at": None, "cancel_window_seconds": None,
                    "pending_alert_id": existing}
        alert = repo.create_alert_event(
            user_id, confidence_breakdown=fusion_result["confidence_breakdown"], location_lat=lat, location_lng=lng,
            is_test=is_test,
        )
        alert_id = str(alert["id"])
        dispatch_at = (alert["triggered_at"] + timedelta(seconds=window)).isoformat()
        get_redis().set(
            pending_key(user_id),
            json.dumps({"alert_event_id": alert_id, "dispatch_at": dispatch_at}),
            ex=PENDING_ALERT_TTL_SECONDS,
        )
        _start_countdown(alert_id, window)
    log.info("alert_event_id=%s: triggered for user %s, dispatch at %s", alert_id, user_id, dispatch_at)
    if not alert["is_test"] or is_beacon(alert):
        _enqueue_publish(alert, "triggered")
    return {"alert_event_id": alert_id, "dispatch_at": dispatch_at, "cancel_window_seconds": window,
            "pending_alert_id": None}


def on_countdown_expired(alert_id: str) -> None:
    with _lock:
        _timers.pop(alert_id, None)
    try:
        _dispatch_alert(alert_id)
    except Exception:
        log.exception("alert_event_id=%s: dispatch after countdown failed", alert_id)


# ── dispatch ─────────────────────────────────────────────────────


def dispatch_to_contact(alert: dict, contact: dict, message: str, used_fallback_template: bool) -> dict:
    """Send one SMS/WhatsApp alert and record its alert_dispatches row. Returns the /dispatch response shape."""
    result = send_alert_message(contact["phone"], message, is_test=bool(alert["is_test"]))
    sent_via = "sms"
    row = repo.create_dispatch(
        alert["id"], contact["id"], message, sent_via, used_fallback_template, delivery_status(result["status"])
    )
    log.info("alert_event_id=%s: dispatch %s to contact %s: %s (fallback=%s, channel=%s)",
             alert["id"], row["id"], contact["id"], result["status"], used_fallback_template, result.get("channel", "sms"))
    return {"dispatch_id": row["id"], "delivery_status": row["delivery_status"],
            "provider_id": result["provider_id"], "error": result["error"]}


def _run_liaison(alert_id: str) -> None:
    """Run the Liaison Agent with an overall deadline. Never raises; never blocks past the deadline."""

    def work():
        try:
            from agents.liaison_agent import run_liaison

            run_liaison(alert_id)
        except Exception:  # includes ImportError: agents may degrade
            log.exception("alert_event_id=%s: liaison agent failed; using fallback template", alert_id)

    thread = threading.Thread(target=work, name="alert-liaison", daemon=True)
    thread.start()
    thread.join(LIAISON_DEADLINE_SECONDS)
    if thread.is_alive():
        log.warning("alert_event_id=%s: liaison agent exceeded %ss; using fallback template",
                    alert_id, LIAISON_DEADLINE_SECONDS)


def _send_fallback_to_remaining(alert: dict) -> None:
    user = repo.get_user(alert["user_id"])
    if alert["is_test"] and is_beacon(alert):
        message = BEACON_TEST_TEMPLATE.format(user_name=user["name"])
    else:
        message = render_fallback(
            user["name"], alert["triggered_at"], location_link(alert["location_lat"], alert["location_lng"])
        )
    for contact in repo.list_contacts(alert["user_id"]):
        if not contact["is_verified"]:
            continue
        current = repo.get_alert_event(alert["id"])
        if current["resolution"] == "cancelled":
            log.info("alert_event_id=%s: cancelled during dispatch; stopping", alert["id"])
            return
        if any(d["contact_id"] == contact["id"] for d in repo.list_dispatches(alert["id"])):
            continue
        dispatch_to_contact(current, contact, message, used_fallback_template=True)


def _should_dispatch(alert: dict) -> bool:
    """Unresolved, or confirmed by the user as a real emergency."""
    return alert["resolved_at"] is None or alert["resolution"] == "confirmed"


def _dispatch_alert(alert_id: str) -> None:
    alert = repo.get_alert_event(alert_id)
    if alert is None:
        return
    user_id = alert["user_id"]
    if not _should_dispatch(alert):
        _clear_keys(user_id, alert_id)
        log.info("alert_event_id=%s: resolved (%s) before dispatch; nothing sent", alert_id, alert["resolution"])
        return
    if not get_redis().set(dispatch_claim_key(alert_id), _CLAIM_OWNER, nx=True, ex=DISPATCH_CLAIM_TTL_SECONDS):
        log.info("alert_event_id=%s: dispatch already claimed elsewhere; skipping", alert_id)
        return
    if get_settings().liaison_enabled and not is_beacon(alert):
        _run_liaison(alert_id)
    _send_fallback_to_remaining(alert)

    r = get_redis()
    r.set(active_key(user_id), alert_id, ex=ACTIVE_ALERT_TTL_SECONDS)
    if pending_alert_id(user_id) == alert_id:
        r.delete(pending_key(user_id))
    if repo.get_alert_event(alert_id)["resolved_at"] is not None:  # resolved meanwhile (or confirmed)
        _clear_keys(user_id, alert_id)


def _dispatch_then_review(alert_id: str) -> None:
    try:
        _dispatch_alert(alert_id)
    except Exception:
        log.exception("alert_event_id=%s: dispatch after confirmation failed", alert_id)
    if get_settings().review_enabled and not is_beacon(repo.get_alert_event(alert_id) or {}):
        _review(alert_id)


# ── resolve ──────────────────────────────────────────────────────


def resolve(alert_id, resolution: str, resolution_method: str | None = None) -> dict | None:
    """Resolve an alert. Returns the updated row, or None if it is missing or already resolved."""
    alert = repo.resolve_alert_event(alert_id, resolution, resolution_method)
    if alert is None:
        return None
    alert_id = str(alert["id"])
    with _lock:
        timer = _timers.pop(alert_id, None)
    if timer is not None:
        timer.cancel()
    _clear_keys(alert["user_id"], alert_id)
    log.info("alert_event_id=%s: resolved %s (%s)", alert_id, resolution, resolution_method)
    if not alert["is_test"] or is_beacon(alert):  # test alerts are never published, except Beacon Link demos
        _enqueue_publish(alert, "resolved")
    if resolution == "confirmed" and timer is not None:
        _background(_dispatch_then_review, alert_id)  # confirmed during countdown: send now
    elif get_settings().review_enabled and not is_beacon(alert):
        _background(_review, alert_id)
    return alert


# ── restart recovery ─────────────────────────────────────────────


def recover_pending_alerts() -> int:
    """Re-arm countdowns lost in a restart. Returns how many alerts were re-armed.

    Stale keys (alert missing, resolved, or malformed value) are deleted. Alerts that already have
    a timer in this process are skipped. Overdue alerts dispatch immediately. Safe to run in several
    processes at once: the dispatch claim lets only one of them send.
    """
    r = get_redis()
    rearmed = 0
    for key in r.scan_iter(match=pending_key("*")):
        try:
            raw = r.get(key)
            if raw is None:
                continue
            data = json.loads(raw)
            alert_id = data["alert_event_id"]
            dispatch_at = datetime.fromisoformat(data["dispatch_at"])
            uuid.UUID(alert_id)
        except (ValueError, KeyError, TypeError):
            log.warning("deleting malformed pending key %s", key)
            r.delete(key)
            continue
        try:
            alert = repo.get_alert_event(alert_id)
            if alert is None or not _should_dispatch(alert):
                r.delete(key)
                continue
            delay = max(0.0, (dispatch_at - datetime.now(timezone.utc)).total_seconds())
            with _lock:
                if alert_id in _timers:
                    continue
                _start_countdown(alert_id, delay)
            rearmed += 1
            log.info("alert_event_id=%s: countdown re-armed, dispatch in %.1fs", alert_id, delay)
        except Exception:
            log.exception("recovery of pending key %s failed", key)
    return rearmed


def recover_on_startup() -> None:
    """App startup hook. Disabled with ALERT_RECOVERY_ON_STARTUP=false. Never raises."""
    raw = os.environ.get("ALERT_RECOVERY_ON_STARTUP", "")
    if raw and raw.strip().lower() not in ("1", "true", "yes", "on"):
        return
    try:
        count = recover_pending_alerts()
        log.info("startup recovery re-armed %d pending alert(s)", count)
    except Exception:
        log.exception("startup recovery of pending alerts failed")
