"""Auth endpoints (M5): signup, login, me."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field, field_validator

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user, hash_password, issue_token, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


class SignupIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    name: str

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("name must not be empty")
        return v


class LoginIn(BaseModel):
    email: str
    password: str


def _token_response(user: dict) -> dict:
    return {
        "access_token": issue_token(user["id"]),
        "token_type": "bearer",
        "user": {"id": user["id"], "email": user["email"], "name": user["name"]},
    }


@router.post("/signup", status_code=201)
def signup(body: SignupIn):
    user = repo.create_user(body.email.lower(), hash_password(body.password), body.name)
    if user is None:
        raise HTTPException(status_code=409, detail="an account with this email already exists")
    return _token_response(user)


@router.post("/login")
def login(body: LoginIn):
    user = repo.get_user_credentials(body.email.strip().lower())
    if user is None or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="invalid email or password")
    return _token_response(user)


@router.get("/me")
def me(user: CurrentUser = Depends(get_current_user)):
    return {"id": user.id, "email": user.email, "name": user.name}
