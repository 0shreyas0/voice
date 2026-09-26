# SilentSignal — Doc Hygiene Rule
> Always active. Applies to every agent session in this repository.

## After completing any task that creates or modifies source files:

1. **Run the sync script** to auto-update TODO.md and PROGRESS.md:
   ```
   python3 scripts/sync_docs.py
   ```
   This is also triggered automatically by hooks, but run it manually
   if you want to see changes immediately.

2. **Manually update PROGRESS.md** for anything the script cannot infer from
   file existence alone — specifically:
   - Phase checkpoint pass/fail results
   - Test results (the script checks file presence, not test passage)
   - Blocker entries
   - Open question decisions (OQ-1 through OQ-5)

3. **Check the item off in TODO.md** for any sub-step you complete.
   The script auto-checks items whose module files exist, but it cannot
   auto-check items that require test passage (checkpoints, smoke-tests).

## What sync_docs.py does automatically

- Scans `user_backend/`, `admin_backend/`, `agents/`, `mcp_server/`,
  `frontend/`, and `fixtures/` for module file presence
- Marks TODO items as `[x]` when their associated module files exist on disk
- Updates the Phase Overview table in PROGRESS.md (⬜ / 🔄 / ✅)
- Appends a timestamped sync log entry to PROGRESS.md

## What sync_docs.py does NOT do

- It does not run tests — test results must be logged manually
- It does not mark checkpoints as passed — agents must do that
- It does not resolve open questions — those require human/agent decisions
- It does not edit AGENTS.md or MASTER_PROMPT.md (those are frozen)
- It does not un-check an item that was manually checked

## AGENTS.md and MASTER_PROMPT.md are read-only

Never modify `AGENTS.md` or `MASTER_PROMPT.md` during a build session.
If a module's "Done" criteria needs to change, flag it in PROGRESS.md → Blockers and stop.
