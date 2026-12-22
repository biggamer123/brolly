// See Closeline work from a terminal: a new wallet, free test dollars, one real trade on testnet.
//
//   npm run demo
import { Keypair } from "@stellar/stellar-sdk";
import { DOLLAR, OUTCOME, Side, connect, deployment, read, send } from "./chain.js";

const usd = (units) => `$${(Number(units) / 1e7).toFixed(2)}`;
const pct = (chance) => `${(Number(chance) / 1e13).toFixed(1)}%`;
const link = (hash) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

const me = Keypair.random();
console.log(`New test wallet ${me.publicKey()}`);
const funded = await fetch(`https://friendbot.stellar.org?addr=${me.publicKey()}`);
if (!funded.ok) throw new Error(`Friendbot couldn't fund the wallet (${funded.status}). Try again in a minute.`);

const dollar = await connect(deployment.dollar, me);
const closeline = await connect(deployment.market, me);
await send(dollar.faucet({ to: me.publicKey() }));
console.log(`Got ${usd(await read(dollar.balance({ id: me.publicKey() })))} of test dollars from the faucet\n`);

const assets = new Map(await read(closeline.assets()));
const views = await read(closeline.markets({ before: 0, limit: 10 }));
const now = Date.now() / 1000;
const question = ({ asset, level, deadline }) =>
  `${asset} at or above ${Number(level) / 10 ** assets.get(asset).decimals} on ${new Date(Number(deadline) * 1000).toUTCString()}`;

console.log("Newest markets");
for (const { market, chance } of views) {
  console.log(`  #${market.id}  ${question(market)}  ${market.outcome ? OUTCOME[market.outcome] : pct(chance)}`);
}

const pick = views.find((v) => v.fair != null && Number(v.market.deadline - v.market.window) > now + 60);
if (!pick) {
  console.log("\nNo market is open for trading right now. Open some with: npm run bot -- --once");
  process.exit(0);
}

const { id } = pick.market;
const spend = 5n * DOLLAR;
const quote = await read(closeline.quote_buy({ id, side: Side.Yes, amount: spend }));
console.log(`\nBuying ${usd(spend)} of YES on #${id}. Quote: ${(Number(quote) / 1e7).toFixed(2)} tickets, each paying $1 if YES`);
const bought = await send(closeline.buy({ who: me.publicKey(), id, side: Side.Yes, amount: spend, min_tickets: (quote * 98n) / 100n }));
const after = await read(closeline.market({ id }));
console.log(`Bought ${(Number(bought.value) / 1e7).toFixed(2)} tickets. The chance moved from ${pct(pick.chance)} to ${pct(after.chance)}`);
console.log(link(bought.hash));

const half = bought.value / 2n;
const sold = await send(closeline.sell({ who: me.publicKey(), id, side: Side.Yes, tickets: half, min_dollars: 0n }));
console.log(`\nSold half back for ${usd(sold.value)}\n${link(sold.hash)}`);
console.log(`\nThe rest settles from the oracle's prices after the deadline. Anyone can call settle(${id}).`);
