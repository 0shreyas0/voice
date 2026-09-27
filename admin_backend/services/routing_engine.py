"""Routing Engine (M20) — pure functions, zero I/O.

    route(alert_record, routing_rules, context) -> {"action": "assign"|"escalate"|"none",
                                                    "operator_id"?, "rule_id"?, "reason"}

Inputs
  alert_record  dict with: status, assigned_operator_id, received_at (fallback triggered_at) as
                datetime, location_lat, location_lng, confidence_breakdown, resolved_at.
  routing_rules list of {id, name, rule_type, config, priority, active}.
  context       {"now": datetime, "operators": [{"id", "email", "active_assignments"}]}

Evaluation
  * Resolved alerts (resolved_at set) are never routed.
  * Inactive rules are ignored. Active rules run in ascending `priority` (lower number first,
    ties broken by id). The first rule that yields an action wins; otherwise action "none".
  * "assign" only applies to alerts that are `new` and unassigned, and only to operators present in
    context["operators"]. "escalate" only applies to alerts that are `new` or `assigned`.

Rule config shapes (validated at write time by validate_rule_config)
  assign_available_operator  {}
      Assign the operator with the fewest active_assignments (tie: email).
  escalate_unacknowledged    {"timeout_seconds": 120}
      Escalate when now - received_at (fallback triggered_at) >= timeout_seconds.
  route_by_location          {"regions": [{"name": "Boston", "min_lat": 42.2, "max_lat": 42.5,
                                           "min_lng": -71.2, "max_lng": -70.9, "operator_id": "<uuid>"}]}
      Assign to the operator of the first region whose (inclusive) bounding box contains the alert.
  route_by_severity          {"min_severity": "high", "action": "assign", "operator_id": "<uuid>"}
                             {"min_severity": "medium", "action": "escalate"}
      When severity(alert) >= min_severity: assign to operator_id, or escalate.

Severity (severity(confidence_breakdown), also exposed on AdminAlert)
  high    codeword_used or manual_trigger is true, or score >= 0.8
  medium  score >= 0.5
  low     otherwise (including a missing breakdown)
"""
from uuid import UUID

RULE_TYPES = ("assign_available_operator", "escalate_unacknowledged", "route_by_location", "route_by_severity")
SEVERITY_RANK = {"low": 0, "medium": 1, "high": 2}
HIGH_SCORE = 0.8
MEDIUM_SCORE = 0.5


def severity(confidence_breakdown: dict | None) -> str:
    breakdown = confidence_breakdown or {}
    score = breakdown.get("score") or 0
    if breakdown.get("codeword_used") or breakdown.get("manual_trigger") or score >= HIGH_SCORE:
        return "high"
    if score >= MEDIUM_SCORE:
        return "medium"
    return "low"


def route(alert_record: dict, routing_rules: list[dict], context: dict) -> dict:
    if alert_record.get("resolved_at"):
        return {"action": "none", "reason": "alert already resolved"}
    rules = sorted((r for r in routing_rules if r.get("active", True)), key=lambda r: (r.get("priority") or 0, str(r["id"])))
    for rule in rules:
        decision = _RULES[rule["rule_type"]](alert_record, rule["config"], context)
        if decision:
            return {**decision, "rule_id": str(rule["id"])}
    return {"action": "none", "reason": "no rule matched"}


def _assignable(alert: dict) -> bool:
    return alert.get("status") == "new" and alert.get("assigned_operator_id") is None


def _escalatable(alert: dict) -> bool:
    return alert.get("status") in ("new", "assigned")


def _available(context: dict, operator_id: str) -> bool:
    return any(str(op["id"]) == str(operator_id) for op in context.get("operators", []))


def _assign_available_operator(alert: dict, config: dict, context: dict) -> dict | None:
    operators = context.get("operators", [])
    if not _assignable(alert) or not operators:
        return None
    op = min(operators, key=lambda o: (o["active_assignments"], o["email"]))
    return {"action": "assign", "operator_id": str(op["id"]),
            "reason": f"least-loaded operator {op['email']} ({op['active_assignments']} active)"}


def _escalate_unacknowledged(alert: dict, config: dict, context: dict) -> dict | None:
    if not _escalatable(alert):
        return None
    since = alert.get("received_at") or alert["triggered_at"]
    waited = (context["now"] - since).total_seconds()
    if waited < config["timeout_seconds"]:
        return None
    return {"action": "escalate", "reason": f"unacknowledged for {int(waited)}s (timeout {config['timeout_seconds']}s)"}


def _route_by_location(alert: dict, config: dict, context: dict) -> dict | None:
    lat, lng = alert.get("location_lat"), alert.get("location_lng")
    if not _assignable(alert) or lat is None or lng is None:
        return None
    for region in config["regions"]:
        inside = region["min_lat"] <= lat <= region["max_lat"] and region["min_lng"] <= lng <= region["max_lng"]
        if inside and _available(context, region["operator_id"]):
            return {"action": "assign", "operator_id": str(region["operator_id"]),
                    "reason": f"location inside region {region.get('name', '?')}"}
    return None


def _route_by_severity(alert: dict, config: dict, context: dict) -> dict | None:
    level = severity(alert.get("confidence_breakdown"))
    if SEVERITY_RANK[level] < SEVERITY_RANK[config["min_severity"]]:
        return None
    reason = f"severity {level} >= {config['min_severity']}"
    if config["action"] == "escalate":
        return {"action": "escalate", "reason": reason} if _escalatable(alert) else None
    if _assignable(alert) and _available(context, config["operator_id"]):
        return {"action": "assign", "operator_id": str(config["operator_id"]), "reason": reason}
    return None


_RULES = {
    "assign_available_operator": _assign_available_operator,
    "escalate_unacknowledged": _escalate_unacknowledged,
    "route_by_location": _route_by_location,
    "route_by_severity": _route_by_severity,
}


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _require_uuid(value, field: str) -> None:
    try:
        UUID(str(value))
    except ValueError:
        raise ValueError(f"{field} must be a UUID") from None


def validate_rule_config(rule_type: str, config: dict) -> None:
    """Raise ValueError(reason) if `config` is not a valid shape for `rule_type`."""
    if rule_type not in RULE_TYPES:
        raise ValueError(f"unknown rule_type {rule_type!r}")
    if not isinstance(config, dict):
        raise ValueError("config must be an object")
    if rule_type == "escalate_unacknowledged":
        timeout = config.get("timeout_seconds")
        if not _is_number(timeout) or timeout <= 0:
            raise ValueError("timeout_seconds must be a positive number")
    elif rule_type == "route_by_location":
        regions = config.get("regions")
        if not isinstance(regions, list) or not regions:
            raise ValueError("regions must be a non-empty list")
        for region in regions:
            if not isinstance(region, dict):
                raise ValueError("each region must be an object")
            if not all(_is_number(region.get(k)) for k in ("min_lat", "max_lat", "min_lng", "max_lng")):
                raise ValueError("region bounds min_lat/max_lat/min_lng/max_lng must be numbers")
            if region["min_lat"] > region["max_lat"] or region["min_lng"] > region["max_lng"]:
                raise ValueError("region min bounds must not exceed max bounds")
            _require_uuid(region.get("operator_id"), "region operator_id")
    elif rule_type == "route_by_severity":
        if config.get("min_severity") not in SEVERITY_RANK:
            raise ValueError("min_severity must be low, medium or high")
        if config.get("action") not in ("assign", "escalate"):
            raise ValueError("action must be assign or escalate")
        if config["action"] == "assign":
            _require_uuid(config.get("operator_id"), "operator_id")
