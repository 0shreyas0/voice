"""Routing rule CRUD (M20). Configs are validated per rule_type at write time (422 on bad shape)."""
import json
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from admin_backend.db.database import get_conn
from admin_backend.services.audit_service import record_audit
from admin_backend.services.rbac import CurrentAdmin, require_role
from admin_backend.services.routing_engine import validate_rule_config

router = APIRouter(prefix="/admin/routing-rules", tags=["routing-rules"])

RuleType = Literal["assign_available_operator", "escalate_unacknowledged", "route_by_location", "route_by_severity"]
TARGET_TYPE = "routing_rules"


class RuleCreate(BaseModel):
    name: str = Field(min_length=1)
    rule_type: RuleType
    config: dict = Field(default_factory=dict)
    priority: int = 0
    active: bool = True


class RuleUpdate(BaseModel):
    """Partial update: omitted fields keep their current value."""
    name: str | None = Field(default=None, min_length=1)
    rule_type: RuleType | None = None
    config: dict | None = None
    priority: int | None = None
    active: bool | None = None


def _validate(rule_type: str, config: dict) -> None:
    try:
        validate_rule_config(rule_type, config)
    except ValueError as exc:
        raise HTTPException(422, f"invalid config for {rule_type}: {exc}") from None


@router.get("")
def list_rules(admin: CurrentAdmin = Depends(require_role("operator"))):
    with get_conn() as conn:
        return conn.execute("SELECT * FROM routing_rules ORDER BY priority, id").fetchall()


@router.post("", status_code=201)
def create_rule(body: RuleCreate, admin: CurrentAdmin = Depends(require_role("admin"))):
    _validate(body.rule_type, body.config)
    with get_conn() as conn:
        rule = conn.execute(
            "INSERT INTO routing_rules (name, rule_type, config, priority, active) VALUES (%s, %s, %s, %s, %s) RETURNING *",
            (body.name, body.rule_type, json.dumps(body.config), body.priority, body.active),
        ).fetchone()
        record_audit(conn, admin.id, "create_routing_rule", TARGET_TYPE, rule["id"], {"rule": rule})
    return rule


@router.put("/{rule_id}")
def update_rule(rule_id: UUID, body: RuleUpdate, admin: CurrentAdmin = Depends(require_role("admin"))):
    with get_conn() as conn:
        before = conn.execute("SELECT * FROM routing_rules WHERE id = %s FOR UPDATE", (rule_id,)).fetchone()
        if before is None:
            raise HTTPException(404, "routing rule not found")
        merged = {**before, **body.model_dump(exclude_none=True)}
        _validate(merged["rule_type"], merged["config"])
        rule = conn.execute(
            "UPDATE routing_rules SET name = %s, rule_type = %s, config = %s, priority = %s, active = %s WHERE id = %s RETURNING *",
            (merged["name"], merged["rule_type"], json.dumps(merged["config"]), merged["priority"], merged["active"], rule_id),
        ).fetchone()
        record_audit(conn, admin.id, "update_routing_rule", TARGET_TYPE, rule_id, {"before": before, "after": rule})
    return rule


@router.delete("/{rule_id}", status_code=204)
def delete_rule(rule_id: UUID, admin: CurrentAdmin = Depends(require_role("admin"))):
    with get_conn() as conn:
        rule = conn.execute("DELETE FROM routing_rules WHERE id = %s RETURNING *", (rule_id,)).fetchone()
        if rule is None:
            raise HTTPException(404, "routing rule not found")
        record_audit(conn, admin.id, "delete_routing_rule", TARGET_TYPE, rule_id, {"rule": rule})
    return Response(status_code=204)
