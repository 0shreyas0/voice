"""Deterministic multi-signal fusion engine (M9).

Pure function: no I/O, no network, no LLM. The only authority that can fire a real alert.

Decision rule:
1. Codeword spoken or manual trigger (press & hold in the app) -> trigger, regardless of any score.
2. Otherwise trigger only if BOTH:
   - at least MIN_INDICATORS individual indicators fired, and
   - the weighted score >= the threshold for the user's sensitivity level.
   A single strong signal on its own never triggers (false-alarm reduction).

Signals (missing or None -> 0 / False; numbers are clamped):
    stress           0..1   vocal stress proxy
    breathing        0..1   breathing irregularity proxy
    silence_seconds  >= 0   prolonged silence
    codeword_used    bool
    manual_trigger   bool   the user deliberately held the app's notify control
"""
import math

# Weighted score = sum(weight * normalized signal); weights sum to 1.0 so score is 0..1.
WEIGHTS = {"stress": 0.4, "breathing": 0.3, "silence": 0.3}

# Silence is normalized as silence_seconds / SILENCE_FULL_SECONDS, capped at 1.0.
SILENCE_FULL_SECONDS = 20.0

# An indicator "fires" when its signal reaches this level (independent of sensitivity).
STRESS_INDICATOR = 0.6
BREATHING_INDICATOR = 0.6
SILENCE_INDICATOR_SECONDS = 10.0

MIN_INDICATORS = 2

# Score thresholds per sensitivity: low = hardest to trigger, high = easiest.
THRESHOLDS = {"low": 0.75, "medium": 0.6, "high": 0.45}


def _number(name: str, value, upper: float | None) -> float:
    if value is None:
        return 0.0
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{name} must be a number, got {type(value).__name__}")
    value = float(value)
    if math.isnan(value):
        raise ValueError(f"{name} must not be NaN")
    value = max(value, 0.0)
    return min(value, upper) if upper is not None else value


def _flag(name: str, value) -> bool:
    if value is None:
        return False
    if not isinstance(value, bool):
        raise ValueError(f"{name} must be a bool")
    return value


def fuse(signals: dict, sensitivity_level: str) -> dict:
    """Return {"trigger": bool, "confidence_breakdown": dict}. Raises ValueError on bad input."""
    if sensitivity_level not in THRESHOLDS:
        raise ValueError(f"unknown sensitivity_level: {sensitivity_level!r}")
    if not isinstance(signals, dict):
        raise ValueError("signals must be a dict")

    stress = _number("stress", signals.get("stress"), 1.0)
    breathing = _number("breathing", signals.get("breathing"), 1.0)
    silence_seconds = _number("silence_seconds", signals.get("silence_seconds"), None)
    codeword_used = _flag("codeword_used", signals.get("codeword_used"))
    manual_trigger = _flag("manual_trigger", signals.get("manual_trigger"))

    silence_norm = min(silence_seconds / SILENCE_FULL_SECONDS, 1.0)
    score = round(
        WEIGHTS["stress"] * stress + WEIGHTS["breathing"] * breathing + WEIGHTS["silence"] * silence_norm,
        4,
    )
    threshold = THRESHOLDS[sensitivity_level]

    indicators = []
    if stress >= STRESS_INDICATOR:
        indicators.append("stress")
    if breathing >= BREATHING_INDICATOR:
        indicators.append("breathing")
    if silence_seconds >= SILENCE_INDICATOR_SECONDS:
        indicators.append("silence")
    signal_indicator_count = len(indicators)
    if codeword_used:
        indicators.append("codeword")
    if manual_trigger:
        indicators.append("manual")

    if codeword_used:
        trigger, reason = True, "codeword"
    elif manual_trigger:
        trigger, reason = True, "manual"
    elif signal_indicator_count < MIN_INDICATORS:
        trigger, reason = False, "insufficient_indicators"
    elif score < threshold:
        trigger, reason = False, "below_threshold"
    else:
        trigger, reason = True, "multi_signal"

    return {
        "trigger": trigger,
        "confidence_breakdown": {
            "stress": stress,
            "breathing": breathing,
            "silence_seconds": silence_seconds,
            "codeword_used": codeword_used,
            "manual_trigger": manual_trigger,
            "score": score,
            "threshold": threshold,
            "sensitivity_level": sensitivity_level,
            "indicators": indicators,
            "min_indicators": MIN_INDICATORS,
            "reason": reason,
        },
    }
