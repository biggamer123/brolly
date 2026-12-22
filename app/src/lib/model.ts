// The two pieces of the contract's maths the app repeats: the fair chance, to preview a market
// before it's opened, and the settlement rule, so "Verify" can check a result independently.

const YEAR = 31_557_600;

/** The standard normal distribution (Abramowitz and Stegun 26.2.17, good to 1e-7). */
export function normal(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * poly;
  return z > 0 ? 1 - tail : tail;
}

/** The chance that the average over the window ends at or above `level`. */
export function fairChance(spot: number, level: number, sigma: number, now: number, deadline: number, window: number) {
  const secs = Math.max(0, deadline - window - now) + window / 3;
  const v = sigma * Math.sqrt(secs / YEAR);
  return normal((Math.log(spot / level) - (v * v) / 2) / v);
}

export interface OraclePrice {
  price: bigint;
  timestamp: number;
}

/**
 * The settlement rule from contracts/market/src/rule.rs: which oracle prices count in the window
 * `(start, end]`, or null if too many are missing. `prices` maps a timestamp to the oracle's price.
 */
export function completeWindow(prices: Map<number, bigint>, start: number, end: number, step: number): OraclePrice[] | null {
  const slots: OraclePrice[] = [];
  for (let t = start + step; t <= end; t += step) slots.push({ timestamp: t, price: prices.get(t) ?? 0n });
  const sorted = slots.map((s) => s.price).filter((p) => p > 0n).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (!sorted.length) return null;
  const median = sorted[Math.floor(sorted.length / 2)];
  const counted: OraclePrice[] = [];
  let missedLast = false;
  for (const slot of slots) {
    const gap = slot.price > median ? slot.price - median : median - slot.price;
    if (slot.price === 0n || gap > median / 10n) {
      if (missedLast) return null;
      missedLast = true;
    } else {
      missedLast = false;
      counted.push(slot);
    }
  }
  return counted.length * 4 >= slots.length * 3 ? counted : null;
}

export const average = (prices: OraclePrice[]) => prices.reduce((sum, p) => sum + p.price, 0n) / BigInt(prices.length);
