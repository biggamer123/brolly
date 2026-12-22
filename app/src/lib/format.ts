// Numbers and times as people read them. Pure functions.

/** Token units (7 decimals) in one dollar, and in one ticket. */
export const UNIT = 10_000_000;

export const toDollars = (units: bigint) => Number(units) / UNIT;
export const usd = (amount: number) =>
  amount.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const percent = (chance: number, digits = 0) => `${(chance * 100).toFixed(digits)}%`;

/** A ticket price. Never 0¢ or 100¢ while a market is open: those would read as certain. */
export function cents(chance: number) {
  const c = Math.round(chance * 100);
  if (c <= 0 && chance > 0) return "<1¢";
  if (c >= 100 && chance < 1) return ">99¢";
  return `${c}¢`;
}

/** An asset price with the digits that matter for its size. */
export function priceText(price: number) {
  const digits = price >= 1000 ? 0 : price >= 10 ? 2 : 4;
  const shown = price.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: digits });
  return price < 1 ? String(Number(price.toPrecision(5))) : shown;
}

/** Dollars typed by a person, as token units. Null if it isn't a positive amount. */
export function parseUnits(text: string): bigint | null {
  const match = /^\s*(\d{0,7})(?:\.(\d{0,7}))?\s*$/.exec(text);
  if (!match || !(match[1] || match[2])) return null;
  const units = BigInt((match[1] || "0") + (match[2] ?? "").padEnd(7, "0"));
  return units > 0n ? units : null;
}

/** A price typed by a person, as the oracle's integer. */
export function parsePrice(text: string, decimals: number): bigint | null {
  const match = /^\s*(\d{0,9})(?:\.(\d*))?\s*$/.exec(text.replaceAll(",", ""));
  if (!match || !(match[1] || match[2]) || (match[2]?.length ?? 0) > decimals) return null;
  const units = BigInt((match[1] || "0") + (match[2] ?? "").padEnd(decimals, "0"));
  return units > 0n ? units : null;
}

export function countdown(seconds: number) {
  if (seconds <= 0) return "0:00";
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export const when = (unix: number) =>
  new Date(unix * 1000).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const clock = (unix: number) => new Date(unix * 1000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
