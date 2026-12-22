#!/usr/bin/env bash
# Keep the deployed contracts alive on testnet for at least DAYS more days (default 14).
# Anyone can run this: renewing needs no permission, only XLM. Each step is paid by a new
# Friendbot-funded wallet, because a week of the market's code costs most of one wallet's XLM.
set -euo pipefail
cd "$(dirname "$0")/.."
DAYS="${1:-14}"
NET=(--network testnet --config-dir keys/stellar)
field() { node -p "require('./deployments/testnet.json').$1"; }
mkdir -p keys && chmod 700 keys

extend() { # name, days, then what to extend
  local name=$1 days=$2; shift 2
  stellar keys generate renewer --fund --overwrite "${NET[@]}" >/dev/null 2>&1
  stellar contract extend "$@" --ledgers-to-extend $((days * 17280)) --durability persistent \
    --source-account renewer "${NET[@]}" >/dev/null 2>&1 || { echo "Couldn't renew $name for $days days" >&2; return 1; }
  echo "$name: good for $days days"
}

DOLLAR_HASH=$(stellar contract info hash --contract-id "$(field dollar)" "${NET[@]}" 2>/dev/null || true)
# The big one goes a week at a time so each wallet can afford its share.
for ((d = 14; d < DAYS + 7; d += 7)); do
  extend "market code" $((d < DAYS ? d : DAYS)) --wasm-hash "$(field marketWasmHash)"
done
extend "market contract" "$DAYS" --contract-id "$(field market)"
extend "dollar contract" "$DAYS" --contract-id "$(field dollar)"
[ -z "$DOLLAR_HASH" ] || extend "dollar code" "$DAYS" --wasm-hash "$DOLLAR_HASH"
if [ "$(field priceLog)" != undefined ]; then
  extend "price log" "$DAYS" --contract-id "$(field priceLog)"
  extend "price log code" "$DAYS" --wasm-hash "$(field priceLogWasmHash)"
fi
