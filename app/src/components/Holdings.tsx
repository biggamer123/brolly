import { useState, useId } from "react";
import { Outcome, Side, quoteSell, type MarketRow, type Position } from "../lib/chain.ts";
import { countdown, priceText, toDollars, usd, when } from "../lib/format.ts";
import { AssetBadge } from "./bits.tsx";
import type { Act } from "../App.tsx";

interface Holding {
  market: MarketRow;
  position: Position;
  side: Side;
  tickets: bigint;
}

/** What this wallet holds, with a way to sell before the window or collect after it. */
export function Holdings({ rows, positions, now, act, busy }: { rows: MarketRow[]; positions: Map<number, Position>; now: number; act: Act; busy: boolean }) {
  const title = useId();
  const holdings: Holding[] = rows.flatMap((market) => {
    const position = positions.get(market.id);
    if (!position || isOldNews(market, position, now)) return [];
    return [
      { market, position, side: Side.Yes, tickets: position.yes },
      { market, position, side: Side.No, tickets: position.no },
    ].filter((h) => h.tickets > 0n);
  });
  if (!holdings.length) return null;
  return (
    <section aria-labelledby={title} className="mb-7">
      <h2 id={title} className="font-display mb-3 text-xl font-semibold">
        Your tickets
      </h2>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {holdings.map((h) => (
          <HoldingRow key={`${h.market.id}-${h.side}`} {...h} now={now} act={act} busy={busy} />
        ))}
      </ul>
    </section>
  );
}

/** Settled over a day ago with nothing left to collect. */
function isOldNews(market: MarketRow, position: Position, now: number) {
  if (market.outcome === Outcome.Open || now - market.deadline < 86_400) return false;
  const owed = market.outcome === Outcome.Yes ? position.yes : market.outcome === Outcome.No ? position.no : position.yes + position.no;
  return position.claimed || owed === 0n;
}

function HoldingRow({ market, position, side, tickets, now, act, busy }: Holding & { now: number; act: Act; busy: boolean }) {
  const [offer, setOffer] = useState<bigint | null>(null);
  const count = toDollars(tickets);
  const trading = market.outcome === Outcome.Open && now < market.tradingEnds;
  const won = (market.outcome === Outcome.Yes && side === Side.Yes) || (market.outcome === Outcome.No && side === Side.No);

  const getOffer = () =>
    act(async () => {
      setOffer(await quoteSell(market.id, side, tickets));
      return null;
    });
  const sell = (dollars: bigint) =>
    act(async (wallet) => {
      const sold = await wallet.run((a) => a.sell(market.id, side, tickets, (dollars * 98n) / 100n));
      setOffer(null);
      return { text: `Sold ${count.toFixed(2)} tickets for ${usd(toDollars(sold.value))}.`, hash: sold.hash };
    });
  const collect = () =>
    act(async (wallet) => {
      const paid = await wallet.run((a) => a.claim(market.id));
      return { text: `Collected ${usd(toDollars(paid.value))}.`, hash: paid.hash };
    });

  const button = "rounded-full border border-line px-3.5 py-1.5 text-sm font-medium hover:border-muted disabled:opacity-40";
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <AssetBadge symbol={market.asset} size={32} />
      <div className="min-w-0 flex-1 basis-52">
        <div className="font-medium">
          <span className={side === Side.Yes ? "text-yes" : "text-no"}>{side === Side.Yes ? "Yes" : "No"}</span> · {market.asset} at or above {priceText(market.level)}
        </div>
        <div className="text-sm text-muted">
          {count.toFixed(2)} tickets · {when(market.deadline)}
        </div>
      </div>
      {trading &&
        (offer == null ? (
          <button type="button" className={button} disabled={busy} onClick={getOffer}>
            Sell
          </button>
        ) : (
          <button type="button" className={button} disabled={busy} onClick={() => sell(offer)}>
            Sell for {usd(toDollars(offer))}
          </button>
        ))}
      {market.outcome === Outcome.Open && !trading && (
        <span className="text-sm text-muted">{now < market.deadline ? `Settling price set in ${countdown(market.deadline - now)}` : "Waiting to settle"}</span>
      )}
      {market.outcome !== Outcome.Open &&
        (won || market.outcome === Outcome.Void ? (
          position.claimed ? (
            <span className="text-sm font-medium text-up">Paid {usd(toDollars(position.payout))}</span>
          ) : (
            <button type="button" className={`${button} border-up/60 text-up`} disabled={busy} onClick={collect}>
              Collect {usd(market.outcome === Outcome.Void ? count / 2 : count)}
            </button>
          )
        ) : (
          <span className="text-sm text-muted">Didn't win</span>
        ))}
    </li>
  );
}
