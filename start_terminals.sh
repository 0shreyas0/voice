#!/usr/bin/env bash
# Entry point wrapper to launch all servers in separate terminals
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec "${SCRIPT_DIR}/scripts/start_terminals.sh" "$@"
