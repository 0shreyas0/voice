"""F.4 — pure routing engine against fixtures/routing_engine_cases.json."""
import copy
import json
from datetime import datetime
from pathlib import Path

import pytest

from admin_backend.services.routing_engine import route, severity, validate_rule_config

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "routing_engine_cases.json"
CASES = json.loads(FIXTURES.read_text(encoding="utf-8"))["cases"]
TIME_FIELDS = ("triggered_at", "received_at", "resolved_at")


def _load(case: dict) -> tuple[dict, list, dict]:
    alert = {k: (datetime.fromisoformat(v) if k in TIME_FIELDS and v else v) for k, v in case["alert"].items()}
    context = {**case["context"], "now": datetime.fromisoformat(case["context"]["now"])}
    return alert, case["rules"], context


def test_fixture_file_covers_required_scenarios():
    names = " ".join(c["name"] for c in CASES)
    for scenario in ("assign-available-operator", "escalate-unacknowledged", "route-by-location",
                     "route-by-severity", "no rules", "inactive rule"):
        assert scenario in names


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_routing_fixture(case):
    alert, rules, context = _load(case)
    inputs = copy.deepcopy((alert, rules, context))
    decision = route(alert, rules, context)
    for key, value in case["expected"].items():
        assert decision.get(key) == value, f"{key}: {decision}"
    if decision["action"] != "assign":
        assert "operator_id" not in decision
    if decision["action"] == "none":
        assert "rule_id" not in decision
    assert isinstance(decision["reason"], str) and decision["reason"]
    assert (alert, rules, context) == inputs, "route() must not mutate its inputs"


@pytest.mark.parametrize("breakdown,expected", [
    (None, "low"),
    ({}, "low"),
    ({"score": 0.3, "codeword_used": True}, "high"),
    ({"score": 0.0, "codeword_used": False, "manual_trigger": True}, "high"),
    ({"score": 0.8}, "high"),
    ({"score": 0.79}, "medium"),
    ({"score": 0.5}, "medium"),
    ({"score": 0.49, "codeword_used": False}, "low"),
])
def test_severity(breakdown, expected):
    assert severity(breakdown) == expected


OP = "11111111-1111-1111-1111-111111111111"


@pytest.mark.parametrize("rule_type,config", [
    ("assign_available_operator", {}),
    ("escalate_unacknowledged", {"timeout_seconds": 120}),
    ("route_by_location", {"regions": [{"name": "B", "min_lat": 1, "max_lat": 2, "min_lng": 3, "max_lng": 4, "operator_id": OP}]}),
    ("route_by_severity", {"min_severity": "high", "action": "escalate"}),
    ("route_by_severity", {"min_severity": "medium", "action": "assign", "operator_id": OP}),
])
def test_valid_configs(rule_type, config):
    validate_rule_config(rule_type, config)


@pytest.mark.parametrize("rule_type,config", [
    ("unknown_rule", {}),
    ("escalate_unacknowledged", {}),
    ("escalate_unacknowledged", {"timeout_seconds": 0}),
    ("escalate_unacknowledged", {"timeout_seconds": "120"}),
    ("route_by_location", {"regions": []}),
    ("route_by_location", {"regions": [{"min_lat": 2, "max_lat": 1, "min_lng": 3, "max_lng": 4, "operator_id": OP}]}),
    ("route_by_location", {"regions": [{"min_lat": 1, "max_lat": 2, "min_lng": 3, "max_lng": 4, "operator_id": "bob"}]}),
    ("route_by_severity", {"min_severity": "urgent", "action": "escalate"}),
    ("route_by_severity", {"min_severity": "high", "action": "page"}),
    ("route_by_severity", {"min_severity": "high", "action": "assign"}),
])
def test_invalid_configs(rule_type, config):
    with pytest.raises(ValueError):
        validate_rule_config(rule_type, config)
