#!/usr/bin/env bash
# Give the house wallet about 10,000 more testnet XLM: a new faucet-funded wallet sends it its balance.
set -euo pipefail
cd "$(dirname "$0")/.."
NET=(--network testnet --config-dir keys/stellar)
stellar keys generate topup --fund --overwrite "${NET[@]}" >/dev/null 2>&1
stellar tx new payment --source-account topup --destination "$(stellar keys address house --config-dir keys/stellar)" \
  --amount 99990000000 "${NET[@]}" >/dev/null 2>&1
echo "Sent 9,999 XLM to the house wallet"
