"""Server-side feature extraction from the phone's amplitude envelope (locked hybrid decision).

The phone sends its metering envelope: one dBFS value per frame (expo-av range -160..0),
sampled every `frame_ms` milliseconds, covering the recent analysis window (e.g. last 30 s).
Raw audio never reaches the server. Pure function, no I/O. All heuristics are simple and
deliberately conservative.

Thresholds come from a per-user `baseline` (calibration.compute_baseline, from a short clip of
calm speech at session start) merged over DEFAULT_BASELINE, which holds the fixed constants
below. Every threshold in a computed baseline is relative to the talker's calm level, so a
quieter or louder device gives the same features. With no baseline, no ambient floor and no
f0, the output is exactly that of the fixed constants.

Frame classes:
    voiced     db >= voiced_db                         (speech)
    breath     breath_db_low <= db < breath_db_high    (audible low-level energy, e.g. breathing)
    quiet      db < breath_db_low                      (room noise / true silence)

Ambient adaptation: if the client sends `ambient_floor_db` (its rolling 10th-percentile noise
floor), the breath band becomes floor + AMBIENT_BREATH_LOW_DB .. min(floor + AMBIENT_BREATH_HIGH_DB,
voiced_db), so breaths just above a quiet room count and a raised floor (wind, traffic) does not.

silence_seconds
    Length of the TRAILING run of non-voiced frames, i.e. how long the user has currently
    gone without speaking. Trailing (not total) so that a pause earlier in the window that
    was followed by normal speech does not count as ongoing silence.

stress (0..1)
    From voiced frames only (needs >= MIN_VOICED_SECONDS of speech, else 0):
    0.4 * loudness level + 0.3 * loudness variability (std dev) + 0.3 * rate of sudden
    loudness spikes (frame-to-frame jump >= SPIKE_JUMP_DB). Each part is linearly mapped to 0..1.
    Pitch: if the client sends per-frame `f0_hz` (0 = unvoiced) and voiced frames with a valid
    f0 cover >= MIN_VOICED_SECONDS, pitch jitter (pitch_spread_hz of those f0 values, ramped from
    the baseline's jitter_baseline_hz over JITTER_SPAN_HZ) is added:
    0.3 * level + 0.2 * variability + 0.2 * spikes + 0.3 * jitter.

breathing (0..1, irregularity)
    Breath events = runs of breath-class frames lasting >= MIN_BREATH_SECONDS inside
    non-voiced segments. Intervals between consecutive breath onsets are measured only
    within the same non-voiced segment (speech resets the rhythm). The coefficient of
    variation of those intervals (needs >= MIN_BREATH_INTERVALS) is mapped linearly from
    CV_REGULAR -> 0 to CV_IRREGULAR -> 1. Regular breathing, or too little evidence, gives 0.
"""
import math
import statistics

DB_FLOOR = -160.0
DB_CEIL = 0.0
VOICED_DB = -35.0
BREATH_DB = -50.0

MIN_VOICED_SECONDS = 1.0
LEVEL_CALM_DB, LEVEL_LOUD_DB = -30.0, -10.0
STD_CALM_DB, STD_AGITATED_DB = 3.0, 10.0
SPIKE_JUMP_DB = 10.0
SPIKE_RATE_FULL = 0.15

MIN_BREATH_SECONDS = 0.2
MIN_BREATH_INTERVALS = 3
CV_REGULAR, CV_IRREGULAR = 0.15, 0.6

AMBIENT_BREATH_LOW_DB, AMBIENT_BREATH_HIGH_DB = 2.0, 12.0

F0_MIN_HZ, F0_MAX_HZ = 50.0, 1000.0
# Calm read speech, 9 real voices (LibriSpeech, CMU Arctic, OSR; 5 M / 4 F), web YIN framing:
# pitch_spread_hz 9-65 Hz, median 19, 8 of 9 at or below 25.
JITTER_SPAN_HZ = 37.0  # full jitter score 37 Hz above the baseline (62 Hz by default)

DEFAULT_BASELINE = {
    "voiced_db": VOICED_DB,
    "breath_db_low": BREATH_DB,
    "breath_db_high": VOICED_DB,
    "level_calm_db": LEVEL_CALM_DB,
    "level_loud_db": LEVEL_LOUD_DB,
    "baseline_f0_hz": 180.0,
    "jitter_baseline_hz": 25.0,  # the spec's 8 Hz scored most calm voices as jittery (median 0.49)
}


def pitch_spread_hz(f0s: list[float]) -> float:
    """Robust std dev of pitch (1.4826 * median absolute deviation). A few octave errors or stray
    unvoiced frames inflate a plain std dev (one voice: 47 Hz vs pYIN's 13 Hz); this matches pYIN
    within ~2 Hz on 7 of the 9 voices."""
    median = statistics.median(f0s)
    return 1.4826 * statistics.median(abs(f - median) for f in f0s)


def _ramp(value: float, low: float, high: float) -> float:
    """Linear map: value <= low -> 0, value >= high -> 1."""
    return min(max((value - low) / (high - low), 0.0), 1.0)


def _clean(value) -> float:
    try:
        value = float(value)
    except (TypeError, ValueError):
        return DB_FLOOR
    if not math.isfinite(value):
        return DB_FLOOR
    return min(max(value, DB_FLOOR), DB_CEIL)


def _trailing_silence_frames(frames: list[float], voiced_db: float) -> int:
    count = 0
    for db in reversed(frames):
        if db >= voiced_db:
            break
        count += 1
    return count


def _stress(frames: list[float], frame_ms: float, b: dict, f0_hz: list[float] | None) -> float:
    voiced_db = b["voiced_db"]
    voiced = [db for db in frames if db >= voiced_db]
    if len(voiced) * frame_ms / 1000 < MIN_VOICED_SECONDS:
        return 0.0
    level = _ramp(statistics.fmean(voiced), b["level_calm_db"], b["level_loud_db"])
    variability = _ramp(statistics.pstdev(voiced), STD_CALM_DB, STD_AGITATED_DB)
    spikes = sum(
        1 for prev, cur in zip(frames, frames[1:])
        if prev >= voiced_db and cur >= voiced_db and cur - prev >= SPIKE_JUMP_DB
    )
    spike_score = _ramp(spikes / len(voiced), 0.0, SPIKE_RATE_FULL)
    f0s = [
        float(f0) for db, f0 in zip(frames, f0_hz or [])
        if db >= voiced_db and isinstance(f0, (int, float)) and F0_MIN_HZ <= f0 <= F0_MAX_HZ
    ]
    if len(f0s) * frame_ms / 1000 >= MIN_VOICED_SECONDS:
        jitter = _ramp(pitch_spread_hz(f0s), b["jitter_baseline_hz"], b["jitter_baseline_hz"] + JITTER_SPAN_HZ)
        return 0.3 * level + 0.2 * variability + 0.2 * spike_score + 0.3 * jitter
    return 0.4 * level + 0.3 * variability + 0.3 * spike_score


def _breath_intervals(frames: list[float], min_frames: int, b: dict) -> list[int]:
    intervals: list[int] = []
    last_onset = None  # onset of the previous breath in the current non-voiced segment
    run_start = None
    for i, db in enumerate(frames + [DB_FLOOR]):  # sentinel closes a trailing breath run
        is_breath = b["breath_db_low"] <= db < b["breath_db_high"]
        if is_breath and run_start is None:
            run_start = i
        elif not is_breath and run_start is not None:
            if i - run_start >= min_frames:
                if last_onset is not None:
                    intervals.append(run_start - last_onset)
                last_onset = run_start
            run_start = None
        if db >= b["voiced_db"]:
            last_onset = None  # speech breaks the breathing rhythm
    return intervals


def _breathing(frames: list[float], frame_ms: float, b: dict) -> float:
    min_frames = max(1, round(MIN_BREATH_SECONDS * 1000 / frame_ms))
    intervals = _breath_intervals(frames, min_frames, b)
    if len(intervals) < MIN_BREATH_INTERVALS:
        return 0.0
    cv = statistics.pstdev(intervals) / statistics.fmean(intervals)
    return _ramp(cv, CV_REGULAR, CV_IRREGULAR)


def extract_features(
    amplitude_db: list[float],
    frame_ms: int,
    baseline: dict | None = None,
    ambient_floor_db: float | None = None,
    f0_hz: list[float] | None = None,
) -> dict:
    """Return {"stress": 0..1, "breathing": 0..1, "silence_seconds": >= 0}.

    baseline: thresholds overriding DEFAULT_BASELINE keys. ambient_floor_db: client noise floor
    (dBFS) that moves the breath band. f0_hz: pitch per frame (Hz, 0 = unvoiced), same length
    as amplitude_db (else ValueError).
    """
    if isinstance(frame_ms, bool) or not isinstance(frame_ms, (int, float)) or not frame_ms > 0:
        raise ValueError("frame_ms must be a positive number")
    frames = [_clean(v) for v in (amplitude_db or [])]
    if f0_hz is not None and len(f0_hz) != len(frames):
        raise ValueError("f0_hz must have the same length as amplitude_db")
    if not frames:
        return {"stress": 0.0, "breathing": 0.0, "silence_seconds": 0.0}
    b = {**DEFAULT_BASELINE, **(baseline or {})}
    if ambient_floor_db is not None:
        b["breath_db_low"] = ambient_floor_db + AMBIENT_BREATH_LOW_DB
        b["breath_db_high"] = min(ambient_floor_db + AMBIENT_BREATH_HIGH_DB, b["voiced_db"])
    return {
        "stress": round(_stress(frames, frame_ms, b, f0_hz), 3),
        "breathing": round(_breathing(frames, frame_ms, b), 3),
        "silence_seconds": round(_trailing_silence_frames(frames, b["voiced_db"]) * frame_ms / 1000, 3),
    }


def extract_f0_pyin(
    audio_samples, sr: int = 16000, frame_ms: int = 100, fmin: float = 65.0, fmax: float = 500.0
) -> list[float]:
    """Per-frame f0 in Hz (0.0 = unvoiced) from raw audio samples, using librosa's pYIN.

    For offline analysis and tests only: the server never receives raw audio (the phone sends
    its dBFS envelope), so this is not on the request path. hop_length is one envelope frame,
    so element i lines up with amplitude_db[i]; frames past the last whole envelope frame are
    dropped. numpy / librosa are imported lazily so the request path never loads them.
    """
    import numpy as np
    import librosa

    hop = sr * frame_ms // 1000
    # pYIN's default max_transition_rate (35.92 octaves/s) is wider than the whole fmin..fmax
    # range at a 100 ms hop, which librosa rejects; cap the per-frame jump at that range.
    max_rate = min(35.92, math.floor(12 * math.log2(fmax / fmin)) / 12 * sr / hop)
    y = np.asarray(audio_samples, dtype=np.float32)
    f0, voiced, _ = librosa.pyin(
        y, fmin=fmin, fmax=fmax, sr=sr, hop_length=hop, max_transition_rate=max_rate
    )
    # pYIN's Viterbi voicing decision, not voiced_probs > 0.6: on real male speech that threshold
    # kept ~1% of frames against the Viterbi decision's ~65% (LibriSpeech, CMU Arctic).
    return [
        float(f) if v and np.isfinite(f) else 0.0
        for f, v in zip(f0[: len(y) // hop], voiced[: len(y) // hop])
    ]
