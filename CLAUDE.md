# SilentSignal — Claude Code / Codex Project Context
> This file is read automatically by Claude Code, Codex, and compatible AI coding tools when they open this repository.

---

## What This Project Is

**SilentSignal** — A non-verbal distress detection system (Problem ID: PSWB-03).  
Detects distress through voice stress patterns, breathing changes, prolonged silence, and code-word phrases during a phone call — triggering silent alerts to trusted contacts without any obvious action from the user.

---

## Critical Files to Read Before Writing Code

| File | Purpose | Read when |
|------|---------|-----------|
| [`AGENTS.md`](./AGENTS.md) | Agent roles, ownership map, absolute rules | Always — read this first |
| [`MASTER_PROMPT.md`](./MASTER_PROMPT.md) | Full system spec: schema, APIs, agent specs, MCP, build sequence | Always — authoritative spec |
| [`PROGRESS.md`](./PROGRESS.md) | Current build state, what's done, what's blocked | Before starting any work |
| [`TODO.md`](./TODO.md) | Flat task checklist — pick up next unchecked item | When assigned a phase |

---

## Three Rules You Must Never Break

1. **The fusion engine is the only thing that can fire a real emergency alert.** No LLM, no agent, no MCP tool can trigger a real dispatch.
2. **Every write goes through the same validated backend REST endpoints.** No direct DB writes from agents or MCP tools.
3. **The Liaison Agent's fallback template must be prepared first, before any LLM call is attempted.** Never the other way around.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| User Backend | FastAPI (Python) |
| Admin Backend | FastAPI (Python), separate service |
| Database (User) | Postgres via Supabase |
| Database (Admin) | Postgres, separate instance/schema |
| Cache | Redis (two instances: user + admin) |
| Queue | Redis Streams (or RabbitMQ/SQS — see Open Question OQ-5) |
| SMS | Twilio |
| Push | FCM or OneSignal (see Open Question OQ-1) |
| AI Agents | Anthropic API, plain tool_use loop (no LangGraph/CrewAI) |
| Agent Model | Claude Sonnet (all agents); Haiku for Session Companion if latency matters |
| MCP | Python `mcp` package, stdio transport (upgrade to hosted later) |

---

## Project Structure (target)

```
silentsignal/
├── user_backend/
│   ├── main.py
│   ├── routes/           # auth, contacts, config, alerts, status
│   ├── services/         # collision_check, fusion_engine, sms_dispatch, push_dispatch, alert_queue_producer
│   └── db/schema.sql
├── admin_backend/
│   ├── main.py
│   ├── routes/           # auth, alerts, routing_rules, analytics, audit, health
│   ├── services/         # rbac, routing_engine, analytics_rollup, audit_service, alert_queue_consumer, monitoring
│   └── db/admin_schema.sql
├── agents/
│   ├── shared_tool_loop.py
│   ├── onboarding_agent.py
│   ├── companion_agent.py
│   ├── liaison_agent.py
│   └── review_agent.py
├── mcp_server/mcp_server.py
├── fixtures/
│   ├── fusion_engine_cases.json    # ≥10 cases, all must pass
│   └── routing_engine_cases.json
└── frontend/
    ├── web-user/
    ├── web-admin/
    └── mobile/
```

---

## Pure Functions (never add I/O to these)

These must remain pure — zero DB calls, zero network calls, zero side effects:

- `user_backend/services/fusion_engine.py` → `fuse(signals, sensitivity_level)`
- `user_backend/services/collision_check.py` → `collision_check(codeword, cancelword)`
- `admin_backend/services/routing_engine.py` → `route(alert_record, routing_rules)`

---

## Open Questions (do not guess — check PROGRESS.md for status)

| ID | Question | Blocks |
|----|----------|--------|
| OQ-4 | Fusion engine: on-device vs server-side? | Phase C entirely |
| OQ-1 | Push provider: FCM vs OneSignal? | Phase C, MCP |
| OQ-5 | Queue: Redis Streams vs RabbitMQ vs SQS? | Phase C, Phase F |
| OQ-2 | Codeword storage: plaintext vs hashed? | Phase B |
| OQ-3 | MCP transport: stdio vs hosted? | Phase E |

---

## How to Update Build State

After completing any sub-step:
1. Check the item off in `TODO.md` (change `- [ ]` to `- [x]`)
2. Update the corresponding sub-step in `PROGRESS.md`
3. After a phase checkpoint passes: update the phase status in `PROGRESS.md → Phase Overview` table

If you are blocked:
1. Append to `PROGRESS.md → Blockers` with format: `[DATE] [AGENT_ALIAS] [MODULE] — description`
2. Do not proceed to the next module
