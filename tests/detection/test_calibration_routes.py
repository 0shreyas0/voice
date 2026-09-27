"""Calibration baseline through the detection routes (real dev Postgres + Redis)."""
import pytest

from tests.detection.conftest import CANCELWORD, CODEWORD
from tests.detection.test_audio_features import FRAME_MS, calm_speech
from tests.detection.test_calibrated_features import f0_track, steady_calm
from user_backend.db.database import get_redis
from user_backend.routes.detection import BASELINE_TTL_SECONDS, baseline_key

QUIET_DEVICE_DB = -36.0  # calm speech median on a device ~10 dB quieter than the reference


@pytest.fixture
def start(client):
    """POST /session/start (optionally with a body); deletes every started user's baseline key after."""
    users = []

    def _start(user, **body):
        users.append(user)
        kwargs = {"json": body} if body else {}
        return client.post("/api/detection/session/start", headers=user["headers"], **kwargs)

    yield _start
    for user in users:
        get_redis().delete(baseline_key(user["id"]))


def evaluate(client, user, **body):
    return client.post("/api/detection/evaluate", headers=user["headers"], json=body)


def test_start_with_calibration_returns_baseline_and_keywords(client, protected_user, start):
    user = protected_user
    first_start = client.get("/api/status", headers=user["headers"]).json()["protection_started_at"]
    r = start(user, calibration_db=steady_calm(8, QUIET_DEVICE_DB), calibration_f0_hz=[0.0, 170.0, 190.0])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["protection_active"] is True and body["protection_started_at"] == first_start
    assert body["baseline"]["voiced_db"] == pytest.approx(-45.0, abs=0.5) and body["baseline"]["baseline_f0_hz"] == 180.0
    assert body["keywords"] == {"codeword": CODEWORD, "cancelword": CANCELWORD}
    assert 0 < get_redis().ttl(baseline_key(user["id"])) <= BASELINE_TTL_SECONDS

    again = start(user).json()  # no body: keeps the stored baseline
    assert again["baseline"] == body["baseline"]


def test_start_without_body_still_works(client, make_user, start):
    user = make_user()
    r = start(user)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["protection_active"] is True and body["protection_started_at"]
    assert body["baseline"] is None
    assert body["keywords"] == {"codeword": None, "cancelword": None}


def test_quiet_device_calm_speech_is_not_silence_with_a_baseline(client, protected_user, make_user, start):
    calm = steady_calm(20, QUIET_DEVICE_DB)
    calibrated = protected_user
    assert start(calibrated, calibration_db=steady_calm(8, QUIET_DEVICE_DB)).status_code == 200
    r = evaluate(client, calibrated, amplitude_db=calm, frame_ms=FRAME_MS)
    assert r.status_code == 200, r.text
    assert r.json()["trigger"] is False
    assert r.json()["confidence_breakdown"]["silence_seconds"] == pytest.approx(0.0)

    uncalibrated = make_user()
    assert start(uncalibrated).status_code == 200
    r = evaluate(client, uncalibrated, amplitude_db=calm, frame_ms=FRAME_MS)
    assert r.status_code == 200, r.text
    assert r.json()["confidence_breakdown"]["silence_seconds"] == pytest.approx(20.0)  # whole call "silent"


def test_stop_deletes_the_baseline(client, protected_user, start):
    user = protected_user
    assert start(user, calibration_db=steady_calm(8)).status_code == 200
    assert get_redis().exists(baseline_key(user["id"]))
    assert client.post("/api/detection/session/stop", headers=user["headers"]).status_code == 200
    assert not get_redis().exists(baseline_key(user["id"]))


@pytest.mark.parametrize("body", [
    {"calibration_db": [-26.0] * 2001},
    {"calibration_db": [-26.0] * 60, "calibration_f0_hz": [180.0] * 2001},
    {"calibration_db": [-26.0, None]},  # JSON.stringify turns NaN / Infinity into null
])
def test_start_rejects_bad_calibration(client, make_user, start, body):
    assert start(make_user(), **body).status_code == 422


@pytest.mark.parametrize("body", [
    {"amplitude_db": [-26.0] * 10, "frame_ms": FRAME_MS, "f0_hz": [180.0] * 9},  # length mismatch
    {"f0_hz": [180.0] * 10},  # f0 without an envelope
    {"amplitude_db": [-26.0] * 10, "frame_ms": FRAME_MS, "f0_hz": [-1.0] * 10},  # negative Hz
    {"amplitude_db": [-26.0] * 10, "frame_ms": FRAME_MS, "ambient_floor_db": 5.0},  # above 0 dBFS
])
def test_evaluate_rejects_bad_pitch_or_ambient(client, protected_user, body):
    assert evaluate(client, protected_user, **body).status_code == 422


def test_evaluate_with_f0_and_ambient_floor(client, protected_user):
    envelope = calm_speech(10)
    r = evaluate(client, protected_user, amplitude_db=envelope, frame_ms=FRAME_MS, f0_hz=f0_track(2.0),
                 ambient_floor_db=-62.0)
    assert r.status_code == 200, r.text
    assert r.json()["trigger"] is False
    assert 0.0 <= r.json()["confidence_breakdown"]["stress"] < 0.3
