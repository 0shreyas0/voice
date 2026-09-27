# SilentSignal — Admin Web App (M25)

Next.js (App Router) + React + TypeScript operations console, styled with Tailwind CSS v4 + HeroUI v2
(`@heroui/react`, loaded as the `heroui()` Tailwind plugin): triage board, incident detail with
acknowledge / status / assign, routing rules, analytics (daily rollup), audit log and system health. Talks
only to the admin backend (CONTRACTS.md §6). Dark mode follows the OS setting.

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

- `src/api.ts` — the single typed API client (types from CONTRACTS.md §6). `ApiError.fields` carries FastAPI
  422 field errors so forms can mark the field (`isInvalid` / `errorMessage`).
- `src/auth.tsx` — session context. It reads `localStorage` after mount and renders nothing until then, so
  server-rendered HTML never disagrees with the browser.
- `src/app/` — routes. `layout.tsx` loads DM Sans / DM Mono (`next/font`) and a tiny pre-paint script that
  mirrors the OS colour scheme onto `<html class="dark">`; `providers.tsx` mounts `HeroUIProvider` + auth.
  `login/`; `(dashboard)/layout.tsx` is the signed-in shell and redirects to sign-in without a session. Under
  it: `page.tsx` (triage board, `/`), `alerts/[id]/`, `routing-rules/`, `analytics/`, `audit/`, `health/`.
  Unknown URLs redirect to `/`.
- `src/app/globals.css` — Tailwind v4 entry: shared design tokens (`@theme`), type scale, motion. Tailwind's
  default colour palette and font sizes are removed, so only the semantic tokens exist.
- `src/hero.mts` — HeroUI theme: every semantic ramp is spelled out (danger / warning = the sand scale).
- `src/components/ui/` — business-free primitives over HeroUI: `Button`, `Panel`/`Tile`, `Chip`, `Field`
  (`Input`, `Textarea`, `Select`, `Toggle`), `Table` (`DataTable`, sticky header + stripes), `ConfirmDialog`
  (blur modal for irreversible actions), `Notice`, `Link`, `Text`, `Facts`, `Meter`, `Segmented`, `LiveDot`.
- `src/components/domain/` — app components: `AppShell` + `Health` (command bar, one shared 10 s poller,
  dependency grid), `Badges` (severity / status / role), `KpiTile`, `AlertTriageTable`, `SensorBreakdown`,
  `IncidentActions`, `AuditTimeline`, `AuditTable`, `DailyChart` (column chart; the Daily breakdown table is its
  accessible twin), `RuleEditor`, `RulesTable`.
