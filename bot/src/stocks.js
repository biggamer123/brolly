// Tokenized stocks: which ones, and how their prices get from Kraken to the price log contract.
//
// Every 5 minutes, the price posted for 14:35 is the close of Kraken's 14:30 to 14:35 candle.
// Kraken's candles are public, so anyone can check every price against them.

/** Our symbol is Kraken's name for the token. Each one tracks one share. */
export const STOCKS = ["NVDAx", "TSLAx", "AAPLx", "SPYx"];

export const STEP = 300;
/** The price log refuses a price 10 minutes after its time. This leaves a minute to get there. */
const POST_WITHIN = 540;
const E14 = 10n ** 14n;

const candlesUrl = (symbol, since) =>
  `https://api.kraken.com/0/public/OHLC?pair=${symbol}USD&interval=5&since=${since}&asset_class=tokenized_asset`;

/** The 5-minute marks that should be posted at `now` and aren't, given the newest that is. */
export function missingMarks(now, newest) {
  const marks = [];
  for (let mark = Math.floor(now / STEP) * STEP; mark > newest && mark > now - POST_WITHIN; mark -= STEP) marks.unshift(mark);
  return marks;
}

/** Kraken's answer as closing prices by the time each candle ends. Prices stay text, so none are rounded. */
export function closesByMark(body) {
  if (body.error?.length) throw new Error(`Kraken: ${body.error.join(", ")}`);
  const rows = Object.entries(body.result ?? {}).find(([key]) => key !== "last")?.[1] ?? [];
  return new Map(rows.map((row) => [row[0] + STEP, row[4]]));
}

/** "135.35" as the contract stores it: an integer with 14 decimals. */
export function toLogUnits(price) {
  const match = /^(\d+)(?:\.(\d{1,14}))?$/.exec(price);
  if (!match) throw new Error(`"${price}" isn't a price`);
  return BigInt(match[1]) * E14 + BigInt((match[2] ?? "").padEnd(14, "0"));
}

/** Every stock's closing prices since `since`. A stock Kraken won't answer for is left out. */
export async function fetchCloses(since, log = () => {}) {
  const closes = new Map();
  for (const symbol of STOCKS) {
    try {
      const response = await fetch(candlesUrl(symbol, since), { signal: AbortSignal.timeout(8_000) });
      if (!response.ok) throw new Error(`Kraken answered ${response.status}`);
      closes.set(symbol, closesByMark(await response.json()));
    } catch (error) {
      log(`no ${symbol} prices: ${error.message}`);
    }
  }
  return closes;
}

/** The prices to post for one mark, as [symbol, units] pairs in the contract's order. */
export function pricesAt(mark, closes) {
  return [...closes]
    .filter(([, byMark]) => Number(byMark.get(mark)) > 0)
    .map(([symbol, byMark]) => [symbol, toLogUnits(byMark.get(mark))])
    .sort(([a], [b]) => (a < b ? -1 : 1));
}
