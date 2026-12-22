import { useMemo, useState } from "react";
import { AssetBadge } from "../components/bits.tsx";
import { look } from "../lib/assets.ts";
import type { Asset, MarketRow } from "../lib/chain.ts";
import { cents, priceText, usd } from "../lib/format.ts";
import { fairChance } from "../lib/model.ts";
import { useTween } from "./kit.tsx";

const HOUR = 3_600;
const YEAR = 31_557_600;
const FEE = 0.02;
const SPANS = [
  { label: "1 day", phrase: "a day from now", secs: 24 * HOUR },
  { label: "3 days", phrase: "3 days from now", secs: 72 * HOUR },
  { label: "1 week", phrase: "a week from now", secs: 168 * HOUR },
];
const FIRST = ["XLM", "BTC", "ETH", "NVDAx", "TSLAx", "GOLD"];

/** A pretend ticket at live prices, using the same formula the contract opens markets with. */
export function Playground({ assets, rows, onOpen }: { assets: Map<string, Asset>; rows: MarketRow[] | null; onOpen: () => void }) {
  const spots = useMemo(() => {
    const live = new Map<string, number>();
    for (const m of rows ?? []) if (m.spot != null) live.set(m.asset, m.spot);
    return live;
  }, [rows]);
  const symbols = [...FIRST.filter((s) => spots.has(s)), ...[...spots.keys()].filter((s) => !FIRST.includes(s))];
  const [picked, setPicked] = useState("XLM");
  const [span, setSpan] = useState(SPANS[0]);
  /** The level, in typical moves from today's price, so it still makes sense when the asset changes. */
  const [distance, setDistance] = useState(0.4);
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [spend, setSpend] = useState(10);

  const symbol = spots.has(picked) ? picked : symbols[0];
  const asset = assets.get(symbol);
  const spot = spots.get(symbol);
  if (!asset || spot == null) {
    return <div className="flex min-h-[560px] items-center justify-center rounded-[28px] border border-line bg-surface p-8 text-muted">{rows ? "The oracle's prices are paused right now. Try again soon." : "Loading live prices from Stellar…"}</div>;
  }

  const secs = span.secs - HOUR + HOUR / 3;
  const move = asset.sigma * Math.sqrt(secs / YEAR);
  const step = niceStep((spot * move * 3.7) / 80);
  const [min, max] = [Math.ceil((spot * Math.exp(-1.85 * move)) / step), Math.floor((spot * Math.exp(1.85 * move)) / step)];
  const notch = Math.min(max, Math.max(min, Math.round((spot * Math.exp(distance * move)) / step)));
  const level = Number((notch * step).toPrecision(12));
  const yes = fairChance(spot, level, asset.sigma, 0, span.secs, HOUR);
  const chance = side === "yes" ? yes : 1 - yes;
  const payout = (spend * (1 - FEE)) / chance;
  const name = look(symbol).name;
  const gap = Math.abs(level / spot - 1);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="flex flex-col rounded-[28px] border border-line bg-surface p-6 md:p-8">
        <h3 className="text-sm font-medium text-muted">Pick an asset</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {symbols.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === symbol}
              onClick={() => setPicked(s)}
              className={`flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm ${s === symbol ? "border-foreground bg-foreground text-ink" : "border-line hover:border-muted"}`}
            >
              <AssetBadge symbol={s} size={26} />
              {look(s).name}
            </button>
          ))}
        </div>
        <h3 className="mt-6 text-sm font-medium text-muted">Pick a deadline</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {SPANS.map((s) => (
            <button
              key={s.label}
              type="button"
              aria-pressed={s === span}
              onClick={() => setSpan(s)}
              className={`rounded-full border px-3.5 py-1.5 text-sm ${s === span ? "border-foreground bg-foreground text-ink" : "border-line hover:border-muted"}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="mt-6 flex items-baseline justify-between text-sm font-medium text-muted">
          <label htmlFor="try-level">Drag the price</label>
          <span>now ${priceText(spot)}</span>
        </div>
        <input
          id="try-level"
          type="range"
          className="mt-3 h-8 w-full accent-yes"
          min={min}
          max={max}
          value={notch}
          aria-valuetext={`$${priceText(level)}`}
          onChange={(e) => setDistance(Math.log((Number(e.target.value) * step) / spot) / move)}
        />
        <div className="mt-5 rounded-2xl bg-surface-2 p-5">
          <p className="font-display text-xl leading-snug font-semibold md:text-2xl">
            “Will {name} be at or above ${priceText(level)} {span.phrase}?”
          </p>
          <p className="mt-2 text-sm text-muted">
            {gap < 0.0005 ? "That's today's price, so it's close to a coin flip." : level > spot ? `It has to rise ${(gap * 100).toFixed(1)}% for Yes to win.` : `It can fall ${(gap * 100).toFixed(1)}% and Yes still wins.`}
          </p>
        </div>
        <h3 className="mt-6 text-sm font-medium text-muted">Pretend to spend</h3>
        <div className="mt-3 flex gap-2">
          {[5, 10, 25].map((amount) => (
            <button
              key={amount}
              type="button"
              aria-pressed={amount === spend}
              onClick={() => setSpend(amount)}
              className={`rounded-full border px-4 py-1.5 text-sm ${amount === spend ? "border-foreground bg-foreground text-ink" : "border-line hover:border-muted"}`}
            >
              ${amount}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col rounded-[28px] border border-line bg-surface-2 p-6 md:p-8">
        <Curve spot={spot} level={level} move={move} yes={yes} />
        <div className="mt-5 grid grid-cols-2 gap-3">
          <SideButton on={side === "yes"} label="Yes" price={cents(yes)} color="bg-yes" onClick={() => setSide("yes")} />
          <SideButton on={side === "no"} label="No" price={cents(1 - yes)} color="bg-no" onClick={() => setSide("no")} />
        </div>
        <p className="mt-5 text-lg leading-snug">
          If you're right, you get about <strong>{usd(payout)}</strong>. If you're wrong, you lose the <strong>${spend}</strong> and nothing more.
        </p>
        <div className="mt-auto pt-6">
          <button type="button" onClick={onOpen} className="font-display w-full rounded-full bg-foreground py-3.5 text-lg font-semibold text-ink hover:bg-white">
            See the open markets
          </button>
        </div>
        <p className="mt-3 text-sm text-muted">Live prices, the contract's own formula, and its 2% fee. A big trade in a small pool gets a slightly worse price.</p>
      </div>
    </div>
  );
}

function SideButton({ on, label, price, color, onClick }: { on: boolean; label: string; price: string; color: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-2xl px-4 py-3 text-left text-ink ${color} ${on ? "outline-3 outline-offset-2 outline-foreground" : "opacity-55 hover:opacity-80"}`}>
      <span className="block text-sm font-medium">{label}</span>
      <span className="font-display block text-3xl font-semibold">{price}</span>
    </button>
  );
}

/** How likely each final price is, split at the level. */
function Curve({ spot, level, move, yes }: { spot: number; level: number; move: number; yes: number }) {
  const [width, height, base] = [330, 150, 126];
  const reach = 2.6;
  const x = (z: number) => ((z + reach) / (2 * reach)) * width;
  const y = (z: number) => base - Math.exp((-z * z) / 2) * 98;
  const at = useTween(Math.log(level / spot) / move + move / 2, 0.22);
  const shown = useTween(yes * 100, 0.22);
  const area = (from: number, to: number) => {
    const points = Array.from({ length: 61 }, (_, i) => from + ((to - from) * i) / 60);
    return `M${x(from)} ${base} ${points.map((z) => `L${x(z).toFixed(1)} ${y(z).toFixed(1)}`).join(" ")} L${x(to)} ${base} Z`;
  };
  return (
    <div>
      <p className="text-sm text-muted">Chance of Yes</p>
      <p className="font-display text-6xl leading-none font-semibold md:text-7xl">{Math.round(shown)}%</p>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 h-auto w-full" role="img" aria-label={`Every price it could end at. ${Math.round(yes * 100)}% of the outcomes are at or above $${priceText(level)}.`}>
        <path d={area(-reach, at)} className="fill-no" />
        <path d={area(at, reach)} className="fill-yes" />
        <line x1={x(at)} x2={x(at)} y1="14" y2={base} className="stroke-foreground" strokeWidth="2.5" />
        <line x1="0" x2={width} y1={base} y2={base} className="stroke-foreground" strokeWidth="1.5" />
        <text x="2" y={height - 6} fontSize="13" className="fill-muted">
          ends lower: No wins
        </text>
        <text x={width - 2} y={height - 6} fontSize="13" textAnchor="end" className="fill-muted">
          ends higher: Yes wins
        </text>
      </svg>
    </div>
  );
}

/** The nearest 1, 2 or 5 times a power of ten. */
function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw));
  const lead = raw / power;
  return (lead < 1.5 ? 1 : lead < 3.5 ? 2 : lead < 7.5 ? 5 : 10) * power;
}
