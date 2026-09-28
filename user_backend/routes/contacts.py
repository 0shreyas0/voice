import random
import re
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, field_validator

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user
from user_backend.config import get_settings
from user_backend.db.database import get_redis
from user_backend.services.sms_dispatch import send_sms

router = APIRouter(prefix="/api/contacts", tags=["contacts"])

PHONE_RE = re.compile(r"^\+?[0-9]{7,15}$")
OTP_TTL_SECONDS = 600


class ContactIn(BaseModel):
    name: str
    phone: str
    role: Literal["primary", "secondary", "workplace", "other"] = "other"
    priority_order: int = 0

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("name must not be empty")
        return v

    @field_validator("phone")
    @classmethod
    def normalize_phone(cls, v: str) -> str:
        v = re.sub(r"[\s\-()]", "", v)
        if len(v) == 10 and v.isdigit():
            v = "+91" + v
        if not PHONE_RE.match(v):
            raise ValueError("phone must be 7-15 digits, optionally starting with +")
        return v


class ContactPatchIn(BaseModel):
    name: str | None = None
    role: Literal["primary", "secondary", "workplace", "other"] | None = None
    priority_order: int | None = None

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = v.strip()
        if not v:
            raise ValueError("name must not be empty")
        return v


class VerifyOtpIn(BaseModel):
    otp: str


def _send_contact_otp(user_name: str, contact_id: str, phone: str) -> str:
    otp = f"{random.randint(100000, 999999)}"
    r = get_redis()
    r.set(f"ss:contact_otp:{contact_id}", otp, ex=OTP_TTL_SECONDS)
    msg = f"SilentSignal: Your verification code for {user_name}'s emergency safety circle is {otp}. Enter this in the app to confirm."
    res = send_sms(phone, msg)
    print(f"\n[OTP SMS] Phone: {phone} | OTP: {otp} | Status: {res.get('status')} | Error: {res.get('error')}\n", flush=True)
    return otp


@router.get("")
def list_contacts(redact_phone: bool = False, user: CurrentUser = Depends(get_current_user)):
    contacts = repo.list_contacts(user.id)
    if redact_phone:
        contacts = [{**c, "phone": "***" + c["phone"][-4:]} for c in contacts]
    return contacts


@router.post("", status_code=201)
def create_contact(body: ContactIn, user: CurrentUser = Depends(get_current_user)):
    contact = repo.create_contact(user.id, body.name, body.phone, body.role, body.priority_order)
    if contact is None:
        raise HTTPException(status_code=409, detail="you already have a contact with this phone number")
    
    otp = _send_contact_otp(user.name, str(contact["id"]), contact["phone"])
    settings = get_settings()
    debug_otp = otp if settings.sms_dry_run else None
    return {**contact, "otp_sent": True, "debug_otp": debug_otp}


@router.post("/{contact_id}/send-otp")
def resend_otp(contact_id: UUID, user: CurrentUser = Depends(get_current_user)):
    contact = repo.get_contact(user.id, contact_id)
    if contact is None:
        raise HTTPException(status_code=404, detail="contact not found")
    otp = _send_contact_otp(user.name, str(contact["id"]), contact["phone"])
    settings = get_settings()
    debug_otp = otp if settings.sms_dry_run else None
    return {"otp_sent": True, "debug_otp": debug_otp}


@router.post("/{contact_id}/verify-otp")
def verify_otp(contact_id: UUID, body: VerifyOtpIn, user: CurrentUser = Depends(get_current_user)):
    contact = repo.get_contact(user.id, contact_id)
    if contact is None:
        raise HTTPException(status_code=404, detail="contact not found")
    
    r = get_redis()
    stored_otp = r.get(f"ss:contact_otp:{contact_id}")
    input_otp = body.otp.strip()
    
    if stored_otp and stored_otp == input_otp:
        r.delete(f"ss:contact_otp:{contact_id}")
    elif get_settings().sms_dry_run and input_otp == "123456":
        pass
    else:
        raise HTTPException(status_code=400, detail="invalid or expired verification code")
    
    verified = repo.verify_contact(user.id, contact_id)
    return {"verified": True, "contact": verified}


@router.patch("/{contact_id}")
def update_contact(contact_id: UUID, body: ContactPatchIn, user: CurrentUser = Depends(get_current_user)):
    contact = repo.update_contact(
        user.id,
        contact_id,
        name=body.name,
        role=body.role,
        priority_order=body.priority_order,
    )
    if contact is None:
        raise HTTPException(status_code=404, detail="contact not found")
    return contact


@router.delete("/{contact_id}", status_code=204)
def delete_contact(contact_id: UUID, user: CurrentUser = Depends(get_current_user)):
    # Someone else's contact is reported as missing so its existence isn't leaked.
    if not repo.delete_contact(user.id, contact_id):
        raise HTTPException(status_code=404, detail="contact not found")
    return Response(status_code=204)


