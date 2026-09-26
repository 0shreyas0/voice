"""Admin backend (M17–M23): separate service, port 8001. Its only link to the user side is the alert queue.

Run: .venv/Scripts/uvicorn admin_backend.main:app --port 8001

Background workers (started in the lifespan; set ADMIN_BACKGROUND_JOBS=false to disable, e.g. in tests):
  * alert queue consumer loop            (continuous, XREADGROUP blocks 1s)
  * routing escalation sweep             (every ESCALATION_SWEEP_SECONDS)
  * analytics rollup scheduler           (every ANALYTICS_ROLLUP_INTERVAL_SECONDS)
  * health poller                        (every HEALTH_POLL_INTERVAL_SECONDS)
"""
import logging
import os
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from admin_backend.config import get_settings
from admin_backend.routes import accounts, alerts, analytics, audit, auth, health, operators, routing_rules
from admin_backend.services import alert_queue_consumer, analytics_rollup, monitoring
from admin_backend.services.alert_service import sweep_open_alerts

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger(__name__)

ESCALATION_SWEEP_SECONDS = 10


def _every(stop: threading.Event, interval: int, job) -> threading.Thread:
    def loop():
        while not stop.is_set():
            try:
                job()
            except Exception:
                log.exception("background job %s failed", job.__name__)
            stop.wait(interval)

    return threading.Thread(target=loop, name=job.__name__, daemon=True)


def background_jobs_enabled() -> bool:
    return os.environ.get("ADMIN_BACKGROUND_JOBS", "true").strip().lower() not in ("false", "0", "no")


@asynccontextmanager
async def lifespan(app: FastAPI):
    stop = threading.Event()
    threads = []
    if background_jobs_enabled():
        settings = get_settings()
        threads = [
            threading.Thread(target=alert_queue_consumer.run, args=(stop,), name="alert_queue_consumer", daemon=True),
            _every(stop, ESCALATION_SWEEP_SECONDS, sweep_open_alerts),
            _every(stop, settings.analytics_rollup_interval_seconds, analytics_rollup.run_scheduled),
            _every(stop, settings.health_poll_interval_seconds, monitoring.poll_all),
        ]
        for thread in threads:
            thread.start()
        log.info("admin background jobs started: %s", [t.name for t in threads])
    yield
    stop.set()
    for thread in threads:
        thread.join(timeout=5)


app = FastAPI(title="SilentSignal Admin Backend", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)
for module in (auth, accounts, operators, alerts, routing_rules, analytics, audit, health):
    app.include_router(module.router)
