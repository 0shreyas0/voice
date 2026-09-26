"""Admin auth + RBAC (M17). JWT HS256 with ADMIN_JWT_SECRET; claims sub, role, exp.

Role order: super_admin > admin > operator. Use `Depends(require_role("admin"))` on a route to
allow that role and everything above it. 401 = unauthenticated, 403 = insufficient role.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request

from admin_backend.config import get_settings
from admin_backend.db.database import get_conn

ROLE_RANK = {"operator": 1, "admin": 2, "super_admin": 3}


@dataclass(frozen=True)
class CurrentAdmin:
    id: str
    email: str
    role: str


def create_token(account_id, role: str) -> str:
    settings = get_settings()
    exp = datetime.now(timezone.utc) + timedelta(minutes=settings.token_ttl_minutes)
    return jwt.encode({"sub": str(account_id), "role": role, "exp": exp}, settings.jwt_secret, algorithm="HS256")


def get_current_admin(request: Request) -> CurrentAdmin:
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(401, "not authenticated")
    try:
        claims = jwt.decode(token, get_settings().jwt_secret, algorithms=["HS256"],
                            options={"require": ["sub", "role", "exp"]})
    except jwt.PyJWTError:
        raise HTTPException(401, "invalid or expired token") from None
    with get_conn() as conn:
        # The DB is the source of truth for the role; the account must still exist.
        row = conn.execute("SELECT id, email, role FROM admin_accounts WHERE id::text = %s", (claims["sub"],)).fetchone()
    if row is None:
        raise HTTPException(401, "account not found")
    return CurrentAdmin(id=str(row["id"]), email=row["email"], role=row["role"])


def require_role(min_role: str):
    def dependency(admin: CurrentAdmin = Depends(get_current_admin)) -> CurrentAdmin:
        if ROLE_RANK[admin.role] < ROLE_RANK[min_role]:
            raise HTTPException(403, "insufficient role")
        return admin

    return dependency
