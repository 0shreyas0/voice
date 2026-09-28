"""User backend FastAPI app. Run: uvicorn user_backend.main:app --port 8000"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from user_backend.config import get_settings
from user_backend.routes import alerts, auth, config, contacts, internal, status

app = FastAPI(title="SilentSignal User Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(contacts.router)
app.include_router(config.router)
app.include_router(alerts.router)
app.include_router(status.router)
app.include_router(internal.router)

from user_backend.routes import beacon, detection, dispatch  # noqa: E402
from user_backend.services import alert_trigger  # noqa: E402

app.include_router(detection.router)
app.include_router(dispatch.router)
app.include_router(beacon.router)
# Re-arm alert countdowns lost in a restart (ALERT_RECOVERY_ON_STARTUP=false disables).
app.router.add_event_handler("startup", alert_trigger.recover_on_startup)
