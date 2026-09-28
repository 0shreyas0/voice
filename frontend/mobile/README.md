# SilentSignal — mobile app (Expo, TypeScript)

The phone side of SilentSignal. It runs a **protected session**: while protection is on, the app listens
through the microphone, sends a short summary of what it hears to the user backend every ~2 s, and shows a
quiet countdown if the backend decides to alert your trusted contacts. You can cancel ("I'm OK") or
confirm ("Send help now") from that countdown, or cancel by saying your cancel word.

Runs in **Expo Go** on iOS/Android and in the **browser** (`expo start --web`, port 8081). Expo SDK 57.

## Platform limitation: phone-call audio

Third-party apps **can't capture phone-call audio**. iOS doesn't allow it at all, and Android blocks it for
non-system apps. So SilentSignal doesn't hook into calls. Instead, you start a protected session in the app
and it listens through the **microphone**: put the call on **speakerphone**, or just keep the app open in the
situation you're worried about. Keep the app in the foreground with the screen on (the app stops the screen
from sleeping while it listens). Expo Go can't record in the background.

## Run it

Prerequisites: Node 20+ (tested with Node 24 / npm 11), and the user backend running (see the repo root;
`uvicorn user_backend.main:app --port 8000`). The agents service (`uvicorn agents.server:app --port 8002`) is
optional.

```bash
cd frontend/mobile
npm install
npx expo start --web      # browser at http://localhost:8081
npx expo start            # then scan the QR code with Expo Go (Android) or the Camera app (iOS)
```

### Environment variables

| Variable | Default | Used for |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | `http://localhost:8000` | user backend (auth, config, contacts, status, detection, resolve) |
| `EXPO_PUBLIC_AGENTS_URL` | `http://localhost:8002` | agents service (onboarding chat) |

Values are baked in when the bundle is built, so restart `expo start` after you change them.

**On a phone, `localhost` means the phone itself.** Use your computer's LAN IP, and have the backends listen
on all interfaces:

```bash
# on the computer
uvicorn user_backend.main:app --host 0.0.0.0 --port 8000
uvicorn agents.server:app --host 0.0.0.0 --port 8002
# start Expo with the LAN address baked in
EXPO_PUBLIC_API_URL=http://192.168.1.20:8000 EXPO_PUBLIC_AGENTS_URL=http://192.168.1.20:8002 npx expo start
```

(PowerShell: `$env:EXPO_PUBLIC_API_URL="http://192.168.1.20:8000"; npx expo start`.) The browser build calls
the backend cross-origin from `http://localhost:8081`, so that origin must be in the backend's
`CORS_ORIGINS` (it is by default in `.env.example`).

Demo login (seeded): `demo@silentsignal.dev` / `demo-password-123`, or create an account.

## What's in the app

| Screen | Endpoints |
|---|---|
| Intro | none (branding, then create an account or log in) |
| Log in / sign up | `POST /api/auth/login`, `POST /api/auth/signup` |
| Onboarding chat (G.11) | `POST /agents/onboarding/chat`; the "saved so far" line reads `GET /api/config`, `GET /api/contacts` |
| Setup form (G.11 fallback) | `GET/POST/DELETE /api/contacts`, `GET /api/config`, `PUT /api/config/codeword`, `/cancelword`, `/sensitivity` |
| Journey hub (G.12–G.14) | `POST /api/detection/session/start` / `stop` (Start walk / End walk), `POST /api/detection/evaluate`, `GET /api/status` (polled every 3 s), `POST /api/alerts/{id}/resolve`, `GET /api/contacts` (circle pills) |

- **Onboarding fallback.** If the agents service can't be reached (network error, 502/503/504, e.g. no
  Gemini key), the app switches to the plain form. Errors from the backend, including the code/cancel word
  collision check, are shown **verbatim**. The app never runs its own collision check.
- **Trigger / cancel / confirm.** When `evaluate` returns `trigger: true` (or `/api/status` shows
  `pending_alert`), a calm "Check-in" card counts down to `dispatch_at`:
  - "I'm OK" sends `POST /api/alerts/{id}/resolve {"resolution":"cancelled","resolution_method":"app_cancel"}`.
  - "Send now" sends `{"resolution":"confirmed"}`.
  - Saying the cancel word also cancels (the backend checks the transcript).

  The **backend** notifies your contacts when the countdown ends. The app never sends SMS itself.
- **Press & hold to notify circle.** Holding the slate control for ~1.5 s is a real manual trigger
  (`src/api/notifyCircle.ts`): start the session if it is off, `POST /api/detection/evaluate
  {"manual_trigger": true, location?}`, then confirm the returned (or already pending) alert so the backend
  dispatches now. A `409` on confirm means it was already sent. If confirm fails otherwise, the check-in
  countdown is shown and the backend still sends at `dispatch_at`. Afterwards the hub shows a quiet
  "Circle notified" card.
- **Location.** Sent with each evaluate call if you allow it (`expo-location`). It's optional.
- Your login token is kept in memory only, so you sign in again after restarting the app.

## UI

Styling is **Uniwind** (Tailwind v4 for React Native, the free JS engine) with **HeroUI Native** components.
Design tokens (light + dark, shared with the web apps) live in `src/global.css`; the app follows the system
colour scheme. `src/components/ui/` holds logic-free primitives, `src/components/domain/` the hub's
app-state components. Fonts are DM Sans / DM Mono; the splash stays up until they load.

**Safe Havens** (`src/plugins/safe_havens/`) is a self-contained, removable plugin: a Leaflet map
(`react-native-webview`, an `<iframe>` on web) with OpenStreetMap tiles and a destination list from a
zero-key sample provider (always labelled "Sample places"). See its `index.ts` for how to remove it.
On web the destination list opens inline (`Select.web.tsx`) because HeroUI's popover can't position
itself under react-native-web.

## Detection loop (G.13)

`src/detection/loop.ts` is plain TypeScript with no React or Expo imports. You pass it an **audio source**
and an **evaluate function**. Every ~2 s it:

1. Reads the frames captured since the last tick. Each frame is one mic level in dBFS, 100 ms long.
2. On the device, it runs a simple voice-activity check: frames at or above −35 dBFS count as speech, the
   same boundary the server uses. This keeps a running **silence run** across ticks.
3. It sends `POST /api/detection/evaluate` with
   `{amplitude_db: <last 30 s of levels>, frame_ms: 100, silence_seconds, transcript?, location_lat?, location_lng?}`.
   The server works out stress and breathing from the levels, matches the code/cancel words in the
   transcript, and runs the deterministic fusion engine. The app never decides on its own to trigger an
   alert (locked hybrid decision, MASTER_PROMPT §13 #4).
4. It emits `trigger` (new alert with `dispatch_at`), `cancelled` (cancel word matched), `error`
   (network problems; it keeps listening), and `stopped` (you stopped it, the fixture ran out, the audio
   source failed, or the backend replied `409` because protection isn't active).
   After a cancel, it clears its buffered audio so the same sounds can't set the alert off again straight away.

Audio sources:

| Source | Levels | Transcript |
|---|---|---|
| **Mock fixtures** (`src/detection/fixtures/*.json`, all platforms) | recorded envelope | timed lines from the fixture |
| **iOS / Android** (`src/audio/useMicSource.ts`) | `expo-audio` recording with metering, polled every 100 ms | **none**: Expo Go has no speech-to-text, so code/cancel words aren't heard on native. Use the web build or mock mode for those. |
| **Web** (`src/audio/useMicSource.web.ts`) | Web Audio `AnalyserNode` (RMS → dBFS) | Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`, Chrome/Edge) when available |

Browsers only allow the microphone on `https://` or `http://localhost`.

### Mock mode

On the hub, open **Developer** (near the bottom) and pick a mock fixture instead of **Microphone**, then press
**Start walk**. The fixture replays in real time (one 2 s chunk per tick) against the real backend:

| Fixture | What it contains | Expected |
|---|---|---|
| `calm_call` | 30 s relaxed speech (~−28 dBFS), short pauses, everyday transcript | no trigger |
| `agitated_then_silence` | 10 s loud, erratic speech, then 24 s with no speech and irregular breathing | trigger (stress + breathing + silence) about 16 s in, on medium |
| `codeword_spoken` | calm speech, the code word at 5 s | trigger (code word) |
| `cancel_during_countdown` | code word at 2.5 s, cancel word at 5 s | trigger, then cancelled by the cancel word |

Fixture transcripts contain `{codeword}` / `{cancelword}` placeholders. The app only ever sees your words
masked, so type the words you actually set into the two fields shown for mock mode. The defaults are
`blue pineapple` / `sunny garden`, a pair that passes the backend collision check.

## Tests and checks

```bash
npm test                 # node:test via tsx: detection loop vs. all fixtures (mocked API), API client,
                         # hold-to-notify flow, Safe Havens geometry
npm run typecheck        # tsc --noEmit
npx expo export --platform web
npx expo export --platform android
```

Live smoke test against a real backend (it creates throwaway users):

```bash
# repo root
CANCEL_WINDOW_SECONDS=5 LIAISON_ENABLED=false REVIEW_ENABLED=false .venv/Scripts/python -m uvicorn user_backend.main:app --port 8050
# frontend/mobile
SMOKE_API_URL=http://127.0.0.1:8050 npm run smoke
```

## Beacon Link Android build

Beacon Link (offline Bluetooth SOS relay) uses the local Kotlin module in `modules/beacon-link`, so it does not run in Expo Go or on the web. Build an APK with EAS:

1. Create a free Expo account, then in this folder run `npx eas-cli login` and `npx eas-cli init` (once, links the project).
2. Set your laptop's LAN IP in `eas.json` (`EXPO_PUBLIC_API_URL`). Find it with `ipconfig` (the Wi-Fi IPv4 address). The phone and laptop must be on the same Wi-Fi.
3. `npx eas-cli build -p android --profile preview` and install the APK from the build link on the phone.
4. Run the backend so the phone can reach it: `uvicorn user_backend.main:app --host 0.0.0.0 --port 8000` from the repo root, and allow Python through the Windows firewall for private networks.
5. Open the app once with internet and sign in. This registers the phone's Beacon Link key and caches the server key, which an offline SOS needs.

The one-phone test with a laptop as the online relay is in `docs/beacon-link-device-test.md`.
