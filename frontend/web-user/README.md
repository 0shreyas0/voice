# SilentSignal — User Web App (M24)

Next.js (App Router) + React + TypeScript, styled with Tailwind CSS v4 + HeroUI v2. Account, trusted contacts,
code word / cancel word, sensitivity, alert history with summaries, and the Safe Havens map plugin. Talks only
to the user backend's auth, contacts, config, alerts and status endpoints (CONTRACTS.md §2.1).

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
  `shell.tsx` (navigation, protection status header, redirect to sign-in): `/` (dashboard), `safe-places/`,
  `alerts/` (cursor pagination via `before` → "Load older"), `alerts/[id]/` (summary, location, confidence
  chart, dispatch log), `contacts/`, `settings/` (code word, cancel word, sensitivity). Unknown URLs go to `/`.
- `src/app/globals.css` — shared design tokens (`--ss-*`, light + `.dark`) exposed as semantic Tailwind colours
  (`bg-surface`, `text-ink-2`, `border-hairline`, `text-accent`, …). Tailwind's default palette is removed.
  `src/app/hero.mts` — the HeroUI theme (`danger`/`warning` are the sand scale; no red/orange anywhere).
  Dark mode follows the OS (next-themes). Fonts: DM Sans + DM Mono via `next/font`.
- `src/components/ui/` — business-logic-free primitives wrapping HeroUI (button, card, chip, input, select,
  modal, table, tabs, radio, text, notice, …). Pages use these, never raw `<input>`/`<button>`/`<select>`.
- `src/components/domain/` — app-state components: `ProtectionStatus` (GET /api/status, polled every 15 s),
  `StatusHeader`, `ProtectionSummary`, `ConfidenceChart`, `DispatchLog`, `AlertRow`, `AlertChips`,
  `ContactTierBadge`.
- `src/plugins/safe_havens/` — self-contained Safe Havens feature (Leaflet map, place picker, walking route).
  It imports only `@/components/ui/*`; see its `index.ts` for how to remove it. Data source switch: `config.ts`.
  The bundled provider generates **sample** places and routes and the UI labels them as such.
  Basemap: OpenStreetMap standard tiles through a grayscale filter (CARTO basemaps now require an API key).
- `src/hooks/useCurrentLocation.ts` — browser geolocation for the plugin (null when denied/unavailable).

Code word / cancel word validation is **not** re-implemented here: the backend's collision check decides,
and a 400 shows its `detail` reason verbatim in the field's error message.
