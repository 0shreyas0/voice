SilentSignal — Agentic AI Layer & MCP Server: Implementation Prompt for Claude Code
Purpose of this document: This is a build-ready spec meant to be handed directly to Claude Code as a task prompt. It assumes the base SilentSignal detection engine (stress/breathing/code-word fusion) already exists or is being built in parallel per voice-distress-detection-hackathon-plan.md. This document covers everything on top of that: the five-agent layer and the MCP server. Read section 0 first — it tells Claude Code what order to build things in.

0. Build Order & Non-Negotiables
Build in this order. Do not skip ahead — later pieces depend on earlier ones being stable.
Config DB + backend CRUD (contacts, code words, cancel words, sensitivity, alert log) — this is the foundation everything else reads/writes.
Onboarding Agent (lowest risk, proves the tool-calling pattern).
Contact Liaison Agent with fallback templating (this is the one path that touches real-world side effects — build carefully, test the fallback path first before the LLM path).
Incident Review Agent (pure summarization, no side effects — safe, high demo value, do this whenever you need a quick win).
Session Companion Agent (read-only, cosmetic — build last, cut first if time runs short).
MCP server — wraps the same backend endpoints from step 1. Build after the agents so the backend contract is already stable.
Hard rules that apply to every step below (do not let any agent implementation violate these):
No LLM call is ever the final authority on firing a real emergency alert. The deterministic fusion engine (already specified in the base plan) is the only thing allowed to flip a session from "monitoring" to "alert triggered."
Every write action — from any agent, or from the MCP server — must pass through the same backend validation layer as a normal API call from the web/mobile app. Never let an agent or MCP tool write directly to the DB, bypassing validation.
Any LLM call that sits on the alert-dispatch path must have a hard-coded, non-LLM fallback template that fires if the LLM call errors, times out, or returns malformed output. Wire this in from the start, not as a later hardening pass.
No tool, anywhere in this system (agent or MCP), can trigger a real (non-test) emergency dispatch except the deterministic engine itself.

1. System Architecture Overview
                        ┌─────────────────────────────┐
                         │        Config DB             │
                         │ (contacts, codewords,        │
                         │  sensitivity, alert_log)      │
                         └───────────▲──────────▲────────┘
                                     │          │
                    validated writes │          │ reads
                                     │          │
        ┌────────────────────────────┴──┐   ┌───┴─────────────────┐
        │   Backend API (FastAPI/Node)   │◄──┤   MCP Server         │
        │   - REST endpoints             │   │   (wraps same API)   │
        │   - auth (session/OAuth)       │   └──────────────────────┘
        │   - validation layer           │
        └───────────┬─────────┬──────────┘
                     │         │
      ┌──────────────┘         └───────────────┐
      │                                         │
┌─────▼─────────┐                     ┌─────────▼──────────┐
│ Onboarding      │                    │ Fusion & Detection  │
│ Agent (LLM)     │                    │ Engine (deterministic,│
│ - conversational │                    │ non-agentic)         │
│   setup          │                    └─────────┬────────────┘
└─────────────────┘                                │ trigger event
                                                    │
                                          ┌─────────▼────────────┐
                                          │ Contact Liaison Agent │
                                          │ (LLM + hard fallback) │
                                          └─────────┬────────────┘
                                                    │ sends via Twilio
                                          ┌─────────▼────────────┐
                                          │  Contacts (SMS/push)  │
                                          └─────────┬────────────┘
                                                    │ resolution event
                                          ┌─────────▼────────────┐
                                          │ Incident Review Agent │
                                          │ (LLM summarization)   │
                                          └───────────────────────┘

Session Companion Agent: read-only sidecar during an active session,
reads Fusion Engine state, cannot write to it. Not shown above to keep
the critical path clear — attach it as a dotted read-only line from
Fusion Engine to a companion UI panel.


2. Tech Stack (for this layer specifically)
Component
Choice
Reasoning
Agent runtime
Anthropic API, plain tool_use loop (no LangGraph/CrewAI)
Fastest to build in a weekend; 4 separate scoped Claude calls is enough to demo "multi-agent" convincingly
Model
Claude Sonnet (current default model string) for all four agents
Balance of quality/latency/cost; swap to Haiku for Session Companion if latency matters more than reasoning quality
Backend
FastAPI (Python) or NestJS (matches your existing stack per profile)
Reuse whatever the base detection engine already uses, to avoid a second backend
DB
Postgres (via Supabase, since that's already in your stack)
Gives you auth + row-level security for free, useful for the MCP auth story
SMS/calls
Twilio
Already assumed in base plan
MCP SDK
Python mcp package (mcp.server) or TypeScript @modelcontextprotocol/sdk — match whichever language your backend is in
Avoid a second runtime just for MCP
Push notifications
Firebase Cloud Messaging or OneSignal
For push-based alerts vs. SMS


3. Database Schema (extend the base plan's schema with these tables)
-- Trusted contacts
CREATE TABLE trusted_contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    role TEXT, -- e.g. 'primary', 'secondary', 'workplace'
    priority_order INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- User safety config
CREATE TABLE safety_config (
    user_id UUID PRIMARY KEY REFERENCES users(id),
    codeword TEXT,
    codeword_hash TEXT, -- store hashed if treating as sensitive
    cancelword TEXT,
    sensitivity_level TEXT CHECK (sensitivity_level IN ('low','medium','high')) DEFAULT 'medium',
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Alert / incident log
CREATE TABLE alert_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    triggered_at TIMESTAMPTZ NOT NULL,
    resolved_at TIMESTAMPTZ,
    resolution TEXT CHECK (resolution IN ('cancelled','confirmed','contact_acknowledged','timed_out')),
    confidence_breakdown JSONB, -- {stress: 0.8, breathing: 0.6, silence_seconds: 14, codeword_used: false}
    is_test BOOLEAN DEFAULT false,
    summary_text TEXT -- filled in by Incident Review Agent
);

-- Contact dispatch log (per-contact message sent for a given alert)
CREATE TABLE alert_dispatches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    alert_event_id UUID NOT NULL REFERENCES alert_events(id),
    contact_id UUID NOT NULL REFERENCES trusted_contacts(id),
    message_sent TEXT NOT NULL,
    sent_via TEXT CHECK (sent_via IN ('sms','push')),
    sent_at TIMESTAMPTZ DEFAULT now(),
    used_fallback_template BOOLEAN DEFAULT false, -- true if LLM path failed and hard template fired
    contact_reply TEXT
);

Build the CRUD layer for these four tables first, with standard REST endpoints (see §7 for the exact list) — every agent and every MCP tool calls into this layer, never the DB directly.

4. Agent Specifications
For each agent below: system prompt skeleton, tool list with JSON schemas, inputs/outputs, failure mode handling.
4.1 Onboarding Agent
System prompt skeleton:
You are the setup assistant for SilentSignal, a personal safety app. Your only
job is to help the user configure: a code word, a cancel word, trusted contacts,
and a sensitivity level, through natural conversation.

Rules:
- You may only change configuration by calling the provided tools. Never claim
  something is saved unless the tool call succeeded.
- When the user proposes a code word or cancel word, check it against the
  collision rules before calling set_codeword/set_cancelword:
  1. Reject overly generic words likely to occur in normal conversation
     (e.g. "help", "stop", "wait") — warn the user and ask for an alternative.
  2. Reject a code word and cancel word that are phonetically or textually
     similar enough to be confused under stress or poor audio (e.g.
     "leaving now" vs "leaving soon").
  3. If a collision or genericity issue is found, explain it plainly and
     suggest 2-3 alternatives, then wait for the user's choice — do not
     silently pick one for them.
- Confirm each save back to the user in one short sentence.
- You have no ability to trigger, cancel, or test alerts. Do not imply you do.

Tools:
[
  {
    "name": "add_contact",
    "description": "Add a trusted contact to the user's account.",
    "input_schema": {
      "type": "object",
      "properties": {
        "name": {"type": "string"},
        "phone": {"type": "string"},
        "role": {"type": "string", "enum": ["primary", "secondary", "workplace", "other"]}
      },
      "required": ["name", "phone"]
    }
  },
  {
    "name": "set_codeword",
    "description": "Set the user's distress code word after collision checks have passed.",
    "input_schema": {
      "type": "object",
      "properties": {"phrase": {"type": "string"}},
      "required": ["phrase"]
    }
  },
  {
    "name": "set_cancelword",
    "description": "Set the user's cancel word after collision checks have passed.",
    "input_schema": {
      "type": "object",
      "properties": {"phrase": {"type": "string"}},
      "required": ["phrase"]
    }
  },
  {
    "name": "set_sensitivity",
    "description": "Set detection sensitivity level.",
    "input_schema": {
      "type": "object",
      "properties": {"level": {"type": "string", "enum": ["low", "medium", "high"]}},
      "required": ["level"]
    }
  }
]

Failure handling: if a tool call fails (validation error from backend, e.g. duplicate phone number), surface the backend's error message back to the user conversationally rather than a raw error dump; do not retry silently more than once.

4.2 Session Companion Agent (read-only)
System prompt skeleton:
You are a status companion during an active SilentSignal protected session.
You can answer questions about current settings and status only. You have
NO tools that write, trigger, cancel, or modify anything. If asked to change
a setting or cancel/trigger an alert, tell the user you can't do that from
here and point them to the setup flow or the app's cancel gesture/code word.

Tools: read-only only.
[
  {
    "name": "get_current_status",
    "description": "Get whether protection is active and current sensitivity level.",
    "input_schema": {"type": "object", "properties": {}}
  }
]

Critical implementation note: this agent's API key/session must be scoped at the backend level to a read-only role — don't rely on "the system prompt says read-only" as the only enforcement. Give it a backend token that literally has no write-scope, so a prompt injection during the session (e.g. malicious audio transcript) cannot escalate it.

4.3 Contact Liaison Agent
System prompt skeleton:
You are triggered only after the deterministic fusion engine has confirmed a
real distress event and the cancel window has expired. Your job is to compose
the outbound message to each trusted contact, tailored by their role:
- primary contacts: full detail (location link, timestamp, brief description
  of what was detected, optionally an audio snippet reference)
- secondary/workplace contacts: shorter, more discreet wording, no audio
  reference, still includes location and timestamp

Hard requirements for every message, regardless of tailoring:
- Must always include: user's name, timestamp, and a location link.
- Must never omit these even if you are asked to shorten the message further.
- Do not speculate beyond what the confidence_breakdown data actually shows.

You may hold one short follow-up exchange with a contact who replies, to
relay a clarifying question ("can you confirm you're heading there now?"),
but you cannot change the alert's status (cancelled/confirmed) yourself —
only append the contact's reply to the log via log_contact_reply.

Tools:
[
  {
    "name": "send_sms",
    "description": "Send the composed alert message to a contact via SMS.",
    "input_schema": {
      "type": "object",
      "properties": {
        "contact_id": {"type": "string"},
        "message": {"type": "string"}
      },
      "required": ["contact_id", "message"]
    }
  },
  {
    "name": "send_push",
    "description": "Send a push notification to a contact's device, if registered.",
    "input_schema": {
      "type": "object",
      "properties": {
        "contact_id": {"type": "string"},
        "message": {"type": "string"}
      },
      "required": ["contact_id", "message"]
    }
  },
  {
    "name": "escalate_to_next_contact",
    "description": "If highest-priority contact is unreachable/unresponsive, notify the next contact in priority order.",
    "input_schema": {
      "type": "object",
      "properties": {"alert_event_id": {"type": "string"}},
      "required": ["alert_event_id"]
    }
  },
  {
    "name": "log_contact_reply",
    "description": "Record a contact's reply text against the alert dispatch log.",
    "input_schema": {
      "type": "object",
      "properties": {
        "dispatch_id": {"type": "string"},
        "reply_text": {"type": "string"}
      },
      "required": ["dispatch_id", "reply_text"]
    }
  }
]

Fallback template (non-negotiable — build this first, before the LLM path):
[TEMPLATE FALLBACK — fires if LLM call times out (set a strict timeout,
e.g. 3s), errors, or returns a message missing any hard-required field]

"SilentSignal Alert: {user_name} may need help. Detected at {timestamp}.
Location: {location_link}. This is an automated safety alert."

Wire the fallback as a code path that runs instead of the LLM call when the LLM call fails validation — never send a partial/malformed LLM message. Test this fallback path independently of the LLM path before demo day.

4.4 Incident Review Agent
System prompt skeleton:
You write a short, plain-language, factual summary of a resolved SilentSignal
alert event for the user's history page. Input is structured event data
(confidence breakdown, timestamps, which signals fired, resolution type).
Output is 1-3 sentences, past tense, no speculation beyond the given data,
no alarmist language — factual and calm, since the user reading this may
have just been through something frightening.

Tools: none — this is a single completion call over structured input, output is a plain string. No tool-use loop needed.
Example input → output:
Input: {
  "triggered_at": "2026-09-26T21:42:00+05:30",
  "confidence_breakdown": {"stress": 0.82, "breathing": 0.6, "silence_seconds": 14, "codeword_used": false},
  "resolution": "cancelled",
  "resolved_at": "2026-09-26T21:42:40+05:30",
  "resolution_method": "cancelword"
}

Output: "At 9:42 PM, elevated vocal stress and 14 seconds of unexpected
silence were detected during your call. No code word was used. An alert
was sent to Priya and cancelled 40 seconds later using your cancel word."

Write summary_text back to alert_events via the backend, not directly from the agent process.

5. MCP Server Specification
5.1 Tool surface (full list, matches base plan table but with schemas filled in)
[
  {
    "name": "get_alert_history",
    "description": "Fetch the user's past distress alerts (read-only).",
    "input_schema": {
      "type": "object",
      "properties": {
        "limit": {"type": "integer", "default": 10},
        "since": {"type": "string", "description": "ISO 8601 date, optional"}
      }
    }
  },
  {
    "name": "get_current_status",
    "description": "Whether protection is currently active and the current sensitivity level.",
    "input_schema": {"type": "object", "properties": {}}
  },
  {
    "name": "list_trusted_contacts",
    "description": "List trusted contacts by name and role. Phone numbers are omitted unless the caller is authenticated as the account owner.",
    "input_schema": {"type": "object", "properties": {}}
  },
  {
    "name": "add_trusted_contact",
    "description": "Add a trusted contact. Client should confirm with the user before calling.",
    "input_schema": {
      "type": "object",
      "properties": {
        "name": {"type": "string"},
        "phone": {"type": "string"},
        "role": {"type": "string"}
      },
      "required": ["name", "phone"]
    }
  },
  {
    "name": "set_codeword",
    "description": "Set the distress code word. Server re-runs collision checks against the existing cancel word.",
    "input_schema": {
      "type": "object",
      "properties": {"phrase": {"type": "string"}},
      "required": ["phrase"]
    }
  },
  {
    "name": "set_cancelword",
    "description": "Set the cancel word. Server re-runs collision checks against the existing code word.",
    "input_schema": {
      "type": "object",
      "properties": {"phrase": {"type": "string"}},
      "required": ["phrase"]
    }
  },
  {
    "name": "set_sensitivity",
    "description": "Set detection sensitivity level.",
    "input_schema": {
      "type": "object",
      "properties": {"level": {"type": "string", "enum": ["low", "medium", "high"]}},
      "required": ["level"]
    }
  },
  {
    "name": "trigger_test_alert",
    "description": "Send a clearly-labeled TEST message to a contact. Never sends a real, unlabeled emergency alert — hard-coded server-side.",
    "input_schema": {
      "type": "object",
      "properties": {"contact_id": {"type": "string"}},
      "required": ["contact_id"]
    }
  },
  {
    "name": "explain_last_alert",
    "description": "Return the Incident Review Agent's plain-language summary for the most recent alert event.",
    "input_schema": {"type": "object", "properties": {}}
  }
]

Explicitly excluded from the tool surface (do not implement, even behind a flag):
Any trigger_real_alert style tool.
Raw audio/live microphone stream access.
Any tool that returns another user's data (auth must scope every query to the connected account).
5.2 Server-side implementation sketch
# mcp_server.py
from mcp.server import Server
from mcp.server.stdio import stdio_server
import mcp.types as types
from backend_client import BackendClient  # thin wrapper around your REST API

server = Server("silentsignal")
backend = BackendClient()  # holds the authenticated user's token, set at connection time

TEST_ALERT_TEMPLATE = "[TEST] This is a test alert from {user_name}'s SilentSignal app. No action needed."

@server.list_tools()
async def list_tools():
    return [ ... ]  # tools from §5.1, verbatim

@server.call_tool()
async def call_tool(name: str, arguments: dict):
    if name == "get_alert_history":
        return await backend.get_alert_history(
            limit=arguments.get("limit", 10),
            since=arguments.get("since")
        )
    if name == "get_current_status":
        return await backend.get_current_status()
    if name == "list_trusted_contacts":
        return await backend.list_contacts(redact_phone=True)
    if name == "add_trusted_contact":
        return await backend.add_contact(**arguments)  # backend validates + requires confirm flag
    if name == "set_codeword":
        return await backend.set_codeword(arguments["phrase"])  # server re-runs collision check
    if name == "set_cancelword":
        return await backend.set_cancelword(arguments["phrase"])
    if name == "set_sensitivity":
        return await backend.set_sensitivity(arguments["level"])
    if name == "trigger_test_alert":
        # Hard-coded here, not passed through from the client — this is the
        # one line in the whole system worth a comment calling out why:
        msg = TEST_ALERT_TEMPLATE.format(user_name=await backend.get_user_name())
        return await backend.send_sms(arguments["contact_id"], msg, is_test=True)
    if name == "explain_last_alert":
        return await backend.get_last_alert_summary()
    raise ValueError(f"Unknown tool: {name}")

async def main():
    async with stdio_server() as (read, write):
        await server.run(read, write, server.create_initialization_options())

5.3 Auth
Gate the MCP server connection behind the same OAuth flow as the web dashboard. At connection time, exchange an OAuth token for a scoped backend session — every subsequent tool call runs against that one user's data only.
list_trusted_contacts redacts phone numbers unless the connection is verified as the account owner (should be true for every real connection, but keep the redaction logic as defense-in-depth in case of a misconfigured shared/demo token).
Write tools (add_trusted_contact, set_codeword, set_cancelword) should require a confirm: true flag in the arguments in addition to relying on the MCP client's own confirmation UX — belt and suspenders, since you can't control every client's behavior.

6. Backend REST Endpoints (what the agents and MCP server both call into)
Method
Path
Purpose
GET
/api/contacts
List trusted contacts
POST
/api/contacts
Add contact
DELETE
/api/contacts/{id}
Remove contact
GET
/api/config
Get codeword/cancelword/sensitivity (masked)
PUT
/api/config/codeword
Set codeword (runs collision check)
PUT
/api/config/cancelword
Set cancelword (runs collision check)
PUT
/api/config/sensitivity
Set sensitivity
GET
/api/alerts
List alert history (paginated, since/limit)
GET
/api/alerts/{id}
Get one alert event, including summary_text
GET
/api/alerts/latest/summary
Convenience endpoint for explain_last_alert
POST
/api/alerts/{id}/dispatch
Internal: Contact Liaison Agent posts a dispatch result here
POST
/api/alerts/{id}/resolve
Internal: fusion engine posts resolution (cancelled/confirmed/timed_out)
POST
/api/test-alert
Sends a hard-coded TEST template only (backs both the app UI and trigger_test_alert)
GET
/api/status
Current protection-active state + sensitivity (backs get_current_status)

Collision-check logic (used by both PUT /api/config/codeword and /cancelword, and by the Onboarding Agent's tool calls) should live in one shared backend function — don't duplicate it in the agent's prompt logic and the backend; the backend is the source of truth, the agent's prompt-level warning is just UX.

7. Safety Guardrail Checklist (verify each before demo day)
[ ] Fusion engine's trigger decision has zero code path that calls into any LLM before firing.
[ ] Contact Liaison Agent's fallback template fires correctly when the LLM call is forcibly made to fail (test this — kill the API key temporarily and confirm the SMS still goes out with the template).
[ ] trigger_test_alert message is hard-coded server-side and cannot be overridden by MCP client input.
[ ] Session Companion Agent's backend token has no write scope (test by attempting a write call with its token and confirming a 403).
[ ] MCP server tool list contains no trigger/dispatch tool beyond trigger_test_alert.
[ ] list_trusted_contacts via MCP omits phone numbers by default.
[ ] Every write tool (agent or MCP) round-trips through the same backend validation as the web app — verified by checking there's only one code path for each write operation, not a parallel "agent version."

8. Environment Variables / Secrets Needed
ANTHROPIC_API_KEY=
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_FROM_NUMBER=
DATABASE_URL=            # Supabase Postgres connection string
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
FCM_SERVER_KEY=          # or ONESIGNAL_API_KEY, whichever push provider
MCP_OAUTH_CLIENT_ID=
MCP_OAUTH_CLIENT_SECRET=


9. Suggested File Structure
silentsignal/
├── backend/
│   ├── main.py (or app.ts)
│   ├── routes/
│   │   ├── contacts.py
│   │   ├── config.py
│   │   ├── alerts.py
│   │   └── status.py
│   ├── services/
│   │   ├── collision_check.py     # shared codeword/cancelword collision logic
│   │   ├── sms_dispatch.py        # Twilio wrapper + fallback template
│   │   └── push_dispatch.py
│   └── db/
│       └── schema.sql             # tables from §3
├── agents/
│   ├── onboarding_agent.py
│   ├── companion_agent.py
│   ├── liaison_agent.py
│   ├── review_agent.py
│   └── shared_tool_loop.py        # generic scoped tool_use loop helper
├── mcp_server/
│   └── mcp_server.py              # §5.2
├── fusion_engine/                 # from base plan, untouched here
└── frontend/
    ├── mobile/                    # protection + on-device config
    ├── web-user/                  # account/history/config management
    └── web-admin/                 # ops/monitoring


10. Task Breakdown for Claude Code (in order, per §0)
Scaffold backend/db/schema.sql and run migrations against Supabase.
Build backend/routes/contacts.py + config.py with the collision-check service, and write tests for the collision logic specifically (generic-word rejection, phonetic-similarity rejection).
Build backend/routes/alerts.py + status.py.
Build agents/shared_tool_loop.py — a small reusable function: takes a system prompt, a tool schema list, a tool-dispatch function, and a conversation; runs the Anthropic API tool-use loop until a final text response.
Build agents/onboarding_agent.py using the shared loop + tools from §4.1. Test the collision-warning conversation path manually.
Build services/sms_dispatch.py with the fallback template first, then wire the LLM path (agents/liaison_agent.py) on top of it. Test the fallback in isolation before testing the LLM path.
Build agents/review_agent.py — simplest agent, single completion call, no tool loop needed.
Build agents/companion_agent.py last, with a read-only-scoped backend token.
Build mcp_server/mcp_server.py wrapping the now-stable backend routes. Test locally with Claude Desktop's MCP config pointed at your stdio server before wiring OAuth.
Add OAuth gating to the MCP server once the rest of the demo is working end-to-end.
Run through the full demo script (§ below) at least twice before presenting.

11. Demo Script (final, expanded)
Onboarding Agent — live chat setup: user says "my code word is 'is dinner ready', my cancel word is 'not right now'" (deliberately close-ish) → agent flags the near-collision → user picks alternatives → agent confirms and saves.
Core detection (base plan, unchanged) — live code-word trigger → silent countdown → real SMS dispatch fires.
Contact Liaison Agent — show the two differently-worded messages the primary vs. secondary contact received for the same event, side by side.
Incident Review Agent — open alert history, show the plain-language summary next to the raw confidence chart.
MCP demo (closer) — open Claude Desktop connected to the MCP server, live-type: "what was my last alert about?" then "add my roommate as a backup contact." Say explicitly: "Claude can configure and inspect the system, but it has no tool that can fire a real alert — that authority stays with the deterministic on-device engine."

12. Open Questions to Resolve Before Building (flag these to the team, don't guess)
Which push notification provider (FCM vs OneSignal) — affects push_dispatch.py and MCP send_push tool implementation detail.
Whether codeword/cancelword should be stored plaintext or hashed — hashed is safer but makes the Onboarding Agent's collision-check-on-edit harder (can't compare phonetic similarity to a hash). Recommend plaintext for hackathon scope, flag as a hardening item for judges if asked.
Whether the MCP server ships as a hosted remote server (SSE/HTTP transport) or a local stdio server the judge runs alongside Claude Desktop — stdio is faster to demo without deployment risk, but "remote MCP server" is a stronger production story if you have time to deploy it.


Interface
User Role
Action
Description
📱 Mobile App
User
DO + CONFIGURE
Actual protection, detection, alerts, and on-device safety settings
💻 User Web App
User
MANAGE
Account, contacts, preferences, history, devices, configuration from desktop
🖥️ Admin Web App
Admin / Operator
OPERATE
System monitoring, alerts, routing, analytics, administration



PROJECT ARCHITECTURE

USER

system:
  name: "Non-Verbal Distress Detection System"

  user_side:
    description: "Interfaces used by the end user"

    mobile_app:
      type: "mobile_application"
      responsibilities:
        - "monitoring"
        - "voice_input"
        - "voice_stress_analysis"
        - "breathing_pattern_detection"
        - "silence_detection"
        - "code_word_detection"
        - "distress_detection"
        - "emergency_triggering"
        - "location_capture"
        - "notifications"

    user_web:
      type: "web_application"
      responsibilities:
        - "account_management"
        - "trusted_contact_management"
        - "code_word_management"
        - "user_preferences"
        - "sensitivity_configuration"
        - "device_management"
        - "alert_history"
        - "system_configuration"

  backend:
    name: "User Backend"
    type: "backend_service"
    responsibilities:
      - "authentication"
      - "user_profile_management"
      - "configuration_management"
      - "device_synchronization"
      - "session_management"
      - "alert_history_management"

    data_and_services:
      postgresql:
        type: "database"
        purpose:
          - "user_profiles"
          - "configurations"
          - "trusted_contacts"
          - "alert_history"
          - "sessions"

      redis:
        type: "cache_and_realtime_store"
        purpose:
          - "active_sessions"
          - "temporary_detection_state"
          - "real_time_alert_state"

      notification_service:
        type: "notification_service"
        purpose: "deliver emergency alerts to trusted contacts"

        channels:
          push:
            type: "push_notification"
            recipient: "trusted_contact"

          sms:
            type: "sms"
            recipient: "trusted_contact"

          call:
            type: "phone_call"
            recipient: "trusted_contact"

  trusted_contact:
    type: "external_recipient"
    receives:
      - "push_notifications"
      - "SMS_alerts"
      - "emergency_calls"

  data_flow:
    - from: "mobile_app"
      to: "user_backend"
      purpose: "send monitoring data, detection results, location, and emergency events"

    - from: "user_web"
      to: "user_backend"
      purpose: "manage account, contacts, configuration, devices, and alert history"

    - from: "user_backend"
      to: "postgresql"
      purpose: "store persistent user and alert data"

    - from: "user_backend"
      to: "redis"
      purpose: "manage temporary and real-time state"

    - from: "user_backend"
      to: "notification_service"
      purpose: "trigger emergency notifications"

    - from: "notification_service"
      to: "trusted_contact"
      via:
        - "push"
        - "sms"
        - "call"


ADMIN

system:
  name: "Non-Verbal Distress Detection System"

  admin_side:
    description: "Interfaces and backend services used by authorized system administrators and emergency operators"

    admin_web_app:
      type: "admin_web_application"
      purpose: "Operate, monitor, and manage the distress detection system"

      responsibilities:
        - "system_dashboard"
        - "active_alert_monitoring"
        - "alert_routing"
        - "user_management"
        - "operator_account_management"
        - "analytics"
        - "system_health_monitoring"
        - "detection_metrics"
        - "audit_log_viewing"
        - "incident_history"

      modules:
        system_dashboard:
          purpose: "Provide an overview of the current system state"

        active_alerts:
          purpose: "Display and manage currently active distress alerts"

        alert_routing:
          purpose: "Control how alerts are assigned and forwarded to operators or emergency services"

        user_management:
          purpose: "Manage registered users and their system accounts"

        operator_accounts:
          purpose: "Create and manage authorized administrator and operator accounts"

        analytics:
          purpose: "Display system usage, alert, and detection analytics"

        system_health:
          purpose: "Monitor availability and health of system components"

        detection_metrics:
          purpose: "Display distress detection performance and detection statistics"

        audit_logs:
          purpose: "Track administrative and system actions"

        incident_history:
          purpose: "View historical alerts and resolved incidents"

  admin_backend:
    name: "Admin Backend"
    type: "backend_service"
    purpose: "Provide secure administrative APIs and operational services"

    responsibilities:
      - "role_based_access_control"
      - "alert_management"
      - "alert_routing"
      - "routing_rules"
      - "analytics_processing"
      - "audit_logging"
      - "system_monitoring"

    services:
      rbac:
        name: "Role-Based Access Control"
        purpose: "Control permissions for administrators and operators"

        roles:
          - "super_admin"
          - "admin"
          - "operator"

      alert_management:
        name: "Alert Management Service"
        purpose:
          - "receive_alerts"
          - "view_alerts"
          - "acknowledge_alerts"
          - "update_alert_status"
          - "close_incidents"

      routing_engine:
        name: "Alert Routing Engine"
        purpose:
          - "evaluate_routing_rules"
          - "assign_alerts_to_operators"
          - "forward_alerts_to_emergency_services"

      analytics_engine:
        name: "Analytics Engine"
        purpose:
          - "process_detection_metrics"
          - "generate_alert_statistics"
          - "generate_system_usage_statistics"

      audit_service:
        name: "Audit Service"
        purpose:
          - "record_admin_actions"
          - "record_operator_actions"
          - "record_security_events"
          - "maintain_audit_trail"

      system_monitoring:
        name: "System Monitoring Service"
        purpose:
          - "monitor_backend_health"
          - "monitor_database_health"
          - "monitor_notification_services"
          - "monitor_queue_health"
          - "detect_service_failures"

  infrastructure:

    postgresql:
      type: "database"
      purpose:
        - "admin_accounts"
        - "roles_and_permissions"
        - "alert_records"
        - "incident_history"
        - "audit_logs"
        - "routing_rules"
        - "analytics_data"

    redis:
      type: "cache_and_realtime_store"
      purpose:
        - "active_alert_state"
        - "operator_sessions"
        - "real_time_alert_updates"
        - "temporary_routing_state"

    monitoring_logging:
      type: "monitoring_and_logging_system"
      purpose:
        - "application_logs"
        - "system_metrics"
        - "service_health"
        - "error_tracking"
        - "performance_monitoring"

  alert_processing:

    alert_queue:
      type: "message_queue"
      purpose: "Temporarily store and process incoming distress alerts"

      receives_from:
        - "user_backend"

      processed_by:
        - "admin_backend"
        - "alert_management_service"
        - "routing_engine"

    operator_dashboard:
      purpose: "Provide operators with real-time alerts requiring attention"

    routing_rules:
      purpose: "Determine where and how an alert should be routed"

      examples:
        - "assign_to_available_operator"
        - "escalate_unacknowledged_alert"
        - "route_based_on_location"
        - "route_based_on_alert_severity"

    emergency_services:
      type: "external_emergency_service"
      purpose: "Receive escalated emergency incidents when configured routing rules require escalation"

  data_flow:

    - from: "admin_web_app"
      to: "admin_backend"
      purpose: "Send administrative commands and retrieve operational data"

    - from: "admin_backend"
      to: "postgresql"
      purpose: "Store and retrieve persistent administrative, alert, incident, and audit data"

    - from: "admin_backend"
      to: "redis"
      purpose: "Manage real-time alert and operator state"

    - from: "admin_backend"
      to: "monitoring_logging"
      purpose: "Collect system logs, metrics, and health information"

    - from: "user_backend"
      to: "alert_queue"
      purpose: "Send detected distress alerts for administrative processing"

    - from: "alert_queue"
      to: "alert_management_service"
      purpose: "Process incoming alerts"

    - from: "alert_management_service"
      to: "routing_engine"
      purpose: "Determine alert destination"

    - from: "routing_engine"
      to: "operator_dashboard"
      purpose: "Route alerts to available operators"

    - from: "routing_engine"
      to: "emergency_services"
      purpose: "Escalate alerts when required"

    - from: "admin_backend"
      to: "audit_service"
      purpose: "Record administrative and operational actions"

