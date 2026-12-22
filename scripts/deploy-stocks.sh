#!/usr/bin/env bash
# Deploy the price log for tokenized stocks and list the stocks on the market contract. Run it
# after deploy.sh. It adds the addresses to deployments/testnet.json.
set -euo pipefail
cd "$(dirname "$0")/.."

NET=(--network testnet --config-dir keys/stellar)
WASM="${CARGO_TARGET_DIR:-target}/wasm32v1-none/release/closeline_price_log.wasm"
MARKET=$(node -p "require('./deployments/testnet.json').market")

# The poster is a wallet of its own: its key can post prices and nothing else.
if ! stellar keys address poster --config-dir keys/stellar >/dev/null 2>&1; then
  stellar keys generate poster --fund "${NET[@]}"
fi
POSTER=$(stellar keys address poster --config-dir keys/stellar)

stellar contract build --quiet --package closeline-price-log
stellar keys generate uploader --fund --overwrite "${NET[@]}" >/dev/null 2>&1
HASH=$(stellar contract upload --wasm "$WASM" --source-account uploader "${NET[@]}")
LOG=$(stellar contract deploy --wasm-hash "$HASH" --source-account uploader "${NET[@]}" -- --poster "$POSTER")
echo "Price log: $LOG"
node -e '
  const fs = require("fs"), file = "deployments/testnet.json", d = JSON.parse(fs.readFileSync(file));
  [d.priceLog, d.poster, d.priceLogWasmHash] = process.argv.slice(1);
  fs.writeFileSync(file, JSON.stringify(d, null, 2) + "\n");
' "$LOG" "$POSTER" "$HASH"

# A stock needs a price before it can be listed.
node bot/src/poster.js

# Symbol and yearly volatility in basis points, from 30 days of Kraken's hourly prices.
while read -r stock sigma; do
  echo "Listing $stock"
  stellar contract invoke --id "$MARKET" --source-account admin "${NET[@]}" -- \
    list_asset --asset "$stock" --oracle "$LOG" --ticker "$stock" --sigma_bps "$sigma" >/dev/null
done <<LIST
NVDAx 8500
TSLAx 6500
AAPLx 2600
SPYx 2000
LIST
