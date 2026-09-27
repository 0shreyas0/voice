# SilentSignal — Admin Web App (M25)

Next.js (App Router) + React + TypeScript operations console: active-alert dashboard, alert detail with
acknowledge / status / assign, routing rules, analytics (daily rollup), audit log and system health. Talks
only to the admin backend (CONTRACTS.md §6).

## Run

```bash
# backend first (repo root):  .venv/Scripts/python -m uvicorn admin_backend.main:app --port 8001
cd frontend/web-admin
npm install
npm run dev          # http://localhost:5174
npm run build        # type-check + production build into .next/
npm run start        # serve the production build on http://localhost:5174
```

Seeded accounts: `operator@silentsignal.dev` / `operator-password-123`,
`admin@silentsignal.dev` / `admin-password-123`, `super@silentsignal.dev` / `super-password-123`.
The backend must allow the origin `http://localhost:5174` (`CORS_ORIGINS` in the repo `.env`).

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_ADMIN_API_URL` | `http://localhost:8001` | Admin backend base URL |

Set it in `frontend/web-admin/.env.local` or inline: `NEXT_PUBLIC_ADMIN_API_URL=http://host:8001 npm run dev`.
It is inlined at build time, so rebuild after changing it.

## What each role sees

| Feature | Operator | Admin / Super admin |
|---|---|---|
| Active alerts (polled every 5 s, test alerts hidden by default) | ✓ | ✓ |
| Alert detail + audit trail, Acknowledge | ✓ | ✓ |
| Change status, assign operator (`GET /admin/operators`) | — | ✓ |
| Routing rules | read | read + create / edit / delete |
| Analytics (`/admin/analytics/daily`) | ✓ | ✓ + "Run rollup now" |
| Audit log | — | ✓ |
| System health (`/health`, polled every 10 s) | ✓ | ✓ |

The UI hides controls a role can't use, but the backend is the authority: any 403 is shown with the
signed-in role. Token lives in `localStorage` (`silentsignal.admin.session`); a 401 returns to sign-in.

## Structure

- `src/api.ts` — the single typed API client (types from CONTRACTS.md §6).
- `src/auth.tsx` — session context. It reads `localStorage` after mount and renders nothing until then, so
  server-rendered HTML never disagrees with the browser.
- `src/app/` — routes. `login/`; `(dashboard)/layout.tsx` is the signed-in header/nav and redirects to
  sign-in without a session. Under it: `page.tsx` (dashboard, `/`), `alerts/[id]/`, `routing-rules/`,
  `analytics/`, `audit/`, `health/`. Unknown URLs redirect to `/`.
- `src/components/` — `DailyChart` (alerts/day column chart; the table below it is its accessible twin),
  `HealthPanel`, `Badges`.
