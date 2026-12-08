#!/usr/bin/env bash
# Local chain for browser tests and manual checks: starts anvil, deploys mock B20 tokens plus the Pegang contracts
# with the mainnet deploy sequence, writes contracts/cache/local/anvil.json, optionally runs a command, then stops anvil.
#
#   scripts/anvil-local.sh                 deploy, smoke-check, stop
#   scripts/anvil-local.sh -- <command>    deploy, run <command> with PEGANG_ANVIL_RPC and PEGANG_ANVIL_JSON set, stop
#   PEGANG_MIRROR=1 scripts/anvil-local.sh  the same with the mirror contracts (Base Sepolia mode, relay tests)
#
# Uses anvil's unlocked dev accounts only (no private keys are read or printed). Port: PEGANG_ANVIL_PORT (default 18545).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.foundry/bin:$PATH"
port="${PEGANG_ANVIL_PORT:-18545}"
rpc="http://127.0.0.1:${port}"
out_dir="$root/contracts/cache/local"
out="$out_dir/anvil.json"

if ss -ltn 2>/dev/null | grep -q ":${port} "; then
  echo "port ${port} is already in use; set PEGANG_ANVIL_PORT" >&2
  exit 1
fi

mkdir -p "$out_dir"
anvil --port "$port" --chain-id 31337 --silent &
anvil_pid=$!
trap 'kill "$anvil_pid" 2>/dev/null || true; wait "$anvil_pid" 2>/dev/null || true' EXIT

for _ in $(seq 1 50); do
  cast chain-id --rpc-url "$rpc" >/dev/null 2>&1 && break
  sleep 0.2
done

accounts="$(cast rpc --rpc-url "$rpc" eth_accounts)"
acct() { node -e 'console.log(JSON.parse(process.argv[1])[Number(process.argv[2])])' "$accounts" "$1"; }
deployer="$(acct 0)"
holder="$(acct 1)"
empty="$(acct 2)"
attester="$(acct 9)"

(
  cd "$root/contracts"
  PEGANG_DEPLOYER="$deployer" PEGANG_ATTESTER="$attester" PEGANG_HOLDER="$holder" \
    PEGANG_LOCAL_OUT="cache/local/anvil.json" \
    forge script script/DeployLocal.s.sol:DeployLocal --rpc-url "$rpc" --broadcast --unlocked --sender "$deployer" -q
)

pass="$(node -e 'console.log(require(process.argv[1]).pass)' "$out")"
token="$(node -e 'console.log(require(process.argv[1]).tokens[0])' "$out")"

mirror="$(node -e 'console.log(require(process.argv[1]).mirror === true)' "$out")"
if [ "$mirror" = "true" ]; then
  # Mirror mode (PEGANG_MIRROR=1): mint() is refused; passes come only through attester grants (relay tests).
  if cast call --rpc-url "$rpc" --from "$holder" "$pass" "mint(address[])(uint256)" "[$token]" >/dev/null 2>&1; then
    echo "smoke failed: mirror pass accepted mint()" >&2
    exit 1
  fi
  echo "anvil-local: mirror contracts deployed (pass ${pass}); mint() refused; addresses in ${out#"$root"/}"
else
# Smoke: the holder can mint (simulated), a wallet without balance cannot.
cast call --rpc-url "$rpc" --from "$holder" "$pass" "mint(address[])(uint256)" "[$token]" >/dev/null
if cast call --rpc-url "$rpc" --from "$empty" "$pass" "mint(address[])(uint256)" "[$token]" >/dev/null 2>&1; then
  echo "smoke failed: wallet without balance could mint" >&2
  exit 1
fi
echo "anvil-local: deployed (pass ${pass}); holder mint simulates, empty wallet reverts; addresses in ${out#"$root"/}"
fi

if [ "${1:-}" = "--" ]; then
  shift
  PEGANG_ANVIL_RPC="$rpc" PEGANG_ANVIL_JSON="$out" "$@"
fi
