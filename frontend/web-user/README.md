# SilentSignal — User Web App (M24)

Vite + React + TypeScript. Account, trusted contacts, code word / cancel word, sensitivity,
alert history with summaries. Talks only to the user backend's auth, contacts, config, alerts
and status endpoints (CONTRACTS.md §2.1).

## Run

```bash
# backend first (repo root):  .venv/Scripts/python -m uvicorn user_backend.main:app --port 8000
cd frontend/web-user
npm install
npm run dev          # http://localhost:5173
npm run build        # tsc type-check + production build into dist/
npm run preview      # serve dist/ on http://localhost:5173
```

Demo account (seeded): `demo@silentsignal.dev` / `demo-password-123` — or create one on the sign-in page.
The backend must allow the origin `http://localhost:5173` (`CORS_ORIGINS` in the repo `.env`).

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_URL` | `http://localhost:8000` | User backend base URL |

Set it in `frontend/web-user/.env.local` (e.g. `VITE_API_URL=http://192.168.1.20:8000`) or inline:
`VITE_API_URL=http://host:8000 npm run dev`.

## Structure

- `src/api.ts` — the single typed API client (all request/response types from CONTRACTS.md §2).
  Token is kept in `localStorage` (`silentsignal.user.session`); any 401 clears it and returns to sign-in.
- `src/auth.tsx` — session context. `src/App.tsx` — routes + layout.
- `src/pages/` — `Login` (sign in / sign up), `Contacts`, `Settings` (code word, cancel word, sensitivity),
  `History` (cursor pagination via `before` → "Load older"), `AlertDetail` (summary, timeline, location,
  dispatches, confidence chart).
- `src/components/` — `StatusHeader` (GET /api/status, polled every 15 s), `ConfidenceChart`, `Badges`.

Code word / cancel word validation is **not** re-implemented here: the backend's collision check decides,
and a 400 shows its `detail` reason verbatim.
