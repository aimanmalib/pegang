#!/usr/bin/env bash
# Heavy repository gate (runs on Depot CI, see .depot/workflows/gerbang.yml). Offline: no RPC or other network calls from tests.
# Order: lint, typecheck, offline unit tests (api + repo config/i18n/forbidden phrases), spike replay, web build, Foundry,
# then the relay tests on a local anvil chain (no network beyond localhost).
set -euo pipefail

# Git hooks export GIT_DIR and friends; tests that run git in temp folders must never see them.
while IFS= read -r v; do unset "$v"; done < <(env | sed -n 's/^\(GIT_[A-Z_]*\)=.*/\1/p')

cd "$(dirname "$0")/.."
export PEGANG_OFFLINE=1
step() { printf '\n== %s\n' "$*"; }

step lint;            pnpm lint
step typecheck;       pnpm typecheck
step "unit (api)";    pnpm --filter api test
step "unit (repo)";   pnpm test
step "spike replay";  pnpm test:spike
step "bip scripts";   pnpm test:bip
step "chain scripts"; pnpm test:chain
step "web build";     pnpm --filter web build

step foundry
command -v forge >/dev/null || { echo "forge not found" >&2; exit 1; }
(
  cd contracts
  forge build
  forge test
  if compgen -G "src/*.sol" >/dev/null || [ -n "$(find src -name '*.sol' -print -quit 2>/dev/null)" ]; then
    min=$(node -e 'console.log(require("../config/limits.json").gate.contractLineCoverageMinPct)')
    forge coverage --report lcov --report-file lcov.info --no-match-coverage '(test|script|lib)/' >/dev/null
    pct=$(awk -F: '/^SF:/{src=($2 ~ /^src\//)} src&&/^LF:/{lf+=$2} src&&/^LH:/{lh+=$2} END{if(lf==0)print 0; else printf "%.2f", 100*lh/lf}' lcov.info)
    echo "contracts/src line coverage: ${pct}% (min ${min}%)"
    awk -v p="$pct" -v m="$min" 'BEGIN{exit !(p+0 >= m+0)}' || { echo "coverage below ${min}%" >&2; exit 1; }
  else
    echo "no contracts in src/ yet: coverage check skipped"
  fi
)

# Relay (SP4a) against the mirror contracts on a local anvil chain; needs the forge build above.
step "relay on anvil"; PEGANG_MIRROR=1 PEGANG_ANVIL_PORT="${PEGANG_ANVIL_PORT:-18546}" bash scripts/anvil-local.sh -- pnpm --filter api run test:anvil

echo; echo "gerbang-ujian: PASS"
