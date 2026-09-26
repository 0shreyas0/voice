"""Thin async client over the SilentSignal user backend REST API (CONTRACTS.md §2).

One instance = one user's session: every request carries that user's bearer token,
so the backend's ownership checks scope all data to that user. No business logic here.
"""
import httpx

# Explicit timeouts on every call (MASTER_PROMPT §8). Read timeout leaves room for the
# backend's own capped SMS retry on POST /api/test-alert.
DEFAULT_TIMEOUT = httpx.Timeout(15.0, connect=5.0)


class BackendError(Exception):
    """Non-2xx response from the backend. `detail` is FastAPI's `{"detail": ...}` payload."""

    def __init__(self, status_code: int, detail):
        self.status_code = status_code
        self.detail = detail
        super().__init__(f"{status_code}: {_format_detail(detail)}")


def _format_detail(detail) -> str:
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
    def __init__(self, base_url: str, token: str | None = None, *, transport=None, timeout=DEFAULT_TIMEOUT):
        self._http = httpx.AsyncClient(base_url=base_url, timeout=timeout, transport=transport)
        self.user: dict | None = None  # {id, email, name} of the session user
        if token:
            self._http.headers["Authorization"] = f"Bearer {token}"

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        await self.aclose()

    async def aclose(self) -> None:
        await self._http.aclose()

    async def _request(self, method: str, path: str, **kwargs):
        resp = await self._http.request(method, path, **kwargs)
        if resp.status_code >= 400:
            try:
                body = resp.json()
                detail = body.get("detail", body) if isinstance(body, dict) else body
            except ValueError:
                detail = resp.text or resp.reason_phrase
            raise BackendError(resp.status_code, detail)
        return resp.json() if resp.content else None

    # ── session ────────────────────────────────────────────────────────
    async def login(self, email: str, password: str) -> dict:
        data = await self._request("POST", "/api/auth/login", json={"email": email, "password": password})
        self._http.headers["Authorization"] = f"Bearer {data['access_token']}"
        self.user = data["user"]
        return self.user

    async def fetch_me(self) -> dict:
        self.user = await self._request("GET", "/api/auth/me")
        return self.user

    # ── reads ──────────────────────────────────────────────────────────
    async def get_alert_history(self, limit=10, since: str | None = None) -> dict:
        params = {"limit": limit}
        if since is not None:
            params["since"] = since
        return await self._request("GET", "/api/alerts", params=params)

    async def get_current_status(self) -> dict:
        return await self._request("GET", "/api/status")

    async def list_contacts(self, redact_phone: bool = True) -> list:
        params = {"redact_phone": "true"} if redact_phone else {}
        return await self._request("GET", "/api/contacts", params=params)

    async def get_last_alert_summary(self) -> dict:
        return await self._request("GET", "/api/alerts/latest/summary")

    # ── writes (all validated by the backend) ──────────────────────────
    async def add_contact(self, name: str, phone: str, role: str | None = None) -> dict:
        body = {"name": name, "phone": phone}
        if role is not None:
            body["role"] = role
        return await self._request("POST", "/api/contacts", json=body)

    async def set_codeword(self, phrase: str) -> dict:
        return await self._request("PUT", "/api/config/codeword", json={"phrase": phrase})

    async def set_cancelword(self, phrase: str) -> dict:
        return await self._request("PUT", "/api/config/cancelword", json={"phrase": phrase})

    async def set_sensitivity(self, level: str) -> dict:
        return await self._request("PUT", "/api/config/sensitivity", json={"level": level})

    async def send_test_alert(self, contact_id: str) -> dict:
        # The body is exactly {"contact_id"}: the backend rejects extra fields and always
        # sends its own hard-coded TEST template.
        return await self._request("POST", "/api/test-alert", json={"contact_id": contact_id})
