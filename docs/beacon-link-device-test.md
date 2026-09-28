# Beacon Link: one phone plus a laptop

Proves the real Bluetooth path with one Android phone. The laptop plays the online relay that uploads the SOS.

## Setup

1. Laptop: Docker up, backend running on `0.0.0.0:8000` (see `frontend/mobile/README.md`), and the relay extras installed: `.venv/Scripts/python -m pip install -r scripts/requirements-beacon-relay.txt`. Laptop Bluetooth on.
2. Phone: install the preview APK, sign in as `demo@silentsignal.dev` while online, and open the app once.
3. So an SMS can actually arrive, verify one contact in Circle (dry-run OTP is `123456`). With `SMS_DRY_RUN=true` the text is only logged, which is fine for this test.

## Test

1. Laptop: `.venv/Scripts/python scripts/beacon_laptop_relay.py --email demo@silentsignal.dev --password demo-password-123`
2. Phone: airplane mode ON, then Bluetooth ON again.
3. Phone: start a walk, then press and hold "notify circle". Allow the Bluetooth permissions when asked.
4. Expected on the phone: the "Beacon Link active" card and the persistent "SilentSignal Beacon Link active" notification.
5. Expected on the laptop within about 10 seconds: `found SOS hash ...` then `uploaded ...: HTTP 200 {'accepted': True, ...}`.
6. Expected in the web app (`/alerts`): a new alert whose detail shows "How this alert reached us" with Sender, Uploader and SilentSignal.
7. Phone: tap "I'm safe, stop". Airplane mode OFF. The card goes away.

## Relay mode check

1. Phone online: Setup, "Turn on relay mode". The persistent notification appears.
2. The laptop script ignores the phone's presence adverts (hash `00000000`) and prints nothing new.

## Results

| Date | Step | Result | Notes |
|---|---|---|---|
