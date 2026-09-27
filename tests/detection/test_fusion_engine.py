import ast
import json
from pathlib import Path

import pytest

from user_backend.services import fusion_engine
from user_backend.services.fusion_engine import fuse

REPO_ROOT = Path(__file__).resolve().parents[2]
CASES = json.loads((REPO_ROOT / "fixtures" / "fusion_engine_cases.json").read_text(encoding="utf-8"))


def test_fixture_file_covers_required_cases():
    assert len(CASES) >= 10
    names = [c["name"] for c in CASES]
    assert len(names) == len(set(names))
    for level in ("low", "medium", "high"):
        assert any(n.startswith("borderline") and c["sensitivity_level"] == level for n, c in zip(names, CASES))
    assert sum(n.startswith("codeword_forces_trigger") for n in names) >= 2
    assert sum(n.startswith("edge_") for n in names) >= 3
    for case in CASES:
        assert set(case) == {"name", "signals", "sensitivity_level", "expected_trigger", "notes"}


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_fixture_case(case):
    result = fuse(case["signals"], case["sensitivity_level"])
    assert result["trigger"] is case["expected_trigger"], result["confidence_breakdown"]


def test_same_borderline_signals_differ_across_sensitivity():
    signals = {"stress": 0.8, "breathing": 0.7, "silence_seconds": 8}
    outcomes = {level: fuse(signals, level)["trigger"] for level in ("low", "medium", "high")}
    assert outcomes == {"low": False, "medium": True, "high": True}


def test_breakdown_keys_and_values():
    result = fuse({"stress": 0.9, "breathing": 0.85, "silence_seconds": 25, "codeword_used": False}, "medium")
    b = result["confidence_breakdown"]
    for key in ("stress", "breathing", "silence_seconds", "codeword_used", "score", "threshold",
                "sensitivity_level", "indicators"):
        assert key in b
    assert b["indicators"] == ["stress", "breathing", "silence"]
    assert b["threshold"] == 0.6 and b["sensitivity_level"] == "medium"
    assert b["score"] == 0.915
    assert b["reason"] == "multi_signal"
    json.dumps(b)  # breakdown must be JSON-serializable (stored as JSONB, sent on the queue)


def test_codeword_breakdown():
    b = fuse({"codeword_used": True}, "low")["confidence_breakdown"]
    assert b["reason"] == "codeword"
    assert b["indicators"] == ["codeword"]
    assert b["score"] == 0.0


def test_manual_trigger_breakdown():
    result = fuse({"manual_trigger": True}, "low")
    b = result["confidence_breakdown"]
    assert result["trigger"] is True
    assert b["reason"] == "manual" and b["manual_trigger"] is True
    assert b["indicators"] == ["manual"]
    assert b["score"] == 0.0
    assert fuse({}, "low")["confidence_breakdown"]["manual_trigger"] is False


def test_single_maxed_signal_never_triggers_at_any_level():
    for signals in ({"stress": 1.0}, {"breathing": 1.0}, {"silence_seconds": 10_000}):
        for level in ("low", "medium", "high"):
            result = fuse(signals, level)
            assert result["trigger"] is False
            assert result["confidence_breakdown"]["reason"] == "insufficient_indicators"


def test_inputs_are_clamped():
    b = fuse({"stress": 5, "breathing": -1, "silence_seconds": -3}, "high")["confidence_breakdown"]
    assert (b["stress"], b["breathing"], b["silence_seconds"]) == (1.0, 0.0, 0.0)


def test_deterministic():
    signals = {"stress": 0.7, "breathing": 0.65, "silence_seconds": 4}
    assert all(fuse(signals, "high") == fuse(signals, "high") for _ in range(20))


def test_does_not_mutate_input():
    signals = {"stress": 2.0, "breathing": 0.5}
    fuse(signals, "medium")
    assert signals == {"stress": 2.0, "breathing": 0.5}


@pytest.mark.parametrize("level", ["", "MEDIUM", "extreme", None])
def test_unknown_sensitivity_raises(level):
    with pytest.raises(ValueError):
        fuse({"stress": 0.5}, level)


@pytest.mark.parametrize("signals", [
    {"stress": "high"},
    {"breathing": float("nan")},
    {"silence_seconds": True},
    {"codeword_used": "false"},  # a truthy string must not force a trigger
    {"codeword_used": 1},
    {"manual_trigger": "true"},
    {"manual_trigger": 1},
])
def test_bad_signal_types_raise(signals):
    with pytest.raises(ValueError):
        fuse(signals, "medium")


def test_non_dict_signals_raise():
    with pytest.raises(ValueError):
        fuse([0.9, 0.9], "medium")


def test_module_has_no_io_or_llm_imports():
    tree = ast.parse(Path(fusion_engine.__file__).read_text(encoding="utf-8"))
    imported = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported |= {alias.name.split(".")[0] for alias in node.names}
        elif isinstance(node, ast.ImportFrom):
            imported.add((node.module or "").split(".")[0])
    assert imported <= {"math"}, imported
    called = {n.func.id for n in ast.walk(tree) if isinstance(n, ast.Call) and isinstance(n.func, ast.Name)}
    assert not called & {"open", "print", "input", "exec", "eval", "__import__"}
    for forbidden in ("socket", "httpx", "requests", "google", "genai", "redis", "psycopg", "twilio"):
        assert forbidden not in vars(fusion_engine)
