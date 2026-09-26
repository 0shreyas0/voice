"""User auth (CONTRACTS.md §1): bcrypt passwords, HS256 JWTs backed by `sessions` rows.

Dependencies for routes:
    get_current_user      -> CurrentUser; 401 if unauthenticated
    require_internal      -> None; 401 unless X-Internal-Key matches INTERNAL_API_KEY
    get_user_or_internal  -> CurrentUser, or None for internal callers
"""
import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import HTTPException, Request

from user_backend import repo
from user_backend.config import get_settings

INTERNAL_KEY_HEADER = "X-Internal-Key"


@dataclass(frozen=True)
class CurrentUser:
    id: str
    email: str
    name: str
    scope: str  # always "full" (read-only tokens were removed with the Session Companion)


# ── passwords ────────────────────────────────────────────────────
# bcrypt only uses the first 72 bytes (bcrypt>=5 raises instead of truncating), so truncate explicitly.


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode()[:72], bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode()[:72], password_hash.encode())


# ── tokens ───────────────────────────────────────────────────────


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def issue_token(user_id, scope: str = "full") -> str:
    """Sign a JWT and record its session row (validation requires both)."""
    settings = get_settings()
    session_id = uuid.uuid4()
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.token_ttl_minutes)
    claims = {"sub": str(user_id), "sid": str(session_id), "scope": scope, "exp": expires_at}
    token = jwt.encode(claims, settings.jwt_secret, algorithm="HS256")
    repo.create_session(session_id, user_id, _token_hash(token), scope, expires_at)
    return token


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(status_code=401, detail=detail, headers={"WWW-Authenticate": "Bearer"})


def _authenticate(request: Request) -> CurrentUser:
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise _unauthorized("not authenticated")
    token = token.strip()
    try:
        claims = jwt.decode(
            token, get_settings().jwt_secret, algorithms=["HS256"], options={"require": ["exp", "sub", "sid", "scope"]}
        )
        user_id, session_id = uuid.UUID(claims["sub"]), uuid.UUID(claims["sid"])
    except (jwt.InvalidTokenError, ValueError, TypeError):
        raise _unauthorized("invalid or expired token")
    row = repo.get_session_user(session_id, user_id, _token_hash(token), claims["scope"])
    if row is None:
        raise _unauthorized("invalid or expired token")
    return CurrentUser(id=str(row["id"]), email=row["email"], name=row["name"], scope=row["scope"])


# ── dependencies ─────────────────────────────────────────────────


def get_current_user(request: Request) -> CurrentUser:
    return _authenticate(request)


def require_internal(request: Request) -> None:
    key = request.headers.get(INTERNAL_KEY_HEADER, "")
    if not secrets.compare_digest(key.encode(), get_settings().internal_api_key.encode()):
        raise HTTPException(status_code=401, detail="invalid internal key")


def get_user_or_internal(request: Request) -> CurrentUser | None:
    """Internal callers (X-Internal-Key present, must be valid) → None; otherwise a user token is required."""
    if INTERNAL_KEY_HEADER in request.headers:
        require_internal(request)
        return None
    return get_current_user(request)
