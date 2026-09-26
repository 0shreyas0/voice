"""Admin login + current-account endpoints (M17)."""
import bcrypt
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from admin_backend.db.database import get_conn
from admin_backend.services.rbac import CurrentAdmin, create_token, require_role

router = APIRouter(prefix="/admin/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str
    password: str


def _password_ok(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), password_hash.encode())
    except ValueError:  # non-bcrypt hash, e.g. the disabled system account
        return False


@router.post("/login")
def login(body: LoginRequest):
    with get_conn() as conn:
        account = conn.execute(
            "SELECT id, email, role, password_hash FROM admin_accounts WHERE email = %s", (body.email.strip().lower(),)
        ).fetchone()
    if account is None or not _password_ok(body.password, account["password_hash"]):
        raise HTTPException(401, "invalid email or password")
    return {
        "access_token": create_token(account["id"], account["role"]),
        "token_type": "bearer",
        "admin": {"id": account["id"], "email": account["email"], "role": account["role"]},
    }


@router.get("/me")
def me(admin: CurrentAdmin = Depends(require_role("operator"))):
    return {"id": admin.id, "email": admin.email, "role": admin.role}
