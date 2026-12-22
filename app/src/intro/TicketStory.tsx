// One ticket from start to finish, played by scrolling. The price path is made up. The chance and
// the sale value along it are worked out the way the contract works them out.
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useRef, useState } from "react";
import { cents, usd } from "../lib/format.ts";
import { normal } from "../lib/model.ts";
import { reducedMotion, scrollTo } from "../lib/scroll.ts";

const LEVEL = 0.11;
const SPENT = 10;
const FEE = 0.02;
/** Part of the scroll each step takes, as where it starts. */
const STEPS = [
  { from: 0, title: "Pick a price and a deadline", text: "Say, $0.110 for XLM at 6 PM on Friday. That's your line." },
  { from: 0.13, title: "Buy Yes or No", text: "The price is the chance. At 63¢, $10 buys 15.56 Yes tickets after the 2% fee." },
  { from: 0.26, title: "Hold it, or sell it back", text: "The chance moves with XLM. A dip can't close you out, and you can sell any time before trading ends." },
  { from: 0.68, title: "The contract takes an average", text: "Trading stops. For the last hour, the contract averages the oracle's prices, so one odd price can't decide it." },
  { from: 0.87, title: "Right? Every ticket pays $1", text: "The average ended above the line, so Yes wins: $15.56 for $10. If it had ended below, you'd have lost the $10 and nothing more." },
];

/** How far XLM is from the line, in typical moves, from buying (0) to the end of the last hour (1.2). */
const PATH: [number, number][] = [
  [0, 0.34], [0.1, 0.55], [0.22, 0.24], [0.34, -0.18], [0.44, -0.42], [0.55, -0.24], [0.66, 0.12], [0.78, 0.34], [0.9, 0.52], [1, 0.4], [1.07, 0.56], [1.13, 0.36], [1.2, 0.5],
]; // prettier-ignore
const AVERAGE = 0.46;
/** Prices in the time it takes the distance to go from 0 to 1. */
const TICKS = 60;

function distanceAt(t: number) {
  const i = Math.max(1, PATH.findIndex(([at]) => at >= t));
  const [[t0, d0], [t1, d1]] = [PATH[i - 1], PATH[i]];
  const k = (t - t0) / (t1 - t0);
  // A little fixed noise, so it looks like a price and not a curve.
  const [n, part] = [Math.floor(t * TICKS), (t * TICKS) % 1];
  return d0 + (d1 - d0) * k + jitter(n) * (1 - part) + jitter(n + 1) * part;
}
/** The same "random" step every time, from -0.09 to 0.09. None at the start. */
function jitter(n: number) {
  const wave = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return n ? (wave - Math.floor(wave) - 0.5) * 0.18 : 0;
}
const SAMPLES = Array.from({ length: 1.2 * TICKS + 1 }, (_, i) => i / TICKS);
const DISTANCES = SAMPLES.map(distanceAt);

const x = (t: number) => 3 + t * 75;
const y = (distance: number) => 50 - distance * 62;
const between = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)));

export function TicketStory() {
  const track = useRef<HTMLDivElement>(null);
  const still = reducedMotion();
  const [progress, setProgress] = useState(still ? 1 : 0);

  useGSAP(() => {
    if (still) return;
    const state = { progress: 0 };
    gsap.to(state, {
      progress: 1,
      ease: "none",
      onUpdate: () => setProgress(state.progress),
      scrollTrigger: { trigger: track.current, start: "top top", end: "bottom bottom", scrub: 0.4 },
    });
  });

  const step = STEPS.findLastIndex((s) => progress >= s.from);
  /** Scroll to where a step begins. */
  const goTo = (i: number) => {
    if (!track.current || still) return;
    const { top, height } = track.current.getBoundingClientRect();
    scrollTo(top + scrollY + (height - innerHeight) * (STEPS[i].from + 0.05), true);
  };

  return (
    <div ref={track} className={still ? "" : "h-[420svh]"}>
      <div className={still ? "py-10" : "sticky top-0 flex h-svh items-center"}>
        <div className="mx-auto grid h-full max-h-[760px] w-full max-w-6xl grid-rows-[1fr_auto] gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[1.35fr_1fr] lg:grid-rows-1 lg:items-center lg:gap-12 lg:py-16">
          <Scene progress={progress} step={step} still={still} />
          <ol className="grid lg:block">
            {STEPS.map(({ title, text }, i) => {
              const on = still || i === step;
              return (
                // On a phone the steps share one spot and take turns. On a wide screen they're a list.
                <li key={title} className={`transition-opacity duration-300 lg:border-t lg:border-line lg:py-4 lg:opacity-100 ${still ? "" : "max-lg:[grid-area:1/1]"} ${on ? "" : "max-lg:pointer-events-none max-lg:opacity-0"}`}>
                  <button type="button" onClick={() => goTo(i)} aria-current={on && !still ? "step" : undefined} className={`font-display block text-left text-2xl leading-tight font-semibold transition-colors ${on ? "" : "text-muted hover:text-foreground"}`}>
                    {i + 1}. {title}
                  </button>
                  <div className={`grid transition-[grid-template-rows,opacity] duration-300 max-lg:grid-rows-[1fr] ${on ? "grid-rows-[1fr]" : "grid-rows-[0fr] lg:opacity-0"}`}>
                    <p className="overflow-hidden text-lg text-muted">
                      <span className="block min-h-24 pt-2 lg:min-h-0">{text}</span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>
  );
}

function Scene({ progress, step, still }: { progress: number; step: number; still: boolean }) {
  const line = between(progress, 0.01, 0.1);
  const bought = progress >= 0.15;
  const time = between(progress, STEPS[2].from, 0.68) + 0.2 * between(progress, 0.7, 0.86);
  const last = Math.max(1, SAMPLES.findLastIndex((t) => t <= time));
  const distance = distanceAt(time);
  const path = `${SAMPLES.slice(0, last).map((t, i) => `${i ? "L" : "M"}${x(t).toFixed(2)} ${y(DISTANCES[i]).toFixed(2)}`).join(" ")} L${x(time).toFixed(2)} ${y(distance).toFixed(2)}`;
  const chance = normal(distance / Math.sqrt(Math.max(0, 1 - time) + 0.05));
  const tickets = (SPENT * (1 - FEE)) / 0.63;
  const closing = progress >= STEPS[3].from;
  const paid = step === 4;
  const shown = bought && progress > STEPS[2].from ? chance : 0.63;

  return (
    <div aria-hidden="true" className={`relative flex min-h-0 flex-col overflow-hidden rounded-[28px] border border-line bg-surface p-5 md:rounded-[36px] md:p-8 ${still ? "h-[480px]" : "h-full"}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-muted">{paid ? "Result" : closing ? "Trading has stopped" : "Chance of Yes"}</p>
          <p className={`font-display h-12 leading-none font-semibold md:h-18 md:text-7xl ${closing && !paid ? "text-4xl" : "text-5xl"} ${paid ? "text-up" : ""}`}>{paid ? "Yes" : closing ? "Averaging" : `${Math.round(shown * 100)}%`}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-muted">XLM</p>
          <p className="font-display text-2xl font-semibold md:text-3xl">${(LEVEL * (1 + distance * 0.03)).toFixed(4)}</p>
        </div>
      </div>

      <div className="relative mt-4 min-h-0 flex-1">
        <div className="absolute inset-x-0 top-0 h-1/2 bg-linear-to-b from-yes/25 to-yes/5" style={{ clipPath: `inset(0 ${100 - line * 100}% 0 0)` }} />
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-b from-no/5 to-no/25" style={{ clipPath: `inset(0 ${100 - line * 100}% 0 0)` }} />
        <div className="absolute inset-y-0 rounded-xl border-x border-foreground/25 bg-foreground/10" style={{ left: `${x(1)}%`, right: `${100 - x(1.2)}%`, opacity: between(progress, 0.68, 0.73) }} />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          <line x1="0" x2={line * 100} y1="50" y2="50" stroke="#fff" strokeOpacity="0.7" strokeWidth="2" strokeDasharray="7 8" vectorEffect="non-scaling-stroke" />
          {bought && <path d={path} fill="none" className="stroke-yes" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
          <line x1={x(1)} x2={x(1) + (x(1.2) - x(1)) * between(progress, 0.74, 0.86)} y1={y(AVERAGE)} y2={y(AVERAGE)} className="stroke-up" strokeWidth="4" vectorEffect="non-scaling-stroke" />
        </svg>
        <p className="absolute top-1/2 right-3 mt-2 text-sm" style={{ opacity: between(line, 0.3, 0.7) }}>
          Your line, $0.110
        </p>
        <p className="absolute top-2 -translate-x-1/2 text-sm whitespace-nowrap" style={{ left: `${(x(1) + x(1.2)) / 2}%`, opacity: between(progress, 0.7, 0.75) }}>
          last hour
        </p>
        <span className="absolute size-4 -translate-1/2 rounded-full bg-white shadow-[0_0_0_6px_rgb(77_141_255/0.35),0_0_30px_8px_rgb(77_141_255/0.55)]" style={{ left: `${x(bought ? time : 0)}%`, top: `${y(bought ? distance : 0.34)}%`, scale: between(progress, 0.05, 0.12) }} />
      </div>

      <div className="mt-4 flex min-h-17 items-center justify-between gap-3 rounded-2xl px-4 py-3 text-ink transition-colors duration-300 md:px-5" style={{ background: paid ? "var(--color-up)" : bought ? "var(--color-yes)" : "var(--color-surface-2)", color: bought ? undefined : "var(--color-muted)" }}>
        <span className="font-display text-lg leading-tight font-semibold">{bought ? "15.56 Yes tickets" : "No ticket yet"}</span>
        {bought && (
          <span className="text-right leading-tight">
            <span className="block text-sm">{paid ? "Paid out" : closing ? "No more trades" : `Sell now at ${cents(shown)}`}</span>
            {!(closing && !paid) && <span className="font-display text-xl font-semibold">{usd(paid ? tickets : tickets * shown * (1 - FEE))}</span>}
          </span>
        )}
      </div>
    </div>
  );
}
