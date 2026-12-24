# Brolly on Stellar

[![Brolly: Will XLM close above your line? A price chart with 84 possible futures, split by a line.](app/public/cover.jpg)](https://biggamer123.github.io/brolly/)

**Cover for what you hold, priced as a simple question.** "Will XLM end Friday at or above $0.105?" A YES ticket pays $1 if it does, a NO ticket pays $1 if it doesn't. You can't lose more than you pay, there's no margin, and nobody can liquidate you.

"Brolly" is British for umbrella: small, cheap cover for a bad day.

The contract does the jobs a trusted operator usually does. It sets each market's opening chance from an on-chain oracle, keeps the pool's price in line with that oracle, and settles from the oracle's own price history. Nobody types in a result. Tokenized stocks are the one exception: [our bot posts those prices](#tokenized-stocks), and anyone can check them.

**Try it: [biggamer123.github.io/brolly](https://biggamer123.github.io/brolly/)** · **[Watch the demo](https://youtu.be/b4kmPq5eddE)** (1:47)

> Stellar **testnet** only, with test money. Not audited.

## How to run

Open the [live app](https://biggamer123.github.io/brolly/), or run it yourself. You need Node 22.12 or newer. Nothing else: no wallet extension, no keys, no `.env`.

```bash
git clone https://github.com/biggamer123/brolly && cd brolly && npm start
```

Then open http://localhost:5173. Either way, the app makes a throwaway testnet wallet in your browser, funds it from Stellar's faucet and gives it $100 of test dollars. That takes about 10 seconds.

Prefer a terminal? This makes a new wallet and does one real buy and sell on testnet, printing the transaction links:

```bash
npm install && npm run demo
```

## Two-minute tour

It opens on a wet window, and an umbrella pops open into the first page (scroll or press **Skip** to go straight in). That page explains the idea. Drag the line through the ways XLM could go by tomorrow and watch the chance change. Scroll to spin a ticket through Yes, No, selling and cover, follow one from start to finish, try one at live prices, and see what cover would do for $500 of XLM. The last screen flies you through a letter into the app. It has four tabs, each with its own link, such as [`#protect`](https://biggamer123.github.io/brolly/#protect):

1. **Protect.** Say what you hold, pick a level under today's price, and buy cover sized to the loss.
2. **Markets.** Buy YES or NO on Bitcoin, Ethereum, Solana, XLM, the euro, gold, or tokenized Nvidia, Tesla, Apple and S&P 500. Sell back any time before trading ends.
3. **Launch.** Open your own market. You choose the asset, level and deadline. The contract chooses the price.
4. **Receipts.** See the exact oracle prices each result came from. **Check** redoes the settlement in your browser and compares every price with Reflector's own history. Reflector keeps about 21 hours, so for older results it can only redo the maths, and says so.

## Who it's for

People who hold a volatile asset and want to be paid if it drops this week, without an options account, margin or a liquidation price. A freelancer paid in XLM who has rent due on Friday is the person we had in mind.

Traders and pool creators are the other side of that. A creator puts up the pool and earns the 2% fee on every trade, and can end up with more or less than they put in.

## Live on testnet

| | |
|---|---|
| Market contract | [`CBMLGVRMYSQWPBTCKMGB6Z5QB5VZUEUGU6B3BE7RMBA3JNYOWCPFRCDS`](https://stellar.expert/explorer/testnet/contract/CBMLGVRMYSQWPBTCKMGB6Z5QB5VZUEUGU6B3BE7RMBA3JNYOWCPFRCDS) |
| Test dollar | [`CDRL3HVNA76BLUDP7L26SP5VTAOFEYUVT26WJESNR7HGZIPBX3LQQUQR`](https://stellar.expert/explorer/testnet/contract/CDRL3HVNA76BLUDP7L26SP5VTAOFEYUVT26WJESNR7HGZIPBX3LQQUQR) |
| Price log for stocks | [`CAALGARVAXGKGF2U72LUFWR4P42O7RVPDLDY4N72MH6IAP7IVLG43PGF`](https://stellar.expert/explorer/testnet/contract/CAALGARVAXGKGF2U72LUFWR4P42O7RVPDLDY4N72MH6IAP7IVLG43PGF) |
| Market contract code (SHA-256) | `a8cfadadf3c82e293ae6f048d9f61ad9e1c4a44f00669945f13c75aec1bbef8a`, built from [commit `1c8728f`](https://github.com/biggamer123/brolly/tree/1c8728f). Renaming the packages since then changes the hash, not the logic. |
| Oracles | Reflector [crypto](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) and [fiat](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |

Market #1, start to finish on December 22, 2026. "Bitcoin at or above $45,180 at 14:00 UTC?"

| Step | Who | Transaction |
|---|---|---|
| Opened with a $100 pool | our bot's wallet | [`826da023…`](https://stellar.expert/explorer/testnet/tx/826da0235aa29965caf29109b6c2f956a05319868eaaae4d240f0dff432e25cb) |
| Bought $10 of YES | a test trader | [`6cd17734…`](https://stellar.expert/explorer/testnet/tx/6cd17734f3621bb6d1f8bf8e87bb8adbaa93565d1adfec5b3e384e5b76bc3f8f) |
| Settled NO: three prices averaging $45,101.22 | a different wallet, from the app | [`3d824a4e…`](https://stellar.expert/explorer/testnet/tx/3d824a4edd592f2041196ac201ef35577ed31dccb38bd70a87c596ddf57d5406) |
| Collected $10.16 on 10.16 NO tickets | that wallet | [`473270a5…`](https://stellar.expert/explorer/testnet/tx/473270a50026ba582d2052f66351a03f9fe03cb85ca89179ab8044fdcb9985eb) |

Market #60, a tokenized stock, settled by the bot the same day. "Nvidia at or above $134.95 at 20:50 UTC?"

| Step | Transaction |
|---|---|
| Opened with a $50 pool | [`b517d0fa…`](https://stellar.expert/explorer/testnet/tx/b517d0fae59cb89d41fe715aca8ca6d2dc1531d21ee59e49ea0cb1abfcf59a9f) |
| Settled YES: three prices averaging $135.01, all matching Kraken's record | [`8d7534d1…`](https://stellar.expert/explorer/testnet/tx/8d7534d1aef6d94c381568583dab6476d1a9ed26bbf5a66279e7fe58eabb5c93) |
| Paid $8.73 to a test trader who had spent $5 | [`b2326fda…`](https://stellar.expert/explorer/testnet/tx/b2326fda3784e2b7b94a1e41dac6069227deb386c4524f210477d9d6e8d2e6e2) |

All of these wallets are ours. Nobody outside the project has used it yet.

## How it works

```mermaid
flowchart LR
  T[Trader] -- buy, sell, claim --> C
  M[Market creator] -- open + seed --> C
  A[Anyone] -- settle --> C
  C[Brolly contract] -- lastprice, price at time --> R[Reflector oracle]
  C -- holds and pays --> D[Dollar token]
```

**Every ticket is backed.** One dollar mints one YES and one NO, and exactly one of them pays $1. The contract always holds the dollars for every ticket that can win. The pool can't promise more than it has.

**The price comes from a pm-AMM.** This is the [market maker Paradigm published](https://www.paradigm.xyz/2024/11/pm-amm) for outcome tokens, which spreads the pool's losses evenly over a market's life. Soroban has no floating point, so [`contracts/pmamm`](contracts/pmamm/src) does the normal distribution, its inverse, logs, roots and the curve in integers. The tests compare it with high-precision reference values.

**A stale pool corrects itself.** Usually when the real price moves, the first trader to notice takes the pool's money, or a bot has to keep correcting it. Here the contract checks the oracle before each trade. If the pool is more than 5 points from the fair chance, it hands surplus tickets back to the creator until what's left sits at the fair price. Nobody trades against the pool to do it.

**Settlement is a published rule.** It's in [`rule.rs`](contracts/market/src/rule.rs):

1. Trading stops when the settlement window opens (the last 15 to 60 minutes).
2. The contract reads each 5-minute price in the window from Reflector's history.
3. A price more than 10% from the window's median counts as missing.
4. At least three quarters must be there, with never two missing in a row. The plain average decides.
5. If not, it tries the next two windows. If those fail too, or nobody settles within 12 hours, every ticket pays 50 cents.

Anyone can call `settle`, and anyone can call `claim` for anyone. The money only ever goes to the ticket holder.

### Tokenized stocks

Reflector has no stock prices, and the services that sign them charge for it. So stocks work differently, and less trustlessly. Our bot copies the price of four tokenized stocks from [Kraken](https://docs.kraken.com/api/docs/rest-api/get-ohlc-data) to a second contract, [`price-log`](contracts/price-log/src/lib.rs), every 5 minutes. The contract limits what the bot can do:

- Each price can be posted once and never changed.
- It has to arrive within 10 minutes of its time, and a market can't settle until those 10 minutes are up. So nobody can add a price once they can see how a market would end.
- Its key can post prices and nothing else. It can't be replaced, and the contract can't be upgraded.

The price for 14:35 is the close of Kraken's public 14:30 to 14:35 candle, so anyone can compare. **Check** in Receipts does it for you. The market contract reads this log exactly as it reads Reflector.

## Who you have to trust

- **Us, for stocks.** We could post a wrong price. You could prove it from Kraken's record, but the contract couldn't undo it.
- **Reflector**, for every other price. The rule above limits what one bad or missing price can do. It can't help if the oracle is wrong for the whole window.
- **The admin**, for a little. It can list assets, set the volatility used for *new* markets, and pause opening and trading. It can't change a market, a result or a payout, can't swap a listed asset's oracle, and can't stop settling or claiming. The contract has no upgrade function.
- **Not the bot, except for stocks.** [`bot/`](bot/src/run.js) opens the demo markets, settles and pays people out so they don't have to. It has no special rights there: if it stops, anyone can press "Settle now" in Receipts. Stock markets do need it. While it's down they stop trading, and one that ends with too few prices pays 50 cents a ticket.

## What's unfinished or simplified

- **The dollar is ours.** `tUSD` is a test token with a faucet. The market contract takes any standard Stellar token with 7 decimals, so a real deployment would pass in USDC. We haven't done that. Stellar explorers show its full name as "Closeline Test Dollar", this project's first name, because a deployed token can't be renamed.
- **The wallet is a key in your browser's storage.** That's fine for test money and wrong for real money. There's no Varial (formerly Freighter) or passkey support yet.
- **The demo pools are ours**, $500 each and $5,000 for the weekly cover markets, so a big trade moves the price. Pools also shrink when the real price moves a lot. Protect warns you when a pool is too thin to give a fair price. There's no outside liquidity.
- **Volatility is a fixed number per asset**, set by the admin. It isn't measured from the market, so a "fair" chance is only as good as that number.
- **Prices lag by up to about 5 minutes**, because that's how often Reflector posts. A fast trader has an edge inside the 5-point band.
- **Testnet entries expire.** Contract code there lasts about 7 days unless someone pays to renew it, which `scripts/extend.sh` does. An expired contract isn't lost: it can be restored, or `scripts/deploy.sh` puts up a new one and updates the app.
- **The demo markets and stock prices come from our bot**, one small program that runs on Railway. While it's down, no new demo markets appear and stock markets stop. You can still settle a market yourself ("Settle now" in Receipts) or launch your own.

## Tests

```bash
npm test
```

56 tests: 42 for the contracts and 14 for the bot and app. The contract tests need Rust; `npm run test:js` runs the rest without it. The main ones:

- **Solvency:** 48 random markets, with random trades, price moves, gaps and outcomes. After everyone claims, the contract has paid out everything it owed and never more than it took in.
- **Maths:** checked against high-precision reference values (`scripts/reference.py`) and round trips.
- **Settlement:** missing prices, wild prices, late settlement, later windows, voids.
- **Access:** who can call what, pausing, and slippage limits.
- **Price log:** prices can't be changed, backdated or posted by anyone else, and a stock market opens, trades and settles on it.

## Deploying your own

Needs Rust 1.100.1 with the `wasm32v1-none` target, and Stellar CLI 30.0.1.

```bash
./scripts/deploy.sh && ./scripts/deploy-stocks.sh
```

Then `npm run bot` opens and settles the demo markets and posts the stock prices. Keep it running: the [`Dockerfile`](Dockerfile) packs it for any host that runs containers.

## What's in here

| Folder | What it is |
|---|---|
| `contracts/market` | The Brolly contract |
| `contracts/pmamm` | The market maker's maths, usable on its own |
| `contracts/price-log` | The price log for tokenized stocks |
| `contracts/test-dollar` | The test token and faucet |
| `app` | The web app: React, static files, no server |
| `bot` | Opens demo markets, settles, pays out, posts stock prices, and the terminal demo |

## What existed before this hackathon

Brolly was called "Closeline on Stellar" until December 23, 2026. Closeline is an idea we've built before, on other chains: [Solana](https://github.com/biggamer123/closeline) and [Gno.land](https://github.com/biggamer123/closeline-gnoland). The Solana version was built from December 2 and the Gno.land one from December 10, with its last commit on December 14, 2026, the day submissions opened here. This repo was started after that.

**Carried over:** the YES/NO ticket idea, the choice of the pm-AMM, and the app's look (colours, fonts and layout ideas). Some section ideas on the first page come from the Gno.land version.

**New for Stellar:** everything else in this repo. The contracts are new Rust, including the fixed-point maths. The design changed too: the contract now prices openings, re-pegs its own pools and settles from Reflector, which replaces the price server and signing key the Gno.land version relied on.

Built with help from Claude Code.

## Licence

MIT, except the two animated components in [`app/src/vendor/react-bits`](app/src/vendor/react-bits). They come from [React Bits](https://reactbits.dev) under its own [licence](app/src/vendor/react-bits/LICENSE.md): free to use in an app, but not to resell as components. The first page also uses [Lenis](https://github.com/darkroomengineering/lenis) (MIT) and [GSAP](https://gsap.com), which is free under its [standard licence](https://gsap.com/standard-license). The contracts and the bot use none of these.
