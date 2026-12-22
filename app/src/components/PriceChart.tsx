import { useMemo, useState } from "react";
import { clock, priceText } from "../lib/format.ts";

export interface Point {
  t: number;
  price: number;
}

const W = 390;
const H = 160;
const PAD = { top: 14, right: 8, bottom: 24, left: 4 };

/** An asset's oracle price over time against a market's level. `points` is null if they couldn't be loaded. */
export function PriceChart({ points, ...rest }: { points: Point[] | null; level: number; label: string }) {
  if (points && points.length > 1) return <Plot points={points} {...rest} />;
  return <div className="flex h-40 items-center justify-center text-sm text-muted">{points ? "Loading the oracle's prices…" : "The price history isn't available right now."}</div>;
}

/** Hover or use the arrow keys to read a price. */
function Plot({ points, level, label }: { points: Point[]; level: number; label: string }) {
  const [at, setAt] = useState<number | null>(null);
  const plot = useMemo(() => {
    const prices = points.map((p) => p.price);
    const [min, max] = [Math.min(...prices), Math.max(...prices)];
    // Show the level when it's near enough not to flatten the line; otherwise say where it is.
    const spread = Math.max(max - min, max * 0.0005);
    const levelFits = level > min - 4 * spread && level < max + 4 * spread;
    const lo = Math.min(min, levelFits ? level : min) - spread * 0.15;
    const hi = Math.max(max, levelFits ? level : max) + spread * 0.15;
    const [t0, t1] = [points[0].t, points[points.length - 1].t];
    const x = (t: number) => PAD.left + ((t - t0) / (t1 - t0)) * (W - PAD.left - PAD.right);
    const y = (p: number) => PAD.top + (1 - (p - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
    return { x, y, levelFits, path: points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.price).toFixed(1)}`).join("") };
  }, [points, level]);

  const last = points[points.length - 1];
  const shown = at == null ? last : points[at];
  const pickNearest = (clientX: number, box: DOMRect) => {
    const target = ((clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(plot.x(p.t) - target) < Math.abs(plot.x(points[best].t) - target)) best = i;
    });
    setAt(best);
  };
  const levelY = plot.y(level);
  const labelAbove = levelY > PAD.top + 18;

  return (
    <figure>
      <figcaption className="mb-1 flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted">{label}</span>
        <span>
          <span className="font-display font-semibold">{priceText(shown.price)}</span> <span className="text-muted">at {clock(shown.t)}</span>
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-pan-y"
        role="img"
        tabIndex={0}
        aria-label={`${label}. ${priceText(points[0].price)} at ${clock(points[0].t)}, ${priceText(last.price)} at ${clock(last.t)}. The level is ${priceText(level)}.`}
        onPointerMove={(e) => pickNearest(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const from = at ?? points.length - 1;
          setAt(Math.min(points.length - 1, Math.max(0, from + (e.key === "ArrowLeft" ? -1 : 1))));
        }}
      >
        <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke="var(--color-line)" />
        {plot.levelFits ? (
          <>
            <line x1={PAD.left} x2={W - PAD.right} y1={levelY} y2={levelY} stroke="var(--color-muted)" strokeWidth="1.5" strokeDasharray="5 5" />
            <text x={PAD.left} y={labelAbove ? levelY - 6 : levelY + 16} fill="var(--color-muted)" stroke="var(--color-surface)" strokeWidth="4" paintOrder="stroke" fontSize="13">
              Level {priceText(level)}
            </text>
          </>
        ) : (
          <text x={PAD.left} y={level > last.price ? PAD.top + 2 : H - PAD.bottom - 8} fill="var(--color-muted)" fontSize="13">
            {level > last.price ? "↑" : "↓"} Level {priceText(level)}, off this chart
          </text>
        )}
        <path d={plot.path} fill="none" stroke="var(--color-foreground)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {at != null && <line x1={plot.x(shown.t)} x2={plot.x(shown.t)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--color-muted)" />}
        <circle cx={plot.x(shown.t)} cy={plot.y(shown.price)} r="4.5" fill="var(--color-foreground)" stroke="var(--color-surface)" strokeWidth="2" />
        <text x={PAD.left} y={H - 7} fill="var(--color-muted)" fontSize="12">
          {clock(points[0].t)}
        </text>
        <text x={W - PAD.right} y={H - 7} fill="var(--color-muted)" fontSize="12" textAnchor="end">
          {clock(last.t)}
        </text>
      </svg>
    </figure>
  );
}
