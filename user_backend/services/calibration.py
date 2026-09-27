"""Per-user detection baseline from a short (6-10 s) clip of calm speech at session start.

Pure function, no I/O. The result is a `baseline` dict for audio_features.extract_features.
Every dB threshold is an offset from the clip's median level, so a device that reads 10 dB
quieter (or louder) gets thresholds shifted by the same 10 dB: features are gain invariant.
"""
import math
import statistics

from user_backend.services.audio_features import DEFAULT_BASELINE, _clean, pitch_spread_hz

# Offsets from the clip's median level L. Chosen so a calm talker whose median level is -26 dBFS
# gets exactly the fixed defaults (voiced -35, breath -50..-35, level ramp -30..-10). Median, not
# mean, so the pauses in the clip don't drag the level down.
VOICED_OFFSET_DB = -9.0
BREATH_LOW_OFFSET_DB = -24.0
LEVEL_CALM_OFFSET_DB = -4.0
LEVEL_LOUD_OFFSET_DB = 16.0

# A median below this means the clip had essentially no speech: keep the defaults, since
# calibrating on silence would make almost everything count as "voiced".
MIN_SPEECH_MEDIAN_DB = -55.0

MIN_JITTER_BASELINE_HZ = 10.0  # flattest calm voice measured: 9 Hz (see audio_features)


def compute_baseline(calibration_frames_db: list[float], calm_f0_samples: list[float] | None = None) -> dict:
    """Return a baseline dict with the same keys as DEFAULT_BASELINE.

    calibration_frames_db: dBFS per frame of calm speech. calm_f0_samples: pitch samples (Hz)
    from the same clip; non-finite or <= 0 (unvoiced) values are ignored.
    Deviation from the product spec (voiced_db = mean + 4 dB): that would classify most calm
    speech as silence, so voiced_db is median - 9 dB instead.
    """
    frames = [_clean(v) for v in (calibration_frames_db or [])]
    if not frames:
        return dict(DEFAULT_BASELINE)
    level = statistics.median(frames)
    if level < MIN_SPEECH_MEDIAN_DB:
        return dict(DEFAULT_BASELINE)
    valid = [f for f in (calm_f0_samples or []) if math.isfinite(f) and f > 0]
    return {
        "voiced_db": round(level + VOICED_OFFSET_DB, 1),
        "breath_db_low": round(level + BREATH_LOW_OFFSET_DB, 1),
        "breath_db_high": round(level + VOICED_OFFSET_DB, 1),
        "level_calm_db": round(level + LEVEL_CALM_OFFSET_DB, 1),
        "level_loud_db": round(level + LEVEL_LOUD_OFFSET_DB, 1),
        "baseline_f0_hz": round(statistics.fmean(valid), 1) if valid else DEFAULT_BASELINE["baseline_f0_hz"],
        "jitter_baseline_hz": (
            round(max(pitch_spread_hz(valid), MIN_JITTER_BASELINE_HZ), 1)
            if len(valid) >= 2 else DEFAULT_BASELINE["jitter_baseline_hz"]
        ),
    }
