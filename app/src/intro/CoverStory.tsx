import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useRef, useState } from "react";
import { txUrl } from "../lib/chain.ts";
import { priceText, usd } from "../lib/format.ts";
import { reducedMotion } from "../lib/scroll.ts";
import { Reveal, ScrollWords } from "./kit.tsx";

/** Cover we really bought on testnet on December 22, 2026: NO tickets on XLM at or above $0.1085. */
const BOUGHT = {
  held: 500,
  spot: 0.11418,
  level: 0.1085,
  cost: 12.54,
  pays: 49.87,
  hash: "c1c0a33a4085b1b049743d29f46439a48c2beb322b49792bd2a1c020f12bee23",
};
const [LOW, HIGH] = [0.095, 0.125];
/** Where the slider starts, and where it slides itself to, once. */
const [START, REST] = [0.122, 0.103];

const holding = (end: number) => (BOUGHT.held * end) / BOUGHT.spot;
const covered = (end: number) => holding(end) - BOUGHT.cost + (end < BOUGHT.level ? BOUGHT.pays : 0);

const COMPARE = [
  ["Dips, then recovers", "Nothing happens. Only the end counts.", "You're sold at the dip", "Keeps running"],
  ["Known cost up front", "Yes", "No, a fast fall can skip your price", "No, funding changes"],
  ["Can be liquidated", "No", "No", "Yes, if the price jumps"],
  ["You keep the gains", "Yes, less what it cost", "Until it triggers", "No, the short cancels them"],
] as const;

export function CoverStory({ onOpen }: { onOpen: () => void }) {
  const [end, setEnd] = useState(() => (reducedMotion() ? REST : START));
  const card = useRef<HTMLDivElement>(null);
  const demo = useRef<gsap.core.Tween | null>(null);
  // Drags itself down once, to show what it does. Stops for good when someone takes over.
  useGSAP(() => {
    if (reducedMotion()) return;
    const at = { end: START };
    demo.current = gsap.to(at, { end: REST, duration: 2.4, ease: "power2.inOut", onUpdate: () => setEnd(at.end), scrollTrigger: { trigger: card.current, start: "top 55%", once: true } });
  });
  const [alone, withCover] = [holding(end), covered(end)];
  const paid = end < BOUGHT.level;
  return (
    <>
      <ScrollWords text="Paid in XLM, with rent due Friday?" />
      <Reveal>
        <p className="mx-auto mt-5 max-w-2xl text-center text-lg text-muted">
          Say you hold $500 of XLM and can't afford a bad week. Closeline sells cover: pay a little now, and get paid if XLM ends the week below a price you choose.
        </p>
      </Reveal>
      <Reveal className="mt-12">
        <div ref={card} className="grid gap-8 rounded-[28px] border border-line bg-surface p-6 md:p-10 lg:grid-cols-[1fr_1.15fr]">
          <div className="flex flex-col">
            <label htmlFor="cover-end" className="text-muted">
              Drag to where XLM ends on Friday
            </label>
            <p className="font-display mt-1 text-5xl font-semibold">${end.toFixed(3)}</p>
            <p className="mt-1 text-muted">
              {end >= BOUGHT.spot ? "Up" : "Down"} {Math.abs((end / BOUGHT.spot - 1) * 100).toFixed(0)}% from ${priceText(BOUGHT.spot)}
            </p>
            <input id="cover-end" type="range" className="mt-4 h-8 w-full accent-yes" min={LOW} max={HIGH} step={0.001} value={end} aria-valuetext={`$${end.toFixed(3)}`} onPointerDown={() => demo.current?.kill()} onChange={(e) => {
                demo.current?.kill();
                setEnd(Number(e.target.value));
              }} />
            <dl className="mt-6 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-surface-2 p-3 sm:p-4">
                <dt className="text-sm text-muted">Just holding</dt>
                <dd className="font-display mt-1 text-2xl font-semibold sm:text-3xl">{usd(alone)}</dd>
              </div>
              <div className="rounded-2xl bg-yes p-3 text-ink sm:p-4">
                <dt className="text-sm font-medium">With cover</dt>
                <dd className="font-display mt-1 text-2xl font-semibold sm:text-3xl">{usd(withCover)}</dd>
              </div>
            </dl>
            <p className="mt-5 min-h-21 text-lg">
              {paid
                ? `The cover paid ${usd(BOUGHT.pays)}. You're ${usd(withCover - alone)} better off than without it.`
                : end < BOUGHT.spot
                  ? `XLM stayed above $${BOUGHT.level}, so the cover paid nothing. It cost you ${usd(BOUGHT.cost)}, like insurance you didn't need.`
                  : `No payout needed. You keep the gain, less the ${usd(BOUGHT.cost)} the cover cost.`}
            </p>
          </div>
          <Payoff end={end} />
        </div>
        <p className="mx-auto mt-4 max-w-3xl text-center text-sm text-muted">
          These are the terms of cover we bought on testnet on December 22: {usd(BOUGHT.cost)} for {usd(BOUGHT.pays)} if XLM ends December 25 below ${BOUGHT.level}.{" "}
          <a className="text-foreground underline underline-offset-4" href={txUrl(BOUGHT.hash)} target="_blank" rel="noreferrer">
            See the transaction
          </a>
          . It pays all or nothing.
        </p>
      </Reveal>
      <Reveal className="mt-14">
        <div className="scroll-thin overflow-x-auto rounded-[28px] border border-line" tabIndex={0} role="region" aria-label="Cover compared with a stop-loss and a short">
          <table className="w-full min-w-[660px] table-fixed text-left">
            <colgroup>
              <col className="w-[17%]" />
              <col className="w-[28%]" />
              <col className="w-[28%]" />
              <col className="w-[27%]" />
            </colgroup>
            <thead>
              <tr className="font-display text-lg">
                <th className="p-4 md:px-6" />
                <th className="bg-yes/15 p-4 font-semibold md:px-6">Closeline cover</th>
                <th className="p-4 font-semibold md:px-6">Stop-loss order</th>
                <th className="p-4 font-semibold md:px-6">Shorting a perp</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map(([row, ours, stop, perp]) => (
                <tr key={row} className="border-t border-line align-top">
                  <th scope="row" className="p-4 font-normal text-muted md:px-6">
                    {row}
                  </th>
                  <td className="bg-yes/15 p-4 font-medium md:px-6">{ours}</td>
                  <td className="p-4 text-muted md:px-6">{stop}</td>
                  <td className="p-4 text-muted md:px-6">{perp}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Reveal>
      <Reveal className="mt-10 text-center">
        <button type="button" onClick={onOpen} className="font-display rounded-full bg-yes px-7 py-3.5 text-lg font-semibold text-ink hover:bg-[#6ba0ff]">
          Price cover for what you hold
        </button>
      </Reveal>
    </>
  );
}

/** What $500 of XLM is worth on Friday, with and without the cover. */
function Payoff({ end }: { end: number }) {
  const [width, height] = [340, 270];
  const box = { left: 42, right: 332, top: 14, bottom: 236 };
  const [lowest, highest] = [395, 560];
  const x = (p: number) => box.left + ((p - LOW) / (HIGH - LOW)) * (box.right - box.left);
  const y = (v: number) => box.bottom - ((v - lowest) / (highest - lowest)) * (box.bottom - box.top);
  const just = BOUGHT.level - 1e-9;
  const line = (points: [number, number][]) => points.map(([p, v], i) => `${i ? "L" : "M"}${x(p).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full self-center" role="img" aria-label={`Value of the holding against where XLM ends. Below $${BOUGHT.level} the covered line sits ${usd(BOUGHT.pays - BOUGHT.cost)} higher. Above it, ${usd(BOUGHT.cost)} lower.`}>
      {[400, 450, 500, 550].map((v) => (
        <g key={v}>
          <line x1={box.left} x2={box.right} y1={y(v)} y2={y(v)} className="stroke-line" />
          <text x={box.left - 8} y={y(v) + 4} fontSize="13" textAnchor="end" className="fill-muted">
            ${v}
          </text>
        </g>
      ))}
      <line x1={x(BOUGHT.level)} x2={x(BOUGHT.level)} y1={box.top} y2={box.bottom} className="stroke-muted" strokeDasharray="4 5" />
      <text x={x(BOUGHT.level)} y={box.bottom + 18} fontSize="13" textAnchor="middle" className="fill-foreground">
        your level, ${BOUGHT.level}
      </text>
      <text x={box.left} y={box.bottom + 18} fontSize="13" className="fill-muted">
        ${LOW}
      </text>
      <text x={box.right} y={box.bottom + 18} fontSize="13" textAnchor="end" className="fill-muted">
        ${HIGH}
      </text>
      <path d={line([[LOW, holding(LOW)], [HIGH, holding(HIGH)]])} fill="none" className="stroke-muted" strokeWidth="2.5" />
      <path d={line([[LOW, covered(LOW)], [just, covered(just)]])} fill="none" className="stroke-yes" strokeWidth="4" strokeLinecap="round" />
      <path d={line([[BOUGHT.level, covered(BOUGHT.level)], [HIGH, covered(HIGH)]])} fill="none" className="stroke-yes" strokeWidth="4" strokeLinecap="round" />
      <text x={x(0.1065) - 12} y={y(covered(0.1065)) - 6} fontSize="14" fontWeight="600" textAnchor="end" className="fill-foreground">
        with cover
      </text>
      <text x={x(0.0985) + 8} y={y(holding(0.0985)) + 18} fontSize="14" className="fill-muted">
        just holding
      </text>
      <line x1={x(end)} x2={x(end)} y1={y(holding(end))} y2={y(covered(end))} className="stroke-foreground" strokeWidth="1.5" />
      <circle cx={x(end)} cy={y(holding(end))} r="6" className="fill-muted stroke-surface" strokeWidth="2" />
      <circle cx={x(end)} cy={y(covered(end))} r="8" className="fill-yes stroke-surface" strokeWidth="2" />
    </svg>
  );
}
