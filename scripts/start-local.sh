#!/usr/bin/env bash
# Run Pegang on your own machine from a fresh clone: install, build, then start the agent and the web/API process together.
# Needs Node 22 with corepack (pnpm runs through corepack) and internet access to public Base RPC endpoints.
# Usage: bash scripts/start-local.sh            (then open http://127.0.0.1:8080)
#        PORT=3000 bash scripts/start-local.sh  (another port)
# Data goes to ./data (the engine database the agent writes, read-only for the API). Ctrl-C stops both processes.
set -euo pipefail
cd "$(dirname "$0")/.."

major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
[ "$major" -ge 22 ] || { echo "start-local: Node 22 or newer is required (found: $(node -v 2>/dev/null || echo none))" >&2; exit 1; }

pnpm() { corepack pnpm "$@"; }
pnpm install --frozen-lockfile
pnpm --filter web build
pnpm --filter api build

export PEGANG_CONFIG_DIR="$PWD/config" PEGANG_DATA_DIR="${PEGANG_DATA_DIR:-$PWD/data}" PEGANG_WEB_DIST="$PWD/apps/web/dist"
export PORT="${PORT:-8080}" HOST="${HOST:-127.0.0.1}"

node apps/api/dist/bin/agent.js &
agent=$!
node apps/api/dist/bin/api.js &
api=$!
trap 'kill "$agent" "$api" 2>/dev/null || true; wait 2>/dev/null || true' EXIT INT TERM
echo "start-local: agent pid $agent, web and API pid $api; open http://$HOST:$PORT once /api/health answers"
wait -n "$agent" "$api"
