"""Per-user calibration, ambient floor and pitch in extract_features (pure, no DB)."""
import math
import statistics

import pytest

from tests.detection.test_audio_features import FRAME_MS, QUIET, agitated_speech, breathing, calm_speech
from user_backend.services.audio_features import DEFAULT_BASELINE, extract_f0_pyin, extract_features, pitch_spread_hz
from user_backend.services.calibration import MIN_JITTER_BASELINE_HZ, compute_baseline

IRREGULAR_GAPS = [8, 30, 12, 45, 6, 25, 10]
THRESHOLD_KEYS = ("voiced_db", "breath_db_low", "breath_db_high", "level_calm_db", "level_loud_db")


def shift(frames: list[float], db: float) -> list[float]:
    return [v + db for v in frames]


def steady_calm(seconds: float, level: float = -26.0) -> list[float]:
    """Calm talker with little loudness swing (+-1 dB) and a short pause every 3 s."""
    return [level - 32 if i % 30 >= 25 else level + math.sin(i * 0.5) for i in range(int(seconds * 10))]


def soft_breathing(onset_gaps: list[int], floor: float, lift: float = 6.0) -> list[float]:
    """Quiet room at `floor` with faint breaths `lift` dB above it (below the fixed breath band)."""
    frames = [floor] * 10
    for gap in onset_gaps:
        frames += [floor + lift] * 5 + [floor] * (gap - 5)
    return frames + [floor + lift] * 5 + [floor] * 10


CLIPS = {
    "calm": calm_speech(20),
    "agitated": agitated_speech(20),
    "agitated_then_long_silence": agitated_speech(10) + [QUIET + math.sin(i) for i in range(150)],
    "irregular_breathing": breathing(IRREGULAR_GAPS),
    "regular_breathing": breathing([40] * 7),
}


# ── defaults are unchanged ───────────────────────────────────────────────────

@pytest.mark.parametrize("name", CLIPS)
def test_default_baseline_is_identical_to_fixed_constants(name):
    clip = CLIPS[name]
    plain = extract_features(clip, FRAME_MS)
    assert extract_features(clip, FRAME_MS, baseline=DEFAULT_BASELINE) == plain
    assert extract_features(clip, FRAME_MS, baseline=compute_baseline([])) == plain
    assert extract_features(clip, FRAME_MS, baseline=None, ambient_floor_db=None, f0_hz=None) == plain


# ── compute_baseline ─────────────────────────────────────────────────────────

def test_calm_clip_at_minus_26_reproduces_the_defaults():
    clip = [-26.0] * 40 + [-23.0, -29.0] * 15 + [-58.0] * 10 + [-20.0] * 10  # pauses + emphasis
    assert statistics.median(clip) == -26.0
    baseline = compute_baseline(clip)
    assert {k: baseline[k] for k in THRESHOLD_KEYS} == {k: DEFAULT_BASELINE[k] for k in THRESHOLD_KEYS}


def test_median_ignores_pauses_in_the_clip():
    talk = [-26.0] * 60
    assert compute_baseline(talk + [-70.0] * 20) == compute_baseline(talk)


@pytest.mark.parametrize("clip", [[], [QUIET] * 80, [-160.0] * 80, [None, "x", float("nan")] * 10])
def test_silent_or_empty_clip_keeps_the_defaults(clip):
    assert compute_baseline(clip) == DEFAULT_BASELINE


def test_quiet_device_shifts_every_threshold():
    baseline = compute_baseline([-36.0] * 60)
    assert {k: baseline[k] for k in THRESHOLD_KEYS} == {k: DEFAULT_BASELINE[k] - 10 for k in THRESHOLD_KEYS}


def test_f0_stats():
    baseline = compute_baseline([-26.0] * 60, [0.0, 170.0, 180.0, 190.0, float("nan"), 0.0, -5.0])
    assert baseline["baseline_f0_hz"] == 180.0
    assert baseline["jitter_baseline_hz"] == round(pitch_spread_hz([170.0, 180.0, 190.0]), 1)


def test_f0_stats_floor_and_fallbacks():
    assert compute_baseline([-26.0] * 60, [179.0, 181.0])["jitter_baseline_hz"] == MIN_JITTER_BASELINE_HZ
    default = DEFAULT_BASELINE["jitter_baseline_hz"]
    one = compute_baseline([-26.0] * 60, [0.0, 210.0])
    assert one["baseline_f0_hz"] == 210.0 and one["jitter_baseline_hz"] == default
    none = compute_baseline([-26.0] * 60)
    assert none["baseline_f0_hz"] == 180.0 and none["jitter_baseline_hz"] == default


# ── gain invariance (acceptance criterion) ───────────────────────────────────

# The reference device sits 10 dB below the generators so +10 dB never clips agitated speech
# (peaks -3 dBFS) at 0 dBFS; a clipped envelope genuinely loses information.
HEADROOM_DB = -10.0
GAINS = (-10.0, 0.0, 10.0)


def calibrated(clip: list[float], gain: float, ambient: float | None = None) -> dict:
    g = HEADROOM_DB + gain
    baseline = compute_baseline(shift(calm_speech(8), g))
    return extract_features(shift(clip, g), FRAME_MS, baseline=baseline,
                            ambient_floor_db=None if ambient is None else ambient + g)


@pytest.mark.parametrize("gain", GAINS)
@pytest.mark.parametrize("name", CLIPS)
def test_gain_invariance(name, gain):
    assert calibrated(CLIPS[name], gain) == pytest.approx(calibrated(CLIPS[name], 0.0), abs=1e-3)


@pytest.mark.parametrize("gain", GAINS)
def test_gain_invariance_with_ambient_floor(gain):
    clip = calm_speech(5) + soft_breathing(IRREGULAR_GAPS, floor=-70.0)
    reference = calibrated(clip, 0.0, ambient=-70.0)
    assert reference["breathing"] >= 0.6  # the faint breaths are really measured
    assert calibrated(clip, gain, ambient=-70.0) == pytest.approx(reference, abs=1e-3)


def test_gain_invariance_keeps_the_verdicts():
    for gain in GAINS:
        assert calibrated(CLIPS["calm"], gain)["stress"] < 0.3
        assert calibrated(CLIPS["agitated"], gain)["stress"] >= 0.6
        assert calibrated(CLIPS["agitated_then_long_silence"], gain)["silence_seconds"] == pytest.approx(15.0)
        assert calibrated(CLIPS["irregular_breathing"], gain)["breathing"] >= 0.6


def test_uncalibrated_quiet_device_misreads_calm_speech_as_silence():
    """The problem calibration fixes: 10 dB less gain and calm speech falls under the fixed voiced_db."""
    clip = steady_calm(20)
    assert extract_features(clip, FRAME_MS)["silence_seconds"] == 0.0
    quiet = shift(clip, -10.0)
    assert extract_features(quiet, FRAME_MS)["silence_seconds"] == pytest.approx(20.0)  # whole call
    fixed = extract_features(quiet, FRAME_MS, baseline=compute_baseline(shift(steady_calm(8), -10.0)))
    assert fixed["silence_seconds"] == 0.0


# ── ambient noise floor ──────────────────────────────────────────────────────

def test_faint_breaths_above_a_quiet_floor_are_detected():
    clip = soft_breathing(IRREGULAR_GAPS, floor=-70.0)  # breaths at -64 dBFS: below the fixed band
    assert extract_features(clip, FRAME_MS)["breathing"] == 0.0
    assert extract_features(clip, FRAME_MS, ambient_floor_db=-70.0)["breathing"] >= 0.6


def test_raised_floor_stops_wind_counting_as_breathing():
    """Wind hovering at -48 dBFS (in the fixed breath band) with brief irregular lulls."""
    wind = []
    for gap in IRREGULAR_GAPS * 2:
        wind += [-52.0] + [-48.0 + 0.5 * math.sin(len(wind) + i) for i in range(gap - 1)]
    assert extract_features(wind, FRAME_MS)["breathing"] >= 0.6  # false positive without the floor
    floor = statistics.quantiles(wind, n=10)[0]  # the client's rolling 10th percentile
    assert extract_features(wind, FRAME_MS, ambient_floor_db=floor)["breathing"] == 0.0


def test_ambient_breath_band_is_capped_at_voiced_db():
    """A loud room (floor -40) must not turn irregular speech bursts at -30 dBFS into 'breaths'."""
    clip = soft_breathing(IRREGULAR_GAPS, floor=-40.0, lift=10.0)
    assert extract_features(clip, FRAME_MS, ambient_floor_db=-40.0)["breathing"] == 0.0
    uncapped = {**DEFAULT_BASELINE, "voiced_db": -20.0}  # same bursts, band not capped by speech
    assert extract_features(clip, FRAME_MS, baseline=uncapped, ambient_floor_db=-40.0)["breathing"] >= 0.6


# ── pitch ────────────────────────────────────────────────────────────────────

ENVELOPE = calm_speech(10)


def f0_track(spread: float, freq: float = 1.7) -> list[float]:
    """180 Hz +- spread on voiced frames, 0 (unvoiced) elsewhere."""
    return [180.0 + spread * math.sin(i * freq) if db >= -35.0 else 0.0 for i, db in enumerate(ENVELOPE)]


def test_jittery_pitch_is_more_stressed_than_steady_pitch():
    steady = extract_features(ENVELOPE, FRAME_MS, f0_hz=f0_track(2.0))["stress"]
    jittery = extract_features(ENVELOPE, FRAME_MS, f0_hz=f0_track(60.0))["stress"]
    assert jittery > steady + 0.2


def test_no_f0_uses_the_old_formula_exactly():
    plain = extract_features(ENVELOPE, FRAME_MS)
    assert extract_features(ENVELOPE, FRAME_MS, f0_hz=None) == plain
    assert extract_features(ENVELOPE, FRAME_MS, f0_hz=[0.0] * len(ENVELOPE)) == plain  # all unvoiced
    short = [180.0 if i < 5 else 0.0 for i in range(len(ENVELOPE))]  # < MIN_VOICED_SECONDS of pitch
    assert extract_features(ENVELOPE, FRAME_MS, f0_hz=short) == plain


def test_unvoiced_and_out_of_range_f0_frames_are_ignored():
    steady = f0_track(2.0)
    holes = [0.0 if i % 3 == 0 else (2000.0 if i % 7 == 0 else f) for i, f in enumerate(steady)]
    noise_in_pauses = [f if f else 400.0 + 300 * math.sin(i) for i, f in enumerate(steady)]  # non-voiced frames
    expected = extract_features(ENVELOPE, FRAME_MS, f0_hz=steady)
    assert extract_features(ENVELOPE, FRAME_MS, f0_hz=holes) == expected
    assert extract_features(ENVELOPE, FRAME_MS, f0_hz=noise_in_pauses) == expected


def test_calm_intonation_is_not_jitter_by_default():
    """~20 Hz of pitch movement is ordinary calm speech (real voices: median 19 Hz)."""
    assert extract_features(ENVELOPE, FRAME_MS, f0_hz=f0_track(20.0)) ==         extract_features(ENVELOPE, FRAME_MS, f0_hz=f0_track(2.0))


def test_a_few_octave_errors_do_not_inflate_jitter():
    steady = f0_track(2.0)
    octave_slips = [f * 2 if f and i % 20 == 0 else f for i, f in enumerate(steady)]  # ~5% doubled
    assert extract_features(ENVELOPE, FRAME_MS, f0_hz=octave_slips) ==         extract_features(ENVELOPE, FRAME_MS, f0_hz=steady)


def test_jitter_is_relative_to_the_baseline():
    jittery = f0_track(40.0)
    default = extract_features(ENVELOPE, FRAME_MS, f0_hz=jittery)["stress"]
    expressive = {**DEFAULT_BASELINE, "jitter_baseline_hz": 40.0}  # naturally lively talker
    assert extract_features(ENVELOPE, FRAME_MS, baseline=expressive, f0_hz=jittery)["stress"] < default


@pytest.mark.parametrize("f0", [[], [180.0] * (len(ENVELOPE) - 1), [180.0] * (len(ENVELOPE) + 1)])
def test_f0_length_mismatch_raises(f0):
    with pytest.raises(ValueError):
        extract_features(ENVELOPE, FRAME_MS, f0_hz=f0)


# ── pYIN octave stability (acceptance criterion) ─────────────────────────────

@pytest.mark.parametrize("true_f0", [110.0, 220.0])
def test_pyin_has_no_octave_errors(true_f0):
    np = pytest.importorskip("numpy")
    pytest.importorskip("librosa")
    sr = 16000
    t = np.arange(int(1.5 * sr)) / sr
    # Vowel-like: 2nd harmonic louder than the fundamental (the classic octave-error trap), small noise.
    amps = [0.5, 1.0, 0.6, 0.4, 0.25]
    y = sum(a * np.sin(2 * np.pi * true_f0 * (k + 1) * t) for k, a in enumerate(amps))
    y = 0.5 * y / np.max(np.abs(y)) + np.random.default_rng(0).normal(0.0, 0.005, t.shape)

    f0 = extract_f0_pyin(y, sr=sr, frame_ms=FRAME_MS)
    assert len(f0) == len(y) * 1000 // (sr * FRAME_MS)  # one value per 100 ms envelope frame
    voiced = [f for f in f0 if f > 0]
    assert len(voiced) >= 0.8 * len(f0)
    assert all(abs(f - true_f0) <= 0.03 * true_f0 for f in voiced), f0
