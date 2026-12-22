// Tokenized stocks. No oracle on Stellar covers them for free, so our bot copies Kraken's prices to a
// contract. This reads the same prices from Kraken, so the app can check what was posted.
import { deployment, type Asset } from "./chain.ts";
import type { OraclePrice } from "./model.ts";

/** True for assets priced by our own log and not by Reflector. */
export const isStock = (asset: Asset | undefined) => asset != null && asset.oracle === deployment.priceLog;

/** Who a price comes from, for labels. */
export const sourceOf = (asset: Asset | undefined) => (isStock(asset) ? "Kraken" : "Reflector");

const STEP = 300;

/**
 * Compares posted prices with Kraken's: the price for 14:35 should be the close of its 14:30 to
 * 14:35 candle. Returns how many match, or null if Kraken no longer has them (it keeps 60 hours).
 */
export async function compareWithKraken(asset: Asset, prices: OraclePrice[]): Promise<{ matching: number; found: number } | null> {
  const since = Math.min(...prices.map((p) => p.timestamp)) - 2 * STEP;
  const response = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${asset.symbol}USD&interval=5&since=${since}&asset_class=tokenized_asset`);
  if (!response.ok) throw new Error(`Kraken answered ${response.status}`);
  const body = (await response.json()) as { error: string[]; result?: Record<string, unknown> };
  if (body.error.length) throw new Error(`Kraken: ${body.error.join(", ")}`);
  const rows = Object.entries(body.result ?? {}).find(([key]) => key !== "last")?.[1] as [number, string, string, string, string][] | undefined;
  const closes = new Map((rows ?? []).map((row) => [row[0] + STEP, Number(row[4])]));
  const found = prices.filter((p) => closes.has(p.timestamp));
  if (!found.length) return null;
  const matching = found.filter((p) => Math.abs(Number(p.price) / 10 ** asset.decimals / closes.get(p.timestamp)! - 1) < 1e-9);
  return { matching: matching.length, found: found.length };
}
