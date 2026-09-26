"""Phase B checkpoint: full auth -> contacts -> config -> alerts flow over HTTP, no manual DB edits.

Run against a live user backend:
    .venv/Scripts/python -m uvicorn user_backend.main:app --port 8010
    .venv/Scripts/python scripts/checkpoint_phase_b.py [base_url]     (default http://localhost:8010)

Prints PASS/FAIL per step; exits 1 if any step fails.
"""
import sys
import uuid

import httpx

BASE_URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8010"
PASSWORD = "checkpoint-password-123"

results: list[bool] = []


def step(name: str, ok: bool, detail: str = "") -> bool:
    results.append(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))
    return ok


def signup(c: httpx.Client, name: str) -> tuple[httpx.Response, str]:
    email = f"checkpoint-{uuid.uuid4()}@test.dev"
    return c.post("/api/auth/signup", json={"email": email, "password": PASSWORD, "name": name}), email


def main() -> int:
    with httpx.Client(base_url=BASE_URL, timeout=10) as c:
        # ── auth ──
        r, email = signup(c, "Checkpoint User")
        if not step("signup -> 201 with token", r.status_code == 201 and "access_token" in r.json(), r.text):
            return 1
        r2, _ = signup(c, "Other User")
        other = {"Authorization": f"Bearer {r2.json()['access_token']}"}

        r = c.post("/api/auth/signup", json={"email": email, "password": PASSWORD, "name": "Dup"})
        step("duplicate signup -> 409", r.status_code == 409, r.text)

        r = c.post("/api/auth/login", json={"email": email, "password": "wrong-password"})
        step("login with wrong password -> 401", r.status_code == 401, r.text)

        r = c.post("/api/auth/login", json={"email": email, "password": PASSWORD})
        if not step("login -> 200 with token", r.status_code == 200 and "access_token" in r.json(), r.text):
            return 1
        auth = {"Authorization": f"Bearer {r.json()['access_token']}"}

        step("protected route without token -> 401", c.get("/api/auth/me").status_code == 401)
        step("protected route with garbage token -> 401",
             c.get("/api/auth/me", headers={"Authorization": "Bearer garbage"}).status_code == 401)
        r = c.get("/api/auth/me", headers=auth)
        step("protected route with token -> 200", r.status_code == 200 and r.json()["email"] == email, r.text)

        # ── contacts ──
        r = c.post("/api/contacts", headers=auth, json={"name": "Priya", "phone": "+15555550100", "role": "primary"})
        step("add primary contact -> 201", r.status_code == 201, r.text)
        r = c.post("/api/contacts", headers=auth, json={"name": "Sam", "phone": "+1 555 555 0101", "role": "secondary", "priority_order": 1})
        step("add secondary contact -> 201", r.status_code == 201, r.text)
        sam_id = r.json().get("id")
        r = c.post("/api/contacts", headers=auth, json={"name": "Priya again", "phone": "+15555550100"})
        step("duplicate phone -> 409", r.status_code == 409, r.text)
        r = c.post("/api/contacts", headers=auth, json={"name": "Bad", "phone": "12"})
        step("bad phone -> 422", r.status_code == 422, r.text)
        r = c.get("/api/contacts", headers=auth)
        step("list contacts in priority order", [x["name"] for x in r.json()] == ["Priya", "Sam"], r.text)
        r = c.get("/api/contacts", headers=auth, params={"redact_phone": "true"})
        step("list contacts with redacted phones", r.json()[0]["phone"] == "***0100", r.text)
        r = c.delete(f"/api/contacts/{sam_id}", headers=other)
        step("other user cannot delete my contact -> 404", r.status_code == 404, r.text)
        r = c.delete(f"/api/contacts/{sam_id}", headers=auth)
        step("delete own contact -> 204", r.status_code == 204, r.text)
        step("deleted contact gone", [x["name"] for x in c.get("/api/contacts", headers=auth).json()] == ["Priya"])

        # ── config ──
        r = c.put("/api/config/codeword", headers=auth, json={"phrase": "is dinner ready"})
        step("set codeword 'is dinner ready' -> 200", r.status_code == 200, r.text)
        r = c.put("/api/config/cancelword", headers=auth, json={"phrase": "not right now"})
        detail = r.json().get("detail", "")
        step("colliding cancelword 'not right now' -> 400 with reason",
             r.status_code == 400 and isinstance(detail, str) and "ready" in detail and "right" in detail, r.text)
        print(f"      reason: {detail}")
        r = c.put("/api/config/codeword", headers=auth, json={"phrase": "help"})
        step("generic codeword 'help' -> 400", r.status_code == 400, r.text)
        r = c.put("/api/config/codeword", headers=auth, json={"phrase": "Blue Umbrella"})
        step("set codeword 'blue umbrella' -> 200", r.status_code == 200, r.text)
        r = c.put("/api/config/cancelword", headers=auth, json={"phrase": "all clear now"})
        step("set cancelword 'all clear now' -> 200", r.status_code == 200, r.text)
        r = c.put("/api/config/sensitivity", headers=auth, json={"level": "extreme"})
        step("sensitivity outside enum -> 422", r.status_code == 422, r.text)
        r = c.put("/api/config/sensitivity", headers=auth, json={"level": "high"})
        step("set sensitivity high -> 200", r.status_code == 200, r.text)
        r = c.get("/api/config", headers=auth)
        step("config is masked", r.json() == {
            "codeword_set": True, "cancelword_set": True,
            "codeword_masked": "b*** ********", "cancelword_masked": "a** ***** ***",
            "sensitivity_level": "high",
        }, r.text)

        # ── alerts ──
        created = []
        for hour in range(3):
            r = c.post("/api/alerts", headers=auth, json={
                "triggered_at": f"2026-09-26T2{hour}:00:00+05:30",
                "confidence_breakdown": {"stress": 0.82, "breathing": 0.6, "silence_seconds": 14, "codeword_used": False},
                "location_lat": 12.97, "location_lng": 77.59,
            })
            created.append(r.json().get("id"))
        step("create 3 alerts -> 201", r.status_code == 201 and all(created), r.text)
        r = c.get("/api/alerts", headers=auth, params={"limit": 2})
        page1 = r.json()
        step("list alerts page 1 (newest first, cursor set)",
             [a["id"] for a in page1["items"]] == created[::-1][:2] and page1["next_before"] is not None, r.text)
        r = c.get("/api/alerts", headers=auth, params={"limit": 2, "before": page1["next_before"]})
        step("list alerts page 2 via cursor", [a["id"] for a in r.json()["items"]] == [created[0]]
             and r.json()["next_before"] is None, r.text)
        r = c.get("/api/alerts", headers=auth, params={"since": "2026-09-26T21:00:00+05:30"})
        step("list alerts since", [a["id"] for a in r.json()["items"]] == created[::-1][:2], r.text)
        r = c.get(f"/api/alerts/{created[0]}", headers=auth)
        step("fetch alert detail", r.status_code == 200 and r.json()["dispatches"] == [], r.text)
        step("other user cannot fetch my alert -> 404", c.get(f"/api/alerts/{created[0]}", headers=other).status_code == 404)
        r = c.get("/api/alerts/latest/summary", headers=auth)
        step("latest summary", r.status_code == 200 and r.json()["alert_id"] == created[2], r.text)

        # ── status ──
        r = c.get("/api/status", headers=auth)
        step("status", r.status_code == 200 and r.json()["sensitivity_level"] == "high"
             and r.json()["protection_active"] is False, r.text)

    failed = results.count(False)
    print(f"\n{len(results) - failed}/{len(results)} steps passed - Phase B checkpoint {'PASSED' if not failed else 'FAILED'}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
