"""SilentSignal agents service (CONTRACTS §7). Run: uvicorn agents.server:app --port 8002

POST /agents/onboarding/chat — Onboarding Agent, acting as the caller (their bearer token).
Returns 503 when no Gemini key is configured.
"""
from contextlib import contextmanager
from typing import Literal

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from google.genai import errors
from pydantic import BaseModel, Field

from agents import onboarding_agent
from agents.backend_client import BackendClient, BackendError
from agents.shared_tool_loop import AgentError, make_client
from user_backend.config import get_settings

app = FastAPI(title="SilentSignal Agents")

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1)


def user_token(authorization: str | None = Header(default=None)) -> str:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="missing bearer token")
    return token


def llm_client():
    if not get_settings().gemini_api_key:
        raise HTTPException(status_code=503, detail="agents unavailable: GEMINI_API_KEY is not configured")
    return make_client()


def backend_options() -> dict:
    """Extra BackendClient kwargs (base_url, transport). Empty = settings.backend_url; tests override."""
    return {}


@contextmanager
def upstream_errors():
    try:
        yield
    except BackendError as exc:
        if exc.status_code in (401, 403):  # the caller's token was rejected by the backend
            raise HTTPException(status_code=exc.status_code, detail=exc.detail)
        raise HTTPException(status_code=502, detail=f"user backend error: {exc}")
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="user backend unreachable")
    except (errors.APIError, AgentError) as exc:
        raise HTTPException(status_code=502, detail=f"agent failed: {type(exc).__name__}")


@app.post("/agents/onboarding/chat")
def onboarding_chat(body: ChatRequest, token: str = Depends(user_token), client=Depends(llm_client),
                    options: dict = Depends(backend_options)):
    messages = [m.model_dump() for m in body.messages]
    with upstream_errors(), BackendClient(token=token, **options) as backend:
        backend.me()  # reject a bad token before spending an LLM call
        reply = onboarding_agent.chat(backend, messages, client=client)
    return {"reply": reply, "messages": messages + [{"role": "assistant", "content": reply}]}

