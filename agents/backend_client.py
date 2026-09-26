"""Thin sync client over the SilentSignal user backend REST API (CONTRACTS.md §2).

Agents never touch a database: every read and write goes through these endpoints (R2).
Two auth modes:
  - user mode:     BackendClient(token=...)     -> `Authorization: Bearer <token>` (acts as that user)
  - internal mode: BackendClient.internal()     -> `X-Internal-Key` (Liaison / Review agents)
"""
import httpx

from user_backend.config import get_settings

# Explicit timeouts on every call (MASTER_PROMPT §8). The read timeout leaves room for the
# backend's own capped SMS retry on POST /api/alerts/{id}/dispatch.
DEFAULT_TIMEOUT = httpx.Timeout(15.0, connect=3.0)


class BackendError(Exception):
    """Non-2xx response from the backend. `detail` is FastAPI's `{"detail": ...}` payload."""

    def __init__(self, status_code: int, detail):
        self.status_code = status_code
        self.detail = detail
        super().__init__(f"{status_code}: {format_detail(detail)}")


def format_detail(detail) -> str:
    # Pydantic 422s arrive as a list of {loc, msg, ...}; flatten them into one readable line.
    if isinstance(detail, list):
        parts = []
        for err in detail:
            if isinstance(err, dict):
                loc = ".".join(str(p) for p in err.get("loc", []) if p != "body")
                parts.append(f"{loc}: {err.get('msg')}" if loc else str(err.get("msg")))
            else:
                parts.append(str(err))
        return "; ".join(parts)
    return str(detail)


class BackendClient:
    def __init__(self, base_url: str | None = None, *, token: str | None = None,
                 internal_key: str | None = None, transport=None, timeout=DEFAULT_TIMEOUT):
        headers = {}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        if internal_key:
            headers["X-Internal-Key"] = internal_key
        self._http = httpx.Client(base_url=base_url or get_settings().backend_url,
                                  headers=headers, timeout=timeout, transport=transport)

    @classmethod
    def internal(cls, base_url: str | None = None, **kwargs) -> "BackendClient":
        return cls(base_url, internal_key=get_settings().internal_api_key, **kwargs)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def close(self) -> None:
        self._http.close()

    def _request(self, method: str, path: str, **kwargs):
        resp = self._http.request(method, path, **kwargs)
        if resp.status_code >= 400:
            try:
                body = resp.json()
                detail = body.get("detail", body) if isinstance(body, dict) else body
            except ValueError:
                detail = resp.text or resp.reason_phrase
            raise BackendError(resp.status_code, detail)
        return resp.json() if resp.content else None

    # ── auth ───────────────────────────────────────────────────────────
    def login(self, email: str, password: str) -> dict:
        """Log in and use the returned token for every later call on this client."""
        data = self._request("POST", "/api/auth/login", json={"email": email, "password": password})
        self._http.headers["Authorization"] = f"Bearer {data['access_token']}"
        return data

    def me(self) -> dict:
        return self._request("GET", "/api/auth/me")

    # ── user config (Onboarding Agent) ─────────────────────────────────
    def add_contact(self, name: str, phone: str, role: str | None = None) -> dict:
        body = {"name": name, "phone": phone}
        if role is not None:
            body["role"] = role
        return self._request("POST", "/api/contacts", json=body)

    def set_codeword(self, phrase: str) -> dict:
        return self._request("PUT", "/api/config/codeword", json={"phrase": phrase})

    def set_cancelword(self, phrase: str) -> dict:
        return self._request("PUT", "/api/config/cancelword", json={"phrase": phrase})

    def set_sensitivity(self, level: str) -> dict:
        return self._request("PUT", "/api/config/sensitivity", json={"level": level})

    def get_config(self) -> dict:
        return self._request("GET", "/api/config")

    def list_contacts(self) -> list:
        return self._request("GET", "/api/contacts")

    # ── internal (Liaison / Review agents) ─────────────────────────────
    def get_alert_context(self, alert_id: str) -> dict:
        return self._request("GET", f"/api/internal/alerts/{alert_id}/context")

    def dispatch(self, alert_id: str, contact_id: str, message: str, sent_via: str,
                 used_fallback_template: bool) -> dict:
        return self._request("POST", f"/api/alerts/{alert_id}/dispatch", json={
            "contact_id": contact_id,
            "message": message,
            "sent_via": sent_via,
            "used_fallback_template": used_fallback_template,
        })

    def set_summary(self, alert_id: str, summary_text: str) -> dict:
        return self._request("PUT", f"/api/internal/alerts/{alert_id}/summary",
                             json={"summary_text": summary_text})
