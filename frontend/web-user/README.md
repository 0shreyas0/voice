# SilentSignal — User Web App (M24)

Next.js (App Router) + React + TypeScript. Account, trusted contacts, code word / cancel word, sensitivity,
alert history with summaries. Talks only to the user backend's auth, contacts, config, alerts
and status endpoints (CONTRACTS.md §2.1).

## Run

```bash
# backend first (repo root):  .venv/Scripts/python -m uvicorn user_backend.main:app --port 8000
cd frontend/web-user
npm install
npm run dev          # http://localhost:5173
npm run build        # type-check + production build into .next/
npm run start        # serve the production build on http://localhost:5173
```

Demo account (seeded): `demo@silentsignal.dev` / `demo-password-123` — or create one on the sign-in page.
The backend must allow the origin `http://localhost:5173` (`CORS_ORIGINS` in the repo `.env`).

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | User backend base URL |

Set it in `frontend/web-user/.env.local` (e.g. `NEXT_PUBLIC_API_URL=http://192.168.1.20:8000`) or inline:
`NEXT_PUBLIC_API_URL=http://host:8000 npm run dev`. It is inlined at build time, so rebuild after changing it.

## Structure

- `src/api.ts` — the single typed API client (all request/response types from CONTRACTS.md §2).
  Token is kept in `localStorage` (`silentsignal.user.session`); any 401 clears it and returns to sign-in.
- `src/auth.tsx` — session context. It reads `localStorage` after mount and renders nothing until then, so
  server-rendered HTML never disagrees with the browser.
- `src/app/` — routes. `login/` (sign in / sign up); `(dashboard)/` holds the signed-in pages behind
  `shell.tsx` (navigation, redirect to sign-in): `alerts/` (cursor pagination via `before` → "Load older"),
  `alerts/[id]/` (summary, timeline, location, dispatches, confidence chart), `contacts/`, `settings/`
  (code word, cancel word, sensitivity). `/` and unknown URLs redirect to `/alerts`.
- `src/components/` — `StatusHeader` (GET /api/status, polled every 15 s), `ConfidenceChart`, `Badges`.

Code word / cancel word validation is **not** re-implemented here: the backend's collision check decides,
and a 400 shows its `detail` reason verbatim.
