// The Closeline bot. Every minute it:
//   1. settles every market whose window has closed,
//   2. claims for everyone who traded, so winnings arrive by themselves,
//   3. opens the demo rounds that should exist (see plan.js).
//
// It holds no special power over markets. Anyone can open, settle and claim: if this bot stops,
// trading and settlement carry on for whoever calls the contract.
//
// It also posts stock prices every 5 minutes (see poster.js), from a wallet of its own. That part
// does matter: without it, stock markets stop trading, and any that end meanwhile pay 50 cents.
//
//   node bot/src/run.js          keep running
//   node bot/src/run.js --once   one pass
import { scValToNative, xdr } from "@stellar/stellar-sdk";
import { DOLLAR, OUTCOME, connect, deployment, houseKeypair, read, send, server } from "./chain.js";
import { effectiveSecs, levelFor, roundsAt, toUnits } from "./plan.js";
import { startPosting } from "./poster.js";

const DAY = 86_400;
/** Dollars in a pool, unless its round asks for more. */
const SEED = 500;
const SETTLE_DELAY = 600;
/** Keep this much XLM for settling: stop opening new markets below it. */
const RESERVE_XLM = 500;
const once = process.argv.includes("--once");

const house = houseKeypair();
const closeline = await connect(deployment.market, house);
const log = (...words) => console.log(new Date().toISOString().slice(0, 19), ...words);

/** Markets that may still need something, by id. */
const pending = new Map();
let newestSeen = 0;
/** Market id -> addresses that bought tickets. */
const traders = new Map();
let eventCursor = null;

async function pass() {
  await learnMarkets();
  await readTrades();
  await settleDue();
  await attempt("open", openRounds);
}

/** Read the markets opened since the last pass. The longest run 8 days, so 9 days back is enough. */
async function learnMarkets() {
  const count = await read(closeline.count());
  const now = Date.now() / 1000;
  let before = count + 1;
  while (before > newestSeen + 1) {
    const page = await read(closeline.markets({ before, limit: Math.min(20, before - 1 - newestSeen) }));
    for (const { market } of page) {
      // The bot pays the creator last, so a day later there's nothing left to do.
      const done = market.creator_paid && Number(market.deadline) < now - DAY;
      if (!done) pending.set(market.id, market);
    }
    if (page.length === 0 || page.every(({ market }) => Number(market.opened_at) < now - 9 * DAY)) break;
    before = page.at(-1).market.id;
  }
  newestSeen = count;
}

async function openRounds() {
  const now = Math.floor(Date.now() / 1000);
  const balance = await nativeBalance();
  if (balance < RESERVE_XLM) {
    log(`not opening: ${balance.toFixed(0)} XLM left, keeping it for settlement`);
    return;
  }
  const assets = new Map(await read(closeline.assets()));
  for (const round of roundsAt(now)) {
    const exists = [...pending.values()].some(
      (market) => market.asset === round.asset && Number(market.deadline) === round.deadline && market.creator === house.publicKey(),
    );
    const asset = assets.get(round.asset);
    if (exists || !asset) continue;
    await attempt(`open ${round.asset}`, async () => {
      const spot = await spotPrice(asset);
      const secs = effectiveSecs(now, round.deadline, round.window);
      const levels = new Set(round.chances.map((c) => levelFor(spot, c, asset.sigma_bps / 10_000, secs)));
      for (const level of levels) await attempt(`open ${round.asset} at ${level}`, () => openLevel(round, asset, level), 3);
    });
  }
}

async function openLevel(round, asset, level) {
  const { value: id, feeXlm } = await send(
    closeline.open({
      creator: house.publicKey(),
      asset: round.asset,
      level: toUnits(level, asset.decimals),
      deadline: BigInt(round.deadline),
      window: BigInt(round.window),
      seed: BigInt(round.seed ?? SEED) * DOLLAR,
    }),
  );
  log(`opened #${id}: ${round.asset} at or above ${level}, ${new Date(round.deadline * 1000).toISOString()} (${feeXlm?.toFixed(1)} XLM)`);
}

async function settleDue() {
  const now = Date.now() / 1000;
  for (const { id, deadline } of [...pending.values()]) {
    if (now < Number(deadline) + SETTLE_DELAY) continue;
    await attempt(`settle #${id}`, async () => {
      // Read it again: anyone may have settled or claimed since.
      const { market } = await read(closeline.market({ id }));
      let outcome = market.outcome;
      if (outcome === 0) {
        const settled = await send(closeline.settle({ id }));
        outcome = settled.value;
        log(`settled #${id}: ${OUTCOME[outcome]} ${settled.hash} (${settled.feeXlm?.toFixed(1)} XLM)`);
      }
      const buyers = new Set(traders.get(id));
      buyers.delete(market.creator);
      for (const who of [...buyers, market.creator]) await claimFor(market, outcome, who);
      pending.delete(id);
    });
  }
}

/** Pay one address if it's owed anything. */
async function claimFor(market, outcome, who) {
  const position = await read(closeline.position({ id: market.id, who }));
  const owed = position.claimed ? 0n : outcome === 1 ? position.yes : outcome === 2 ? position.no : position.yes + position.no;
  if (owed === 0n && (who !== market.creator || market.creator_paid)) return;
  const { value, hash } = await send(closeline.claim({ id: market.id, who }));
  log(`paid $${(Number(value) / 1e7).toFixed(2)} to ${who.slice(0, 6)}… for #${market.id} ${hash}`);
}

/** Learn who traded from the contract's own `bought` events. */
async function readTrades() {
  const bought = xdr.ScVal.scvSymbol("bought").toXDR("base64");
  const filters = [{ type: "contract", contractIds: [deployment.market], topics: [[bought, "*", "*"]] }];
  // Start as far back as the RPC server remembers, about a week. Anyone older can still claim.
  eventCursor ??= { startLedger: (await server.getHealth()).oldestLedger + 10 };
  for (;;) {
    const { events, cursor, latestLedger } = await server.getEvents({ ...eventCursor, filters, limit: 200 });
    for (const event of events) {
      const [, id, who] = event.topic.map((t) => scValToNative(t));
      if (!traders.has(id)) traders.set(id, new Set());
      traders.get(id).add(who);
    }
    if (!cursor || cursor === eventCursor.cursor) return;
    eventCursor = { cursor };
    // Each call scans a stretch of ledgers. The cursor's upper 32 bits say how far it got.
    const reached = Number(BigInt(cursor.split("-")[0]) >> 32n);
    if (reached >= latestLedger) return;
  }
}

async function spotPrice(asset) {
  const oracle = await connect(asset.oracle, house);
  const last = await read(oracle.lastprice({ asset: { tag: "Other", values: [asset.ticker] } }));
  if (!last) throw new Error("the oracle has no price");
  return Number(last.price) / 10 ** asset.decimals;
}

async function nativeBalance() {
  const account = await server.getAccountEntry(house.publicKey());
  return Number(account.balance) / 1e7;
}

/** Do something, trying up to `tries` times. A failure is logged and never stops the rest of the pass. */
async function attempt(what, work, tries = 1) {
  for (let n = 1; n <= tries; n++) {
    try {
      return await work();
    } catch (error) {
      log(`${what} failed: ${String(error?.message ?? error).split("\n")[0].slice(0, 200)}`);
    }
  }
}

log(`house wallet ${house.publicKey()}, contract ${deployment.market}`);
if (deployment.priceLog) await startPosting(log, once);
for (;;) {
  await attempt("pass", pass);
  if (once) break;
  await new Promise((resolve) => setTimeout(resolve, 60_000));
}
log(`done: ${pending.size} markets open or waiting, ${traders.size} with trades`);
