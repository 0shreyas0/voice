"""Test doubles for the agents: a scripted google-genai client and a mocked user backend."""
import itertools
import json

import httpx
import pytest
from google import genai
from google.genai import errors, types

from agents.backend_client import BackendClient
from user_backend.config import get_settings

_ids = itertools.count(1)

# Real-API tests: marked `live` and skipped without a key (CONTRACTS §0 Tests).
requires_key = pytest.mark.skipif(not get_settings().gemini_api_key, reason="GEMINI_API_KEY not set")


def live(fn):
    return pytest.mark.live(requires_key(fn))


def _response(parts: list[types.Part], finish_reason: str = "STOP") -> types.GenerateContentResponse:
    return types.GenerateContentResponse(candidates=[
        types.Candidate(content=types.Content(role="model", parts=parts), finish_reason=finish_reason)])


def text_response(text: str, finish_reason: str = "STOP") -> types.GenerateContentResponse:
    return _response([types.Part(text=text)], finish_reason)


def tool_response(*calls, text: str | None = None) -> types.GenerateContentResponse:
    """calls: (function_name, args_dict) pairs, returned as parallel function calls. Each part carries
    a thought signature, which the loop must send back unchanged."""
    parts = [types.Part(text=text)] if text else []
    for name, args in calls:
        n = next(_ids)
        parts.append(types.Part(function_call=types.FunctionCall(id=f"call_{n}", name=name, args=args),
                                thought_signature=f"sig-{n}".encode()))
    return _response(parts)


BAD_KEY_MESSAGE = "API key not valid. Please pass a valid API key."


def _error_body(code: int, message: str, status: str) -> dict:
    return {"error": {"code": code, "message": message, "status": status}}


def client_error(code: int = 400, message: str = BAD_KEY_MESSAGE, status: str = "INVALID_ARGUMENT") -> errors.ClientError:
    return errors.ClientError(code, _error_body(code, message, status))


def bad_key_client() -> genai.Client:
    """A real genai.Client whose HTTP layer answers every request like Gemini does for a bad key.
    No network: the httpx client is backed by a MockTransport."""
    def reject(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json=_error_body(400, BAD_KEY_MESSAGE, "INVALID_ARGUMENT"))
    http = httpx.Client(transport=httpx.MockTransport(reject))
    return genai.Client(api_key="invalid-key", http_options=types.HttpOptions(httpx_client=http))


class FakeGenAI:
    """Stand-in for google.genai.Client. `client.models.generate_content(...)` returns queued
    responses (an Exception item is raised) or delegates to `handler(request)`.
    Each recorded request is {"model", "contents", "config"}."""

    def __init__(self, responses=(), *, handler=None):
        self.responses = list(responses)
        self.handler = handler
        self.requests: list[dict] = []
        self.models = self

    def generate_content(self, *, model, contents, config=None):
        snapshot = list(contents) if isinstance(contents, list) else contents  # the loop keeps appending
        request = {"model": model, "contents": snapshot, "config": config}
        self.requests.append(request)
        if self.handler:
            return self.handler(request)
        if not self.responses:
            raise AssertionError("unexpected LLM call")
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def prompt_text(request: dict) -> str:
    """Text of the first user turn of a recorded request (contents may be a plain string)."""
    contents = request["contents"]
    return contents if isinstance(contents, str) else contents[0].parts[0].text


def tool_results(request: dict) -> list[dict]:
    """The function responses in the last user turn of a recorded request: [{id, name, response}]."""
    return [{"id": p.function_response.id, "name": p.function_response.name, "response": p.function_response.response}
            for p in request["contents"][-1].parts if p.function_response]


class MockBackend:
    """httpx.MockTransport-backed user backend. `routes[(method, path)]` = (status, json_body)
    or a callable(request_json) -> (status, json_body). Records (method, path, json, headers)."""

    def __init__(self, routes: dict):
        self.routes = routes
        self.calls: list[tuple] = []

    def _handle(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content) if request.content else None
        self.calls.append((request.method, request.url.path, body, dict(request.headers)))
        route = self.routes.get((request.method, request.url.path))
        if route is None:
            return httpx.Response(404, json={"detail": "Not Found"})
        status, payload = route(body) if callable(route) else route
        return httpx.Response(status, json=payload)

    url = "http://backend.test"

    @property
    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self._handle)

    def client(self, **kwargs) -> BackendClient:
        return BackendClient(self.url, transport=self.transport, **kwargs)

    def bodies(self, method: str, path: str) -> list:
        return [c[2] for c in self.calls if c[0] == method and c[1] == path]
