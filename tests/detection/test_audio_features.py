"""Synthetic amplitude envelopes (dBFS per 100 ms frame) for extract_features."""
import math

import pytest

from user_backend.services.audio_features import extract_features
from user_backend.services.fusion_engine import fuse

FRAME_MS = 100
QUIET = -62.0  # room noise


def calm_speech(seconds: float) -> list[float]:
    """Moderate, steady loudness with a short pause every 3 s."""
    frames = []
    for i in range(int(seconds * 10)):
        frames.append(-58.0 if i % 30 >= 25 else -26.0 + 3 * math.sin(i * 0.5))
    return frames


def agitated_speech(seconds: float) -> list[float]:
    """Loud, highly variable speech with frequent sudden loudness bursts."""
    frames = []
    for i in range(int(seconds * 10)):
        frames.append(-3.0 if i % 4 == 0 else -18.0 + 6 * math.sin(i * 1.3))
    return frames


def breathing(onset_gaps: list[int], breath_frames: int = 5) -> list[float]:
    """Non-voiced segment: quiet background with breath bursts (-42 dBFS) at the given onset gaps."""
    frames = [QUIET] * 10
    for gap in onset_gaps:
        burst = [-42.0] * breath_frames
        frames += burst + [QUIET] * (gap - breath_frames)
    return frames + [-42.0] * breath_frames + [QUIET] * 10


def test_calm_speech():
    f = extract_features(calm_speech(20), FRAME_MS)
    assert f["stress"] < 0.3
    assert f["breathing"] == 0.0
    assert f["silence_seconds"] == 0.0


def test_agitated_speech():
    f = extract_features(agitated_speech(20), FRAME_MS)
    assert f["stress"] >= 0.6  # fires the fusion engine's stress indicator
    assert f["silence_seconds"] == 0.0


def test_agitated_is_more_stressed_than_calm():
    assert extract_features(agitated_speech(10), FRAME_MS)["stress"] > \
        extract_features(calm_speech(10), FRAME_MS)["stress"] + 0.4


def test_long_silence_after_speech():
    f = extract_features(calm_speech(5) + [QUIET + math.sin(i) for i in range(250)], FRAME_MS)
    assert f["silence_seconds"] == pytest.approx(25.0)
    assert f["breathing"] == 0.0
    assert f["stress"] < 0.3


def test_silence_is_trailing_only():
    """A pause earlier in the window followed by speech is not ongoing silence."""
    f = extract_features([QUIET] * 150 + calm_speech(5) + [QUIET] * 20, FRAME_MS)
    assert f["silence_seconds"] == pytest.approx(2.0)


def test_irregular_breathing():
    f = extract_features(breathing([8, 30, 12, 45, 6, 25, 10]), FRAME_MS)
    assert f["breathing"] >= 0.6
    assert f["stress"] == 0.0  # no speech at all
    assert f["silence_seconds"] > 15


def test_regular_breathing_is_not_irregular():
    f = extract_features(breathing([40] * 7), FRAME_MS)
    assert f["breathing"] == 0.0


def test_too_few_breaths_gives_no_breathing_signal():
    assert extract_features(breathing([8, 30]), FRAME_MS)["breathing"] == 0.0


def test_speech_breaks_breathing_rhythm():
    """Intervals are not measured across speech, so regular breaths split by speech stay regular."""
    envelope = breathing([40] * 4) + calm_speech(3) + breathing([40] * 4)
    assert extract_features(envelope, FRAME_MS)["breathing"] == 0.0


def test_single_frame_noise_blips_are_not_breaths():
    envelope = [QUIET] * 300
    for i in (10, 25, 31, 70, 90, 160, 170, 240):
        envelope[i] = -45.0
    assert extract_features(envelope, FRAME_MS)["breathing"] == 0.0


def test_frame_ms_scales_silence():
    assert extract_features([QUIET] * 10, 250)["silence_seconds"] == pytest.approx(2.5)


def test_empty_envelope():
    assert extract_features([], FRAME_MS) == {"stress": 0.0, "breathing": 0.0, "silence_seconds": 0.0}


def test_garbage_values_are_treated_as_floor():
    f = extract_features([50.0, float("-inf"), float("nan"), None, "x"], FRAME_MS)
    assert 0.0 <= f["stress"] <= 1.0 and 0.0 <= f["breathing"] <= 1.0
    assert f["silence_seconds"] == pytest.approx(0.4)  # +50 clamps to 0 dBFS (voiced); rest are floor


@pytest.mark.parametrize("frame_ms", [0, -100, None, True])
def test_bad_frame_ms_raises(frame_ms):
    with pytest.raises(ValueError):
        extract_features([QUIET] * 10, frame_ms)


@pytest.mark.parametrize("envelope", [
    calm_speech(10), agitated_speech(10), breathing([8, 30, 12, 45]), [0.0] * 100, [-160.0] * 100,
])
def test_outputs_in_range(envelope):
    f = extract_features(envelope, FRAME_MS)
    assert 0.0 <= f["stress"] <= 1.0
    assert 0.0 <= f["breathing"] <= 1.0
    assert f["silence_seconds"] >= 0.0


def test_end_to_end_with_fusion():
    """Agitated speech then silence with irregular breathing -> triggers at medium; calm call does not."""
    distress = extract_features(agitated_speech(10) + breathing([8, 30, 12, 45, 6, 25, 10]), FRAME_MS)
    assert fuse(distress, "medium")["trigger"] is True
    calm = extract_features(calm_speech(30), FRAME_MS)
    assert fuse(calm, "high")["trigger"] is False
