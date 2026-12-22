import { useEffect, useMemo, useRef, useState } from "react";
import type { Act } from "../App.tsx";
import { look } from "../lib/assets.ts";
import { Outcome, Side, quoteBuy, recentPrices, type Asset, type MarketRow, type Position } from "../lib/chain.ts";
import { cents, countdown, parseUnits, percent, priceText, toDollars, usd, when } from "../lib/format.ts";
import { Holdings } from "./Holdings.tsx";
import { PriceChart, type Point } from "./PriceChart.tsx";
import { isStock, sourceOf } from "../lib/kraken.ts";
import { AmountInput, AssetBadge, Card, Chip, PrimaryButton, Row, StockNote } from "./bits.tsx";

interface Props {
  assets: Map<string, Asset>;
  rows: MarketRow[];
  positions: Map<number, Position>;
  balance: bigint | null;
  now: number;
  act: Act;
  busy: boolean;
  focus: number | null;
}

/** True when every level in a round is nearly certain one way or the other. */
const isDecided = (markets: MarketRow[]) => markets.every((m) => m.chance > 0.94 || m.chance < 0.06);

/** Markets grouped by asset and deadline, with a ticket beside them. */
export function TradeView({ assets, rows, positions, balance, now, act, busy, focus }: Props) {
  const [filter, setFilter] = useState("All");
  const [picked, setPicked] = useState<{ id: number; side: Side } | null>(focus == null ? null : { id: focus, side: Side.Yes });
  const ticketRef = useRef<HTMLDivElement>(null);

  const live = useMemo(
    () => rows.filter((m) => m.outcome === Outcome.Open && m.tradingEnds > now).sort((a, b) => a.deadline - b.deadline || a.asset.localeCompare(b.asset) || a.level - b.level),
    [rows, Math.floor(now / 10)], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const symbols = [...new Set(live.map((m) => m.asset))].sort();
  const visible = live.filter((m) => filter === "All" || m.asset === filter);
  const byRound = new Map<string, MarketRow[]>();
  for (const m of visible) byRound.set(`${m.asset}|${m.deadline}`, [...(byRound.get(`${m.asset}|${m.deadline}`) ?? []), m]);
  // Soonest first, with stocks after the rest. Rounds that are all but decided go last: there's little left to trade.
  const order = (markets: MarketRow[]) => [Number(isDecided(markets)), markets[0].deadline, Number(isStock(assets.get(markets[0].asset)))];
  const rounds = [...byRound.values()].sort((a, b) => order(a).map((n, i) => n - order(b)[i]).find((difference) => difference) ?? 0);
  // Start on the most even market of the first round, and stay there while it's on the page.
  const start = useRef<number | null>(null);
  if (!visible.some((m) => m.id === start.current)) {
    start.current = rounds[0]?.toSorted((a, b) => Math.abs(a.chance - 0.5) - Math.abs(b.chance - 0.5))[0].id ?? null;
  }
  const selected = live.find((m) => m.id === picked?.id) ?? live.find((m) => m.id === start.current);
  const side = selected?.id === picked?.id ? picked!.side : Side.Yes;

  const pick = (id: number, s: Side) => {
    setPicked({ id, side: s });
    if (window.matchMedia("(max-width: 1023px)").matches) ticketRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <>
      <Holdings rows={rows} positions={positions} now={now} act={act} busy={busy} />
      <div className="scroll-thin mb-5 flex gap-2 overflow-x-auto pb-1">
        {["All", ...symbols].map((s) => (
          <Chip key={s} on={filter === s} onClick={() => setFilter(s)}>
            {s === "All" ? "All markets" : look(s).name}
          </Chip>
        ))}
      </div>
      {!live.length && (
        <Card>
          <p className="text-muted">No market is open for trading right now. You can launch one yourself in the Launch tab.</p>
        </Card>
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid content-start gap-4">
          {rounds.map((markets) => (
            <Round key={`${markets[0].asset}|${markets[0].deadline}`} markets={markets} now={now} selected={selected?.id} side={side} pick={pick} />
          ))}
        </div>
        <div ref={ticketRef} className="scroll-mt-32">
          {selected && <Ticket key={selected.id} market={selected} asset={assets.get(selected.asset)} side={side} setSide={(s) => setPicked({ id: selected.id, side: s })} balance={balance} act={act} busy={busy} />}
        </div>
      </div>
    </>
  );
}

function Round({ markets, now, selected, side, pick }: { markets: MarketRow[]; now: number; selected?: number; side: Side; pick: (id: number, side: Side) => void }) {
  const [first] = markets;
  return (
    <Card className="!p-0">
      <header className="flex items-center gap-3 px-5 pt-5 pb-3">
        <AssetBadge symbol={first.asset} size={40} />
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg leading-tight font-semibold">{look(first.asset).name} at or above…</h2>
          <p className="text-sm text-muted">
            {when(first.deadline)}
            {first.spot != null && <> · now {priceText(first.spot)}</>}
          </p>
        </div>
        <span className="shrink-0 text-right text-sm">
          <span className="block text-xs text-muted">Trading ends</span>
          {countdown(first.tradingEnds - now)}
        </span>
      </header>
      <ul className="divide-y divide-line border-t border-line">
        {markets.map((m) => {
          const button = (s: Side) => {
            const on = m.id === selected && s === side;
            const yes = s === Side.Yes;
            return (
              <button
                type="button"
                aria-pressed={on}
                aria-label={`${yes ? "Yes" : "No"}, ${m.asset} at or above ${priceText(m.level)}, ${cents(yes ? m.chance : 1 - m.chance)}`}
                onClick={() => pick(m.id, s)}
                className={`font-display min-w-21 rounded-full border px-3 py-2 sm:min-w-24 sm:px-4 font-semibold ${
                  yes ? (on ? "border-yes bg-yes text-[#06122b]" : "border-yes/50 hover:border-yes") : on ? "border-no bg-no text-[#2b0608]" : "border-no/50 hover:border-no"
                }`}
              >
                {yes ? "Yes" : "No"} {cents(yes ? m.chance : 1 - m.chance)}
              </button>
            );
          };
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
              <div className="min-w-20 flex-1">
                <span className="font-display text-lg font-semibold">{priceText(m.level)}</span>
                <span className="block text-xs text-muted">{percent(m.chance)} chance</span>
              </div>
              <div className="flex gap-2">
                {button(Side.Yes)}
                {button(Side.No)}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Ticket({ market, asset, side, setSide, balance, act, busy }: { market: MarketRow; asset?: Asset; side: Side; setSide: (s: Side) => void; balance: bigint | null; act: Act; busy: boolean }) {
  const [text, setText] = useState("5");
  const [quote, setQuote] = useState<{ key: string; tickets: bigint } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [points, setPoints] = useState<Point[] | null>([]);
  const amount = parseUnits(text);
  const tooMuch = amount != null && balance != null && amount > balance;
  // Ask again when the pool's price moves, not only when the form changes.
  const key = `${side}|${amount}|${market.chance.toFixed(4)}`;

  useEffect(() => {
    setProblem(null);
    if (!amount) return;
    let stale = false;
    const timer = setTimeout(() => {
      quoteBuy(market.id, side, amount)
        .then((tickets) => !stale && setQuote({ key, tickets }))
        .catch((e: Error) => !stale && setProblem(e.message));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key, market.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!asset) return;
    let stale = false;
    recentPrices(asset)
      .then((prices) => !stale && setPoints(prices.map((p) => ({ t: p.timestamp, price: Number(p.price) / 10 ** asset.decimals }))))
      .catch(() => !stale && setPoints(null));
    return () => {
      stale = true;
    };
  }, [asset?.symbol, market.spot]); // eslint-disable-line react-hooks/exhaustive-deps

  const yes = side === Side.Yes;
  const current = quote?.key === key ? quote.tickets : null;
  const tickets = current == null ? null : toDollars(current);
  const buy = () =>
    act(async (wallet) => {
      const bought = await wallet.run((a) => a.buy(market.id, side, amount!, (current! * 98n) / 100n));
      const n = toDollars(bought.value);
      return { text: `Bought ${n.toFixed(2)} ${yes ? "Yes" : "No"} tickets. They pay ${usd(n)} if you're right.`, hash: bought.hash };
    });

  return (
    <Card className="lg:sticky lg:top-28">
      <h2 className="font-display text-xl leading-snug font-semibold">
        {look(market.asset).name} {yes ? "at or above" : "below"} {priceText(market.level)}?
      </h2>
      <p className="mb-4 text-sm text-muted">{when(market.deadline)}</p>
      <PriceChart points={points} level={market.level} label={isStock(asset) ? "Price, copied from Kraken" : "Reflector oracle price"} />
      {isStock(asset) && (
        <div className="mt-3">
          <StockNote />
        </div>
      )}
      <div className="my-4 grid grid-cols-2 gap-2" role="group" aria-label="Side">
        <button type="button" aria-pressed={yes} onClick={() => setSide(Side.Yes)} className={`font-display rounded-xl border py-2 font-semibold ${yes ? "border-yes bg-yes/15" : "border-line text-muted hover:border-muted"}`}>
          Yes {cents(market.chance)}
        </button>
        <button type="button" aria-pressed={!yes} onClick={() => setSide(Side.No)} className={`font-display rounded-xl border py-2 font-semibold ${!yes ? "border-no bg-no/15" : "border-line text-muted hover:border-muted"}`}>
          No {cents(1 - market.chance)}
        </button>
      </div>
      <AmountInput label="Spend" value={text} onChange={setText} />
      <div className="mt-2 flex gap-2">
        {["1", "5", "10", "25"].map((v) => (
          <Chip key={v} on={text === v} onClick={() => setText(v)}>
            ${v}
          </Chip>
        ))}
      </div>
      <dl className="mt-4">
        <Row label="You get">{tickets == null ? "–" : `${tickets.toFixed(2)} tickets`}</Row>
        <Row label="Average price, fee included">{tickets == null || !amount ? "–" : cents(toDollars(amount) / tickets)}</Row>
        <Row label="Pays if you're right">{tickets == null ? "–" : usd(tickets)}</Row>
        <Row label="Most you can lose">{amount ? usd(toDollars(amount)) : "–"}</Row>
      </dl>
      {(problem || tooMuch) && <p className="mt-2 text-sm text-no">{tooMuch ? "That's more than your balance." : problem}</p>}
      <div className="mt-4">
        <PrimaryButton tone={yes ? "yes" : "no"} busy={busy} disabled={current == null || tooMuch || !!problem || balance == null} onClick={buy}>
          Buy {yes ? "Yes" : "No"}
        </PrimaryButton>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        Decided by {sourceOf(asset)}'s average price over the last {Math.round(market.window / 60)} minutes before the deadline.
        {market.fair != null && <> The model puts Yes at {percent(market.fair)}.</>}
      </p>
    </Card>
  );
}
