// Which demo markets should be open right now. Pure functions: no chain, no clock.

import { STOCKS } from "./stocks.js";

const MIN = 60;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const STEP = 5 * MIN; // Reflector's resolution

const ALWAYS = ["BTC", "ETH", "SOL", "XLM"];
// Their home markets close, and a price that hardly moves makes a silly market.
const WEEKDAYS = ["EUR", "GOLD", ...STOCKS];

/** Three levels a day per asset, near 30%, 50% and 70%, settling at 20:00 UTC on an hour of prices. */
const DAILY = { hour: 20, window: HOUR, chances: [0.7, 0.5, 0.3], minAhead: 6 * HOUR };
/** One at-the-money market every four hours, settling on 15 minutes of prices, to watch one finish. */
const QUICK = { assets: ["BTC", "XLM"], every: 4 * HOUR, window: 15 * MIN, chances: [0.5], minAhead: 45 * MIN };
/**
 * Levels well under the price, for people covering something they hold. Fridays at 18:00 UTC. Cover is
 * bought in bigger amounts and these run for a week, so they get ten times the usual pool.
 */
const COVER = { assets: ["BTC", "ETH", "XLM"], weekday: 5, hour: 18, window: HOUR, chances: [0.9, 0.75], minAhead: DAY, seed: 5_000 };

/**
 * The rounds that should exist at `now` (unix seconds).
 * @returns {{asset: string, deadline: number, window: number, chances: number[], seed?: number}[]} `seed` in dollars
 */
export function roundsAt(now) {
  const rounds = [];
  let daily = Math.floor(now / DAY) * DAY + DAILY.hour * HOUR;
  while (daily - now < DAILY.minAhead) daily += DAY;
  for (const asset of [...ALWAYS, ...WEEKDAYS]) {
    if (WEEKDAYS.includes(asset) && !tradesAt(daily, now)) continue;
    rounds.push({ asset, deadline: daily, window: DAILY.window, chances: DAILY.chances });
  }
  let quick = Math.ceil(now / QUICK.every) * QUICK.every;
  while (quick - now < QUICK.minAhead) quick += QUICK.every;
  if (quick !== daily) {
    for (const asset of QUICK.assets) {
      rounds.push({ asset, deadline: quick, window: QUICK.window, chances: QUICK.chances });
    }
  }
  let cover = Math.floor(now / DAY) * DAY + COVER.hour * HOUR;
  while (cover - now < COVER.minAhead || new Date(cover * 1000).getUTCDay() !== COVER.weekday) cover += DAY;
  for (const asset of COVER.assets) {
    rounds.push({ asset, deadline: cover, window: COVER.window, chances: COVER.chances, seed: COVER.seed });
  }
  return rounds;
}

/** Do FX, gold and stocks trade on the day of `deadline`, with prices already moving at `now`? */
function tradesAt(deadline, now) {
  const closed = (t) => {
    const d = new Date(t * 1000);
    const holiday = [`11-25`, `0-1`].includes(`${d.getUTCMonth()}-${d.getUTCDate()}`);
    return holiday || d.getUTCDay() === 6 || d.getUTCDay() === 0;
  };
  return !closed(deadline) && !closed(now);
}

/**
 * The level whose lognormal chance of ending at or above it is `chance`, rounded to a price a
 * person would pick. The contract works out the exact chance itself when the market opens.
 */
export function levelFor(spot, chance, sigma, secs) {
  const v = sigma * Math.sqrt(secs / (365.25 * DAY));
  const raw = spot * Math.exp(-v * inverseNormal(chance) - (v * v) / 2);
  // Round to a twentieth of the typical move, snapped to 1, 2 or 5 times a power of ten.
  const target = (spot * v) / 10;
  const power = 10 ** Math.floor(Math.log10(target));
  const step = [5, 2, 1].map((m) => m * power).find((s) => s <= target) ?? power;
  return Number((Math.round(raw / step) * step).toPrecision(12));
}

/** Seconds that count for the chance: until the window opens, plus a third of the window. */
export function effectiveSecs(now, deadline, window) {
  return Math.max(0, deadline - window - now) + window / 3;
}

/** A price as the contract stores it: an integer with the oracle's decimals. */
export function toUnits(price, decimals) {
  const [whole, fraction = ""] = price.toFixed(Math.min(decimals, 10)).split(".");
  return BigInt(whole + fraction.padEnd(decimals, "0"));
}

export const isAligned = (t) => t % STEP === 0;

function inverseNormal(p) {
  let [lo, hi] = [-6, 6];
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (normal(mid) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function normal(z) {
  // Abramowitz and Stegun 26.2.17, good to 1e-7: plenty for choosing a round level.
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * poly;
  return z > 0 ? 1 - tail : tail;
}
