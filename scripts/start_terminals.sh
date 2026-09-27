#!/usr/bin/env bash
# ==============================================================================
# SilentSignal — Server Terminals Launcher for Antigravity IDE / macOS
# ==============================================================================
# This script sets up and launches separate dedicated terminals for all
# 6 SilentSignal services inside Antigravity IDE (or standalone macOS terminals).
# ==============================================================================

set -euo pipefail

# Workspace root
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

cd "${ROOT_DIR}"

# ANSI Colors
BOLD='\033[1m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${BOLD}${CYAN}======================================================${NC}"
echo -e "${BOLD}${CYAN}   SilentSignal — Multi-Server Terminal Launcher      ${NC}"
echo -e "${BOLD}${CYAN}======================================================${NC}"

# ------------------------------------------------------------------------------
# 1. Check & Prepare Python Environment (.venv)
# ------------------------------------------------------------------------------
echo -e "\n${BOLD}[1/4] Checking Python Environment...${NC}"

if [ ! -d "${ROOT_DIR}/.venv" ]; then
    echo -e "${YELLOW}Notice: .venv not found. Creating virtual environment...${NC}"
    python3 -m venv "${ROOT_DIR}/.venv"
    echo -e "${GREEN}✓ Created .venv${NC}"
    echo -e "Installing dependencies from requirements.txt..."
    "${ROOT_DIR}/.venv/bin/pip" install --upgrade pip
    "${ROOT_DIR}/.venv/bin/pip" install -r "${ROOT_DIR}/requirements.txt"
    echo -e "${GREEN}✓ Dependencies installed successfully in .venv${NC}"
else
    echo -e "${GREEN}✓ .venv virtual environment detected.${NC}"
fi

# ------------------------------------------------------------------------------
# 2. Check Docker & Data Stores
# ------------------------------------------------------------------------------
echo -e "\n${BOLD}[2/4] Checking Docker Data Stores (Postgres & Redis)...${NC}"
if command -v docker >/dev/null 2>&1; then
    if docker info >/dev/null 2>&1; then
        echo -e "Starting Postgres (5442, 5443) & Redis (6389, 6390)..."
        docker compose up -d --wait || true
        echo -e "${GREEN}✓ Data stores ready.${NC}"
    else
        echo -e "${YELLOW}⚠ Docker daemon is not currently running.${NC}"
        echo -e "  (Start Docker Desktop to enable PostgreSQL & Redis data stores)${NC}"
    fi
else
    echo -e "${YELLOW}⚠ Docker CLI not found. Skipping docker compose.${NC}"
fi

# ------------------------------------------------------------------------------
# 3. Ensure Frontend Dependencies
# ------------------------------------------------------------------------------
echo -e "\n${BOLD}[3/4] Verifying Frontend Dependencies...${NC}"

for frontend_dir in "frontend/web-user" "frontend/web-admin" "frontend/mobile"; do
    if [ ! -d "${ROOT_DIR}/${frontend_dir}/node_modules" ]; then
        echo -e "Installing npm packages for ${frontend_dir}..."
        (cd "${ROOT_DIR}/${frontend_dir}" && npm install)
    else
        echo -e "${GREEN}✓ ${frontend_dir} dependencies present.${NC}"
    fi
done

# ------------------------------------------------------------------------------
# 4. Ensure Antigravity / VS Code Tasks Configuration
# ------------------------------------------------------------------------------
echo -e "\n${BOLD}[4/4] Configuring Antigravity IDE Task Terminals...${NC}"

mkdir -p "${ROOT_DIR}/.vscode"

cat << 'EOF' > "${ROOT_DIR}/.vscode/tasks.json"
{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "SilentSignal: Start All Servers",
      "dependsOn": [
        "User Backend (:8000)",
        "Admin Backend (:8001)",
        "Agents Service (:8002)",
        "User Web App (:5173)",
        "Admin Web App (:5174)",
        "Mobile App (:8081)"
      ],
      "dependsOrder": "parallel",
      "group": {
        "kind": "build",
        "isDefault": true
      },
      "runOptions": {
        "runOn": "folderOpen"
      },
      "problemMatcher": []
    },
    {
      "label": "User Backend (:8000)",
      "type": "shell",
      "command": "if [ -f .venv/bin/activate ]; then source .venv/bin/activate; fi; python3 -m uvicorn user_backend.main:app --host 0.0.0.0 --port 8000 --reload",
      "options": {
        "cwd": "${workspaceFolder}"
      },
      "presentation": {
        "reveal": "always",
        "panel": "dedicated",
        "focus": false,
        "clear": false
      },
      "isBackground": true,
      "problemMatcher": []
    },
    {
      "label": "Admin Backend (:8001)",
      "type": "shell",
      "command": "if [ -f .venv/bin/activate ]; then source .venv/bin/activate; fi; python3 -m uvicorn admin_backend.main:app --host 0.0.0.0 --port 8001 --reload",
      "options": {
        "cwd": "${workspaceFolder}"
      },
      "presentation": {
        "reveal": "always",
        "panel": "dedicated",
        "focus": false,
        "clear": false
      },
      "isBackground": true,
      "problemMatcher": []
    },
    {
      "label": "Agents Service (:8002)",
      "type": "shell",
      "command": "if [ -f .venv/bin/activate ]; then source .venv/bin/activate; fi; python3 -m uvicorn agents.server:app --host 0.0.0.0 --port 8002 --reload",
      "options": {
        "cwd": "${workspaceFolder}"
      },
      "presentation": {
        "reveal": "always",
        "panel": "dedicated",
        "focus": false,
        "clear": false
      },
      "isBackground": true,
      "problemMatcher": []
    },
    {
      "label": "User Web App (:5173)",
      "type": "shell",
      "command": "if [ ! -d node_modules ]; then npm install; fi; npm run dev",
      "options": {
        "cwd": "${workspaceFolder}/frontend/web-user"
      },
      "presentation": {
        "reveal": "always",
        "panel": "dedicated",
        "focus": false,
        "clear": false
      },
      "isBackground": true,
      "problemMatcher": []
    },
    {
      "label": "Admin Web App (:5174)",
      "type": "shell",
      "command": "if [ ! -d node_modules ]; then npm install; fi; npm run dev",
      "options": {
        "cwd": "${workspaceFolder}/frontend/web-admin"
      },
      "presentation": {
        "reveal": "always",
        "panel": "dedicated",
        "focus": false,
        "clear": false
      },
      "isBackground": true,
      "problemMatcher": []
    },
    {
      "label": "Mobile App (:8081)",
      "type": "shell",
      "command": "if [ ! -d node_modules ]; then npm install; fi; npx expo start --web",
      "options": {
        "cwd": "${workspaceFolder}/frontend/mobile"
      },
      "presentation": {
        "reveal": "always",
        "panel": "dedicated",
        "focus": false,
        "clear": false
      },
      "isBackground": true,
      "problemMatcher": []
    }
  ]
}
EOF

cat << 'EOF' > "${ROOT_DIR}/.vscode/settings.json"
{
  "task.allowAutomaticTasks": "on",
  "terminal.integrated.tabs.enabled": true,
  "terminal.integrated.defaultLocation": "view"
}
EOF

echo -e "${GREEN}✓ .vscode/tasks.json and .vscode/settings.json configured.${NC}"

# ------------------------------------------------------------------------------
# Launch Mode Handling
# ------------------------------------------------------------------------------
MODE="${1:-antigravity}"

if [ "${MODE}" = "--terminal" ] || [ "${MODE}" = "-t" ]; then
    echo -e "\n${BOLD}Opening separate tabs in macOS Terminal.app...${NC}"
    osascript << APPLESCRIPT
tell application "Terminal"
    activate
    do script "cd \"${ROOT_DIR}\" && if [ -f .venv/bin/activate ]; then source .venv/bin/activate; fi; echo -ne \"\\\\033]0;User Backend :8000\\\\007\"; python3 -m uvicorn user_backend.main:app --port 8000 --reload"
    
    tell application "System Events" to tell process "Terminal" to keystroke "t" using command down
    delay 0.3
    do script "cd \"${ROOT_DIR}\" && if [ -f .venv/bin/activate ]; then source .venv/bin/activate; fi; echo -ne \"\\\\033]0;Admin Backend :8001\\\\007\"; python3 -m uvicorn admin_backend.main:app --port 8001 --reload" in selected tab of front window

    tell application "System Events" to tell process "Terminal" to keystroke "t" using command down
    delay 0.3
    do script "cd \"${ROOT_DIR}\" && if [ -f .venv/bin/activate ]; then source .venv/bin/activate; fi; echo -ne \"\\\\033]0;Agents Service :8002\\\\007\"; python3 -m uvicorn agents.server:app --port 8002 --reload" in selected tab of front window

    tell application "System Events" to tell process "Terminal" to keystroke "t" using command down
    delay 0.3
    do script "cd \"${ROOT_DIR}/frontend/web-user\" && echo -ne \"\\\\033]0;Web User :5173\\\\007\"; npm run dev" in selected tab of front window

    tell application "System Events" to tell process "Terminal" to keystroke "t" using command down
    delay 0.3
    do script "cd \"${ROOT_DIR}/frontend/web-admin\" && echo -ne \"\\\\033]0;Web Admin :5174\\\\007\"; npm run dev" in selected tab of front window

    tell application "System Events" to tell process "Terminal" to keystroke "t" using command down
    delay 0.3
    do script "cd \"${ROOT_DIR}/frontend/mobile\" && echo -ne \"\\\\033]0;Mobile App :8081\\\\007\"; npx expo start --web" in selected tab of front window
end tell
APPLESCRIPT
    echo -e "${GREEN}✓ All 6 server terminal tabs launched in Terminal.app${NC}"

else
    # Antigravity IDE mode (default)
    echo -e "\n${BOLD}${GREEN}======================================================${NC}"
    echo -e "${BOLD}${GREEN} Antigravity Task Terminals Configured & Ready!       ${NC}"
    echo -e "${BOLD}${GREEN}======================================================${NC}"
    echo -e "\n${BOLD}The following 6 dedicated server terminals are configured:${NC}"
    echo -e "  1. ${CYAN}User Backend${NC}    → http://localhost:8000  (FastAPI)"
    echo -e "  2. ${CYAN}Admin Backend${NC}   → http://localhost:8001  (FastAPI)"
    echo -e "  3. ${CYAN}Agents Service${NC}  → http://localhost:8002  (FastAPI)"
    echo -e "  4. ${CYAN}User Web App${NC}    → http://localhost:5173  (Next.js + React)"
    echo -e "  5. ${CYAN}Admin Web App${NC}   → http://localhost:5174  (Next.js + React)"
    echo -e "  6. ${CYAN}Mobile App${NC}      → http://localhost:8081  (Expo Web)"
    echo -e "\n${BOLD}How to trigger all terminals in Antigravity IDE:${NC}"
    echo -e "  • ${YELLOW}Option A (Quick):${NC} Press ${BOLD}Cmd + Shift + B${NC} (Runs the default 'Start All Servers' task)"
    echo -e "  • ${YELLOW}Option B:${NC} Press ${BOLD}Cmd + Shift + P${NC} → Type ${BOLD}Tasks: Run Task${NC} → Select ${BOLD}SilentSignal: Start All Servers${NC}"
    echo -e "  • ${YELLOW}Option C:${NC} Re-open workspace (${BOLD}antigravity .${NC}) — starts automatically."
    echo -e "\n${BLUE}Each service will run in its own dedicated, named tab in the bottom Terminal panel.${NC}\n"

    # If antigravity CLI is available and user wants to ensure workspace is focused:
    if command -v antigravity >/dev/null 2>&1; then
        antigravity --reuse-window "${ROOT_DIR}" >/dev/null 2>&1 || true
    fi
fi
