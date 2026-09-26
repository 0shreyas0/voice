"""Safety config (M6/M7): code word, cancel word, sensitivity. Words are never returned unmasked."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user

router = APIRouter(prefix="/api/config", tags=["config"])


class PhraseIn(BaseModel):
    phrase: str

    @field_validator("phrase")
    @classmethod
    def normalize(cls, v: str) -> str:
        v = " ".join(v.split()).lower()
        if not v:
            raise ValueError("phrase must not be empty")
        if len(v) > 60:
            raise ValueError("phrase must be at most 60 characters")
        return v


class SensitivityIn(BaseModel):
    level: Literal["low", "medium", "high"]


def mask(phrase: str | None) -> str | None:
    """First character, then '*' per remaining character; spaces kept."""
    if not phrase:
        return None
    return phrase[0] + "".join(" " if ch == " " else "*" for ch in phrase[1:])


def config_response(row: dict | None) -> dict:
    row = row or {"codeword": None, "cancelword": None, "sensitivity_level": "medium"}
    return {
        "codeword_set": bool(row["codeword"]),
        "cancelword_set": bool(row["cancelword"]),
        "codeword_masked": mask(row["codeword"]),
        "cancelword_masked": mask(row["cancelword"]),
        "sensitivity_level": row["sensitivity_level"],
    }


def _set_phrase(user: CurrentUser, field: str, phrase: str) -> dict:
    row, reason = repo.set_phrase(user.id, field, phrase)  # runs collision_check against the other word
    if row is None:
        raise HTTPException(status_code=400, detail=reason)
    return config_response(row)


@router.get("")
def get_config(user: CurrentUser = Depends(get_current_user)):
    return config_response(repo.get_safety_config(user.id))


@router.put("/codeword")
def set_codeword(body: PhraseIn, user: CurrentUser = Depends(get_current_user)):
    return _set_phrase(user, "codeword", body.phrase)


@router.put("/cancelword")
def set_cancelword(body: PhraseIn, user: CurrentUser = Depends(get_current_user)):
    return _set_phrase(user, "cancelword", body.phrase)


@router.put("/sensitivity")
def set_sensitivity(body: SensitivityIn, user: CurrentUser = Depends(get_current_user)):
    return config_response(repo.set_sensitivity(user.id, body.level))
