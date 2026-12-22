#!/usr/bin/env bash
# Build and deploy Closeline to Stellar testnet: the test dollar, the market contract and its
# assets. Writes the addresses to deployments/testnet.json, which the app and the bot read.
#
# Needs the Stellar CLI (30.0.1) and Rust with the wasm32v1-none target. Test keys are made on
# first use in keys/ (git-ignored) and funded by Stellar's faucet, Friendbot.
set -euo pipefail
cd "$(dirname "$0")/.."

NET=(--network testnet --config-dir keys/stellar)
WASM="${CARGO_TARGET_DIR:-target}/wasm32v1-none/release"
# Reflector's public testnet oracles: https://developers.stellar.org/docs/data/oracles/oracle-providers
CRYPTO=CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63
FIAT=CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W

mkdir -p keys deployments && chmod 700 keys
for key in admin house; do
  if ! stellar keys address "$key" --config-dir keys/stellar >/dev/null 2>&1; then
    stellar keys generate "$key" --fund "${NET[@]}"
  fi
done
ADMIN=$(stellar keys address admin --config-dir keys/stellar)
HOUSE=$(stellar keys address house --config-dir keys/stellar)

echo "Building"
stellar contract build --quiet

# Uploading code is the expensive part on testnet: 6,000 to 7,000 XLM, because rent there is high
# while its stored state is over target. A new Friendbot-funded wallet pays for each upload.
echo "Uploading"
stellar keys generate uploader --fund --overwrite "${NET[@]}" >/dev/null 2>&1
DOLLAR_HASH=$(stellar contract upload --wasm "$WASM/closeline_test_dollar.wasm" --source-account uploader "${NET[@]}")
MARKET_HASH=$(stellar contract upload --wasm "$WASM/closeline_market.wasm" --source-account uploader "${NET[@]}")

echo "Deploying the test dollar"
DOLLAR=$(stellar contract deploy --wasm-hash "$DOLLAR_HASH" --source-account admin "${NET[@]}" -- --admin "$ADMIN")
echo "  $DOLLAR"
echo "Deploying the market contract"
MARKET=$(stellar contract deploy --wasm-hash "$MARKET_HASH" --source-account admin "${NET[@]}" -- --admin "$ADMIN" --token "$DOLLAR")
echo "  $MARKET"

# Symbol, oracle, ticker, yearly volatility in basis points.
while read -r asset oracle ticker sigma; do
  echo "Listing $asset"
  stellar contract invoke --id "$MARKET" --source-account admin "${NET[@]}" -- \
    list_asset --asset "$asset" --oracle "$oracle" --ticker "$ticker" --sigma_bps "$sigma" >/dev/null
done <<LIST
BTC $CRYPTO BTC 4500
ETH $CRYPTO ETH 7000
SOL $CRYPTO SOL 7500
XLM $CRYPTO XLM 8000
EUR $FIAT EUR 700
GOLD $FIAT XAU 1800
LIST

echo "Minting \$50,000 of test dollars to the house wallet"
stellar contract invoke --id "$DOLLAR" --source-account admin "${NET[@]}" -- \
  mint --to "$HOUSE" --amount 500000000000 >/dev/null

cat > deployments/testnet.json <<JSON
{
  "network": "testnet",
  "rpcUrl": "https://soroban-testnet.stellar.org",
  "networkPassphrase": "Test SDF Network ; September 2015",
  "market": "$MARKET",
  "dollar": "$DOLLAR",
  "admin": "$ADMIN",
  "house": "$HOUSE",
  "marketWasmHash": "$MARKET_HASH",
  "deployedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON
cat deployments/testnet.json
