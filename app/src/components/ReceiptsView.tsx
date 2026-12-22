import { useState } from "react";
import type { Act } from "../App.tsx";
import { look } from "../lib/assets.ts";
import { Outcome, fetchFixing, pricesBetween, type Asset, type Fixing, type MarketRow } from "../lib/chain.ts";
import { clock, countdown, priceText, when } from "../lib/format.ts";
import { compareWithKraken, isStock } from "../lib/kraken.ts";
import { average, completeWindow } from "../lib/model.ts";
import { AssetBadge, Card } from "./bits.tsx";

const SETTLE_DELAY = 600;
const VERDICT = { [Outcome.Open]: "Open", [Outcome.Yes]: "Yes", [Outcome.No]: "No", [Outcome.Void]: "Void" };

interface Check {
  name: string;
  ok: boolean | null; // null: it could not be checked
  detail: string;
}

/** How every market settled, with the prices used, and a check against the oracle itself. */
export function ReceiptsView({ rows, assets, now, act, busy }: { rows: MarketRow[]; assets: Map<string, Asset>; now: number; act: Act; busy: boolean }) {
  const groups = new Map<string, MarketRow[]>();
  for (const m of rows) {
    if (m.outcome === Outcome.Open && now < m.deadline + SETTLE_DELAY) continue;
    const key = `${m.asset}|${m.deadline}|${m.window}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const next = rows.filter((m) => m.outcome === Outcome.Open && now < m.deadline + SETTLE_DELAY).reduce((min, m) => Math.min(min, m.deadline + SETTLE_DELAY), Infinity);
  const receipts = [...groups.entries()].sort(([, a], [, b]) => b[0].deadline - a[0].deadline);
  return (
    <>
      <h1 className="font-display text-2xl font-semibold">Receipts</h1>
      <p className="mt-2 mb-5 max-w-2xl text-muted">
        The contract settles each market from the oracle's prices and keeps every price it used. Check compares a receipt with the oracle's own history, and for stocks with Kraken's, in your browser.
      </p>
      {!receipts.length && (
        <Card>
          <p className="text-muted">Nothing has settled yet.{next < Infinity && ` The next market can settle in ${countdown(next - now)}.`}</p>
        </Card>
      )}
      <ul className="grid gap-4">
        {receipts.map(([key, markets]) => (
          <ReceiptCard key={key} markets={markets} asset={assets.get(markets[0].asset)} act={act} busy={busy} />
        ))}
      </ul>
    </>
  );
}

function ReceiptCard({ markets, asset, act, busy }: { markets: MarketRow[]; asset?: Asset; act: Act; busy: boolean }) {
  const [first] = markets;
  const [fixing, setFixing] = useState<Fixing | null>(null);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [state, setState] = useState<"idle" | "working" | string>("idle");
  const waiting = markets.filter((m) => m.outcome === Outcome.Open);
  const scale = 10 ** (asset?.decimals ?? 14);

  async function check() {
    if (!asset) return;
    setState("working");
    try {
      const receipt = await fetchFixing(first.asset, first.deadline, first.window);
      if (!receipt) throw new Error("The contract has no receipt for this market yet.");
      setFixing(receipt);
      setChecks(await verify(receipt, markets, asset));
      setState("idle");
    } catch (error) {
      setState(error instanceof Error ? error.message : String(error));
    }
  }
  const settle = () =>
    act(async (wallet) => {
      const done = await wallet.run((a) => a.settle(waiting[0].id));
      return { text: `Market #${waiting[0].id} settled: ${VERDICT[done.value]}.`, hash: done.hash };
    });

  const failed = checks?.some((c) => c.ok === false);
  const skipped = checks?.some((c) => c.ok === null);
  return (
    <li>
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <AssetBadge symbol={first.asset} />
          <div className="min-w-0 flex-1 basis-52">
            <h2 className="font-display text-lg font-semibold">{look(first.asset).name}</h2>
            <p className="text-sm text-muted">{when(first.deadline)}</p>
          </div>
          <button
            type="button"
            disabled={state === "working" || (busy && waiting.length > 0)}
            onClick={waiting.length ? settle : check}
            className="rounded-full border border-line px-4 py-2 text-sm font-medium hover:border-muted disabled:opacity-40"
          >
            {waiting.length ? "Settle now" : state === "working" ? "Checking…" : "Check"}
          </button>
        </div>
        <ul className="mt-3 flex flex-wrap gap-2 text-sm">
          {markets
            .toSorted((a, b) => a.level - b.level)
            .map((m) => (
              <li key={m.id} className="rounded-xl bg-surface-2 px-3 py-1.5">
                <span className="text-muted">At or above {priceText(m.level)}</span> <strong>{VERDICT[m.outcome]}</strong>
              </li>
            ))}
        </ul>
        {state !== "idle" && state !== "working" && <p className="mt-3 text-sm text-no">{state}</p>}
        {fixing && checks && (
          <div className="mt-4 border-t border-line pt-4 text-sm">
            <p className={`mb-2 font-medium ${failed ? "text-no" : "text-up"}`}>
              {failed ? "Something doesn't match." : skipped ? "The maths matches. Not every price could be compared." : "Everything matches."}
            </p>
            <ul className="space-y-1">
              {checks.map((c) => (
                <li key={c.name}>
                  <span className={c.ok ? "text-up" : c.ok === null ? "text-muted" : "text-no"}>{c.ok ? "✓" : c.ok === null ? "–" : "✗"}</span> {c.name} <span className="text-muted">{c.detail}</span>
                </li>
              ))}
            </ul>
            {fixing.prices.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-muted">The {fixing.prices.length} prices used</summary>
                <table className="mt-2 w-full max-w-xs">
                  <thead className="text-left text-muted">
                    <tr>
                      <th className="py-1 font-normal">Time</th>
                      <th className="py-1 text-right font-normal">Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fixing.prices.map((p) => (
                      <tr key={String(p.timestamp)}>
                        <td className="py-0.5">{clock(Number(p.timestamp))}</td>
                        <td className="py-0.5 text-right font-mono">{(Number(p.price) / scale).toPrecision(8)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </div>
        )}
      </Card>
    </li>
  );
}

/** Redo the settlement from scratch and compare. */
async function verify(fixing: Fixing, markets: MarketRow[], asset: Asset): Promise<Check[]> {
  if (fixing.average == null) {
    return [{ name: "No complete price window", ok: markets.every((m) => m.outcome === Outcome.Void), detail: "so every ticket paid 50 cents" }];
  }
  const [start, end] = [Number(fixing.window_start), Number(fixing.window_end)];
  const used = fixing.prices.map((p) => ({ price: p.price, timestamp: Number(p.timestamp) }));
  const text = (v: bigint) => (Number(v) / 10 ** asset.decimals).toPrecision(8);
  const mean = average(used);
  const checks: Check[] = [
    { name: "The average is right", ok: mean === fixing.average, detail: `${text(mean)} from ${used.length} prices` },
    {
      name: markets.length > 1 ? "Each result follows from it:" : "The result follows from it:",
      ok: markets.every((m) => m.outcome === Outcome.Open || m.outcome === (mean >= m.levelRaw ? Outcome.Yes : Outcome.No)),
      detail: markets
        .toSorted((a, b) => a.level - b.level)
        .map((m) => (mean >= m.levelRaw ? `at or above ${priceText(m.level)}, so Yes` : `below ${priceText(m.level)}, so No`))
        .join("; "),
    },
  ];
  const history = await pricesBetween(asset, start, end);
  if (!history.size) {
    const kept = isStock(asset) ? "Our price log keeps two days" : "Reflector only keeps about 21 hours";
    checks.push({ name: "Not compared with the oracle's history.", ok: null, detail: `${kept} of it, and this window is older.` });
    return checks;
  }
  const expected = completeWindow(history, start, end, asset.resolution);
  const same = expected != null && expected.length === used.length && expected.every((p, i) => p.price === used[i].price && p.timestamp === used[i].timestamp);
  checks.push({ name: `Every price matches ${isStock(asset) ? "our price log" : "Reflector's own history"}`, ok: same, detail: `${history.size} prices, ${clock(start)} to ${clock(end)}` });
  if (isStock(asset)) {
    try {
      const kraken = await compareWithKraken(asset, used);
      if (kraken) checks.push({ name: "Every price matches Kraken's own record", ok: kraken.matching === used.length, detail: `${kraken.matching} of ${used.length}` });
      else checks.push({ name: "Not compared with Kraken.", ok: null, detail: "Kraken only keeps 60 hours of 5-minute prices." });
    } catch (error) {
      checks.push({ name: "Not compared with Kraken.", ok: null, detail: error instanceof Error ? error.message : String(error) });
    }
  }
  return checks;
}
