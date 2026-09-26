"""Admin account management (super_admin only)."""
from typing import Literal

import bcrypt
import psycopg
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field

from admin_backend.db.database import get_conn
from admin_backend.services.audit_service import record_audit
from admin_backend.services.rbac import CurrentAdmin, require_role

router = APIRouter(prefix="/admin/accounts", tags=["accounts"])


class AccountCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    role: Literal["super_admin", "admin", "operator"]


@router.get("")
def list_accounts(admin: CurrentAdmin = Depends(require_role("super_admin"))):
    with get_conn() as conn:
        return conn.execute("SELECT id, email, role, created_at FROM admin_accounts ORDER BY created_at, email").fetchall()


@router.post("", status_code=201)
def create_account(body: AccountCreate, admin: CurrentAdmin = Depends(require_role("super_admin"))):
    password_hash = bcrypt.hashpw(body.password.encode(), bcrypt.gensalt()).decode()
    try:
        with get_conn() as conn:
            account = conn.execute(
                "INSERT INTO admin_accounts (email, password_hash, role) VALUES (%s, %s, %s) RETURNING id, email, role, created_at",
                (body.email.lower(), password_hash, body.role),
            ).fetchone()
            record_audit(conn, admin.id, "create_admin_account", "admin_accounts", account["id"],
                         {"email": account["email"], "role": account["role"]})
    except psycopg.errors.UniqueViolation:
        raise HTTPException(409, "email already registered") from None
    return account
