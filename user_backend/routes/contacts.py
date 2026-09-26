"""Trusted contacts (M6). Every query is scoped to the caller's user_id."""
import re
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, field_validator

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user

router = APIRouter(prefix="/api/contacts", tags=["contacts"])

PHONE_RE = re.compile(r"^\+?[0-9]{7,15}$")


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
        if not PHONE_RE.match(v):
            raise ValueError("phone must be 7-15 digits, optionally starting with +")
        return v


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
    return contact


@router.delete("/{contact_id}", status_code=204)
def delete_contact(contact_id: UUID, user: CurrentUser = Depends(get_current_user)):
    # Someone else's contact is reported as missing so its existence isn't leaked.
    if not repo.delete_contact(user.id, contact_id):
        raise HTTPException(status_code=404, detail="contact not found")
    return Response(status_code=204)
