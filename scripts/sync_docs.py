#!/usr/bin/env python3
"""
sync_docs.py — SilentSignal self-healing documentation sync
============================================================
Reads codebase state (file existence, git log, test results) and
auto-updates TODO.md and PROGRESS.md to reflect current reality.

Triggers:
  - Called by .agents/hooks.json on PostToolUse (write_to_file, run_command)
  - Called by .agents/hooks.json on Stop
  - Can be run manually: python3 scripts/sync_docs.py

The script is intentionally simple and deterministic — it does not call
any LLM. It only reflects observable codebase facts.
"""

import json
import os
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

REPO_ROOT = Path(__file__).parent.parent.resolve()
TODO_PATH = REPO_ROOT / "TODO.md"
PROGRESS_PATH = REPO_ROOT / "PROGRESS.md"

TODAY = datetime.now().strftime("%Y-%m-%d")

# ─────────────────────────────────────────────────────────────────────────────
# MODULE EXISTENCE CHECKS
# Maps each module ID → list of paths that must exist for the module to be
# considered "likely done". This is a heuristic, not a test runner.
# ─────────────────────────────────────────────────────────────────────────────

MODULE_SIGNALS: dict[str, list[str]] = {
    "M1":  ["user_backend/db/schema.sql"],
    "M2":  ["admin_backend/db/admin_schema.sql"],
    "M3":  [],   # Redis — detected by smoke-test pass, not file presence
    "M4":  [],   # Redis — same
    "M5":  ["user_backend/routes/auth.py"],
    "M6":  ["user_backend/routes/contacts.py", "user_backend/routes/config.py"],
    "M7":  ["user_backend/services/collision_check.py"],
    "M8":  ["user_backend/routes/alerts.py", "user_backend/routes/status.py"],
    "M9":  ["user_backend/services/fusion_engine.py", "fixtures/fusion_engine_cases.json"],
    "M10": ["user_backend/services/sms_dispatch.py"],  # push removed 2026-09-27 (user decision)
    "M11": ["user_backend/services/alert_queue_producer.py"],
    "M12": ["agents/onboarding_agent.py", "agents/shared_tool_loop.py"],
    "M13": ["agents/liaison_agent.py"],
    "M14": ["agents/review_agent.py"],
    # M15 Session Companion removed 2026-09-27 (user decision)
    "M16": ["mcp_server/mcp_server.py"],
    "M17": ["admin_backend/routes/auth.py", "admin_backend/services/rbac.py"],
    "M18": ["admin_backend/services/alert_queue_consumer.py"],
    "M19": ["admin_backend/routes/alerts.py"],
    "M20": ["admin_backend/services/routing_engine.py", "fixtures/routing_engine_cases.json"],
    "M21": ["admin_backend/services/analytics_rollup.py"],
    "M22": ["admin_backend/services/audit_service.py"],
    "M23": ["admin_backend/services/monitoring.py", "admin_backend/routes/health.py"],
    "M24": ["frontend/web-user/"],
    "M25": ["frontend/web-admin/"],
    "M26": ["frontend/mobile/"],
}

PHASE_MODULES: dict[str, list[str]] = {
    "A": ["M1", "M2", "M3", "M4"],
    "B": ["M5", "M6", "M7", "M8"],
    "C": ["M9", "M10", "M11"],
    "D": ["M12", "M13", "M14"],
    "E": ["M16"],
    "F": ["M17", "M18", "M19", "M20", "M21", "M22", "M23"],
    "G": ["M24", "M25", "M26"],
}


def module_exists(module_id: str) -> bool:
    """Return True if all required paths for a module exist on disk."""
    paths = MODULE_SIGNALS.get(module_id, [])
    if not paths:
        return False  # Redis modules need manual confirmation
    return all((REPO_ROOT / p).exists() for p in paths)


def phase_complete(phase: str) -> bool:
    """Return True if all modules in the phase have their files in place."""
    return all(module_exists(m) for m in PHASE_MODULES[phase])


def get_git_log_summary() -> str:
    """Return the last 5 commit messages, one per line."""
    try:
        result = subprocess.run(
            ["git", "log", "--oneline", "-5"],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
        )
        return result.stdout.strip()
    except Exception:
        return ""


def read_file(path: Path) -> str:
    if path.exists():
        return path.read_text(encoding="utf-8")
    return ""


def write_file(path: Path, content: str) -> None:
    path.write_text(content, encoding="utf-8")


# ─────────────────────────────────────────────────────────────────────────────
# TODO.md SYNC
# Auto-checks items whose file-based completion signals are all present.
# Never un-checks an item that was manually checked.
# ─────────────────────────────────────────────────────────────────────────────

# Keys follow TODO.md numbering. Items that need live/manual verification
# (C.6 real SMS, D.2/D.5/D.6 real LLM, E.4 Claude Desktop, E.5 OAuth sessions)
# are deliberately absent: file presence can't prove them.
TODO_MODULE_MAP: dict[str, str] = {
    "A.1": "M1", "A.2": "M1",
    "A.3": "M2", "A.4": "M2",
    "B.1": "M5", "B.2": "M5", "B.3": "M5",
    "B.4": "M6", "B.5": "M7", "B.6": "M6", "B.7": "M6", "B.8": "M8", "B.9": "M8",
    "C.1": "M9", "C.2": "M9", "C.3": "M9",
    "C.4": "M10", "C.5": "M10", "C.7": "M10",
    "C.8": "M11", "C.9": "M11",
    "D.1": "M12",
    "D.3": "M13", "D.4": "M13",
    "E.1": "M16", "E.2": "M16", "E.3": "M16",
    "F.1": "M17",
    "F.2": "M18",
    "F.3": "M19",
    "F.4": "M20", "F.5": "M20",
    "F.6": "M21",
    "F.7": "M22",
    "F.8": "M23",
    "G.1": "M24", "G.2": "M24", "G.3": "M24", "G.4": "M24", "G.5": "M24",
    "G.6": "M25", "G.7": "M25", "G.8": "M25", "G.9": "M25", "G.10": "M25",
    "G.11": "M26", "G.12": "M26", "G.13": "M26", "G.14": "M26",
}


def sync_todo(content: str) -> tuple[str, list[str]]:
    """
    Scan TODO.md lines. If a task ID maps to a module whose files all exist
    AND the task is currently unchecked, mark it checked.
    Returns (updated_content, list_of_auto_checked_items).
    """
    lines = content.splitlines()
    updated = []
    auto_checked = []

    for line in lines:
        # Match unchecked items: `- [ ] **X.Y** — ...`
        match = re.match(r"^(- \[ \] \*\*)([A-Z]\.\d+)(\*\*.*)$", line)
        if match:
            task_id = match.group(2)
            module_id = TODO_MODULE_MAP.get(task_id)
            if module_id and module_exists(module_id):
                line = f"- [x] **{task_id}{match.group(3)}"
                auto_checked.append(task_id)
        updated.append(line)

    return "\n".join(updated), auto_checked


# ─────────────────────────────────────────────────────────────────────────────
# PROGRESS.md SYNC
# Updates the Phase Overview table and phase status lines based on module
# existence signals.
# ─────────────────────────────────────────────────────────────────────────────

PHASE_NAMES = {
    "A": "Foundations",
    "B": "User Backend Core",
    "C": "Detection + Dispatch",
    "D": "AI Agents",
    "E": "MCP Server",
    "F": "Admin Backend",
    "G": "Frontends",
}

PHASE_AGENTS = {
    "A": "AGENT-FOUNDATIONS",
    "B": "AGENT-USER-BACKEND",
    "C": "AGENT-DETECTION",
    "D": "AGENT-AI-LAYER",
    "E": "AGENT-MCP",
    "F": "AGENT-ADMIN-BACKEND",
    "G": "AGENT-FRONTEND",
}


def compute_phase_status(phase: str) -> str:
    # Never returns ✅ DONE: only a passed checkpoint (recorded manually) makes a phase done.
    modules = PHASE_MODULES[phase]
    completed = sum(1 for m in modules if module_exists(m))
    if completed == 0:
        return "⬜ NOT STARTED"
    elif completed == len(modules):
        return "🔄 IN PROGRESS (all module files present — checkpoint pending)"
    else:
        return f"🔄 IN PROGRESS ({completed}/{len(modules)} modules)"


def manually_done_phases(content: str) -> set[str]:
    """Phases whose Overview row is already ✅ DONE (set by an agent after its checkpoint passed)."""
    return set(re.findall(r"^\| ([A-G]) \|[^\n]*\| ✅ DONE \|", content, re.MULTILINE))


def sync_progress(content: str) -> tuple[str, list[str]]:
    """
    Rebuild the Phase Overview table and update each Phase's status header
    based on module file presence.
    Returns (updated_content, list_of_changes).
    """
    changes = []
    done = manually_done_phases(content)

    # Rebuild the Phase Overview table
    new_table_lines = [
        "| Phase | Name | Modules | Status | Agent |",
        "|-------|------|---------|--------|-------|",
    ]
    for phase, modules in PHASE_MODULES.items():
        status = "✅ DONE" if phase in done else compute_phase_status(phase)
        module_range = f"M{modules[0][1:]}–M{modules[-1][1:]}" if len(modules) > 1 else modules[0]
        new_table_lines.append(
            f"| {phase} | {PHASE_NAMES[phase]} | {module_range} | {status} | {PHASE_AGENTS[phase]} |"
        )

    # Replace the existing table in content
    table_pattern = re.compile(
        r"\| Phase \| Name \|.*?\n(\|[-|]+\|\n)?(\|.*\|\n)+",
        re.MULTILINE,
    )
    new_table = "\n".join(new_table_lines) + "\n"
    updated = table_pattern.sub(new_table, content, count=1)
    if updated != content:
        changes.append("Refreshed Phase Overview table")

    # Update per-phase status headers
    for phase in PHASE_MODULES:
        if phase in done:
            continue
        status = compute_phase_status(phase)
        # Match "**Status:** ⬜ NOT STARTED" style lines
        phase_status_pattern = re.compile(
            rf"(\*\*Status:\*\* )([^\n]+)(\n\*\*Agent:\*\* {re.escape(PHASE_AGENTS[phase])})",
        )
        replacement = rf"\g<1>{status}\g<3>"
        new_updated, n = phase_status_pattern.subn(replacement, updated)
        if n:
            updated = new_updated

    # Append a sync log entry at end of file if anything changed
    if changes:
        timestamp = datetime.now().strftime("%Y-%m-%d %H:%M")
        log_entry = f"\n> 🤖 Auto-synced by sync_docs.py at {timestamp}: {'; '.join(changes)}"
        # Avoid duplicating log entries from same minute
        if log_entry.strip() not in updated:
            updated = updated.rstrip() + "\n" + log_entry + "\n"

    return updated, changes


# ─────────────────────────────────────────────────────────────────────────────
# HOOK INPUT HANDLING
# When called by hooks.json, stdin contains a JSON payload.
# We ignore the payload content and just run the sync — the hook fires
# on write_to_file and run_command, so we recheck after every file edit
# or command execution.
# ─────────────────────────────────────────────────────────────────────────────

def handle_hook_input():
    """Read stdin JSON (from hook), output correct hook response."""
    try:
        raw = sys.stdin.read()
        _ = json.loads(raw) if raw.strip() else {}
    except Exception:
        pass
    # Output a valid PostToolUse / Stop response
    print(json.dumps({}))


def main():
    is_hook = not sys.stdin.isatty()  # hooks pipe JSON via stdin

    # Run sync
    todo_content = read_file(TODO_PATH)
    progress_content = read_file(PROGRESS_PATH)

    updated_todo, auto_checked = sync_todo(todo_content)
    updated_progress, progress_changes = sync_progress(progress_content)

    changed = False

    if updated_todo != todo_content:
        write_file(TODO_PATH, updated_todo)
        changed = True
        if not is_hook:
            print(f"[sync_docs] TODO.md: auto-checked {auto_checked}")

    if updated_progress != progress_content:
        write_file(PROGRESS_PATH, updated_progress)
        changed = True
        if not is_hook:
            print(f"[sync_docs] PROGRESS.md: {progress_changes}")

    if not changed and not is_hook:
        print("[sync_docs] No changes — docs are already in sync with codebase.")

    if is_hook:
        handle_hook_input()


if __name__ == "__main__":
    main()
