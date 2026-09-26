"""Health endpoints (M23). Unauthenticated; always HTTP 200 — read `status` in the body."""
from typing import Literal

from fastapi import APIRouter

from admin_backend.services import monitoring

router = APIRouter(tags=["health"])


@router.get("/health")
def health():
    return monitoring.get_overall()


@router.get("/health/{component}")
def health_component(component: Literal["postgres", "redis", "queue", "twilio"]):
    return monitoring.get_component(component)
