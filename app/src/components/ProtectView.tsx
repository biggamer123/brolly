import { useEffect, useMemo, useState } from "react";
import type { Act } from "../App.tsx";
import { Outcome, Side, costOf, type MarketRow } from "../lib/chain.ts";
import { look } from "../lib/assets.ts";
import { UNIT, parseUnits, percent, priceText, toDollars, usd, when } from "../lib/format.ts";
import { AmountInput, AssetBadge, Card, Chip, PrimaryButton, Row } from "./bits.tsx";

/**
 * Cover for something you hold: NO tickets on a level under today's price. Each pays $1 if the
 * asset ends below the level, so the payout can be sized to the loss.
 */
export function ProtectView({ rows, now, act, busy }: { rows: MarketRow[]; now: number; act: Act; busy: boolean }) {
  // Levels the price would have to fall to reach, longest cover first. Closer ones are coin flips.
  const usable = useMemo(
    () => rows.filter((m) => m.outcome === Outcome.Open && m.spot != null && m.level < m.spot && m.chance >= 0.6 && m.tradingEnds - now > 600).sort((a, b) => b.deadline - a.deadline || b.level - a.level),
    [rows, Math.floor(now / 30)], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const symbols = [...new Set(usable.map((m) => m.asset))];
  const [picked, setPicked] = useState<string | null>(null);
  const symbol = picked && symbols.includes(picked) ? picked : symbols[0];
  const choices = usable.filter((m) => m.asset === symbol);
  const [marketId, setMarketId] = useState<number | null>(null);
  const market = choices.find((m) => m.id === marketId) ?? choices[0];
  const [holding, setHolding] = useState("500");
  const held = parseUnits(holding);

  // How much is lost if the price ends right at the level, plus a 5% further fall as headroom.
  const drop = market ? 1 - market.level / market.spot! : 0;
  const cover = held && market ? BigInt(Math.round(Number(held) * Math.min(1, drop + 0.05))) : null;

  const [cost, setCost] = useState<{ units: bigint; key: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const key = `${market?.id}|${cover}`;
  useEffect(() => {
    setProblem(null);
    if (!market || !cover || cover < BigInt(UNIT / 10)) return;
    let stale = false;
    const timer = setTimeout(() => {
      costOf(market.id, Side.No, cover, 1 - market.chance)
        .then((units) => !stale && setCost({ units, key }))
        .catch((e: Error) => !stale && setProblem(e.message));
    }, 350);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const price = cost?.key === key ? cost.units : null;
  // A ticket should cost about its chance of paying. A pool too small for this much cover charges more.
  const each = price != null && cover ? Number(price) / Number(cover) : null;
  const thin = each != null && market != null && each > (1 - market.chance) * 1.2 + 0.03;

  if (!market) {
    return (
      <Card>
        <h1 className="font-display text-2xl font-semibold">Protect what you hold</h1>
        <p className="mt-2 text-muted">No market has a level far enough under today's price right now. Launch one and it will show up here.</p>
      </Card>
    );
  }

  const buy = () =>
    act(async (wallet) => {
      // Spend exactly the cost shown. If the price has moved, cover may come out up to 2% smaller.
      const bought = await wallet.run((a) => a.buy(market.id, Side.No, price!, (cover! * 98n) / 100n));
      return { text: `You're covered: ${usd(toDollars(bought.value))} if ${market.asset} ends below ${priceText(market.level)}.`, hash: bought.hash };
    });

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card>
        <h1 className="font-display text-2xl font-semibold">Protect what you hold</h1>
        <p className="mt-2 max-w-xl text-muted">Pay a small amount now. If the price ends below your level, you get paid. The most you can lose is what the cover costs.</p>
        <h2 className="mt-6 mb-2 text-sm text-muted">I hold</h2>
        <div className="flex flex-wrap gap-2">
          {symbols.map((s) => (
            <Chip key={s} on={s === symbol} onClick={() => setPicked(s)}>
              {look(s).name}
            </Chip>
          ))}
        </div>
        <div className="mt-4 max-w-xs">
          <AmountInput label="Worth" value={holding} onChange={setHolding} />
        </div>
        <h2 className="mt-6 mb-2 text-sm text-muted">Cover me if it ends below</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {choices.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                aria-pressed={m.id === market.id}
                onClick={() => setMarketId(m.id)}
                className={`w-full rounded-2xl border px-4 py-3 text-left ${m.id === market.id ? "border-no bg-no/10" : "border-line hover:border-muted"}`}
              >
                <span className="font-display block text-lg font-semibold">{priceText(m.level)}</span>
                <span className="block text-sm text-muted">
                  {percent(1 - m.level / m.spot!, 1)} below now · {when(m.deadline)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="self-start">
        <div className="mb-4 flex items-center gap-3">
          <AssetBadge symbol={market.asset} />
          <div>
            <div className="font-display text-lg font-semibold">Your cover</div>
            <div className="text-sm text-muted">
              {market.asset} below {priceText(market.level)}
            </div>
          </div>
        </div>
        <dl>
          <Row label="Pays you">{cover ? usd(toDollars(cover)) : "–"}</Row>
          <Row label="Chance of paying">{percent(1 - market.chance)}</Row>
          <Row label="Decided">{when(market.deadline)}</Row>
          <Row label="Costs">{price != null ? usd(toDollars(price)) : problem ? "–" : "Working it out…"}</Row>
        </dl>
        <p className="mt-2 mb-4 text-sm text-muted">Sized to the fall to your level plus 5% more. It pays on the average price over the last {Math.round(market.window / 60)} minutes, all or nothing.</p>
        {thin && <p className="mb-3 rounded-xl bg-surface-2 px-3 py-2 text-sm">This pool is small for that much cover, so the price is well above the chance of paying. Try another level, or cover less.</p>}
        {problem && <p className="mb-3 text-sm text-no">{problem}</p>}
        <PrimaryButton tone="no" busy={busy} disabled={price == null} onClick={buy}>
          Buy cover
        </PrimaryButton>
      </Card>
    </div>
  );
}
