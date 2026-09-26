"""Server-side feature extraction from the phone's amplitude envelope (locked hybrid decision).

The phone sends its metering envelope: one dBFS value per frame (expo-av range -160..0),
sampled every `frame_ms` milliseconds, covering the recent analysis window (e.g. last 30 s).
Pure function, no I/O. All heuristics are simple and deliberately conservative.

Frame classes:
    voiced     db >= VOICED_DB                 (speech)
    breath     BREATH_DB <= db < VOICED_DB     (audible low-level energy, e.g. breathing)
    quiet      db < BREATH_DB                  (room noise / true silence)

silence_seconds
    Length of the TRAILING run of non-voiced frames, i.e. how long the user has currently
    gone without speaking. Trailing (not total) so that a pause earlier in the window that
    was followed by normal speech does not count as ongoing silence.

stress (0..1)
    From voiced frames only (needs >= MIN_VOICED_SECONDS of speech, else 0):
    0.4 * loudness level + 0.3 * loudness variability (std dev) + 0.3 * rate of sudden
    loudness spikes (frame-to-frame jump >= SPIKE_JUMP_DB). Each part is linearly mapped to 0..1.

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


def _trailing_silence_frames(frames: list[float]) -> int:
    count = 0
    for db in reversed(frames):
        if db >= VOICED_DB:
            break
        count += 1
    return count


def _stress(frames: list[float], frame_ms: float) -> float:
    voiced = [db for db in frames if db >= VOICED_DB]
    if len(voiced) * frame_ms / 1000 < MIN_VOICED_SECONDS:
        return 0.0
    level = _ramp(statistics.fmean(voiced), LEVEL_CALM_DB, LEVEL_LOUD_DB)
    variability = _ramp(statistics.pstdev(voiced), STD_CALM_DB, STD_AGITATED_DB)
    spikes = sum(
        1 for prev, cur in zip(frames, frames[1:])
        if prev >= VOICED_DB and cur >= VOICED_DB and cur - prev >= SPIKE_JUMP_DB
    )
    spike_score = _ramp(spikes / len(voiced), 0.0, SPIKE_RATE_FULL)
    return 0.4 * level + 0.3 * variability + 0.3 * spike_score


def _breath_intervals(frames: list[float], min_frames: int) -> list[int]:
    intervals: list[int] = []
    last_onset = None  # onset of the previous breath in the current non-voiced segment
    run_start = None
    for i, db in enumerate(frames + [DB_FLOOR]):  # sentinel closes a trailing breath run
        is_breath = BREATH_DB <= db < VOICED_DB
        if is_breath and run_start is None:
            run_start = i
        elif not is_breath and run_start is not None:
            if i - run_start >= min_frames:
                if last_onset is not None:
                    intervals.append(run_start - last_onset)
                last_onset = run_start
            run_start = None
        if db >= VOICED_DB:
            last_onset = None  # speech breaks the breathing rhythm
    return intervals


def _breathing(frames: list[float], frame_ms: float) -> float:
    min_frames = max(1, round(MIN_BREATH_SECONDS * 1000 / frame_ms))
    intervals = _breath_intervals(frames, min_frames)
    if len(intervals) < MIN_BREATH_INTERVALS:
        return 0.0
    cv = statistics.pstdev(intervals) / statistics.fmean(intervals)
    return _ramp(cv, CV_REGULAR, CV_IRREGULAR)


def extract_features(amplitude_db: list[float], frame_ms: int) -> dict:
    """Return {"stress": 0..1, "breathing": 0..1, "silence_seconds": >= 0}."""
    if isinstance(frame_ms, bool) or not isinstance(frame_ms, (int, float)) or not frame_ms > 0:
        raise ValueError("frame_ms must be a positive number")
    frames = [_clean(v) for v in (amplitude_db or [])]
    if not frames:
        return {"stress": 0.0, "breathing": 0.0, "silence_seconds": 0.0}
    return {
        "stress": round(_stress(frames, frame_ms), 3),
        "breathing": round(_breathing(frames, frame_ms), 3),
        "silence_seconds": round(_trailing_silence_frames(frames) * frame_ms / 1000, 3),
    }
