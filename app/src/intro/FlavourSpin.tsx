// One ticket that spins as you scroll. Each half turn swaps the colour, the word behind it, the
// label and the numbers: Yes against No, then selling back, then using No as cover.
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useRef, useState, type CSSProperties } from "react";
import { Outcome, type MarketRow } from "../lib/chain.ts";
import { cents, priceText } from "../lib/format.ts";
import { reducedMotion, scrollTo } from "../lib/scroll.ts";

interface Flavour {
  word: string;
  colour: string;
  /** What the ticket says. */
  label: string;
  stub: string;
  /** The big number, and what it is. */
  number: string;
  about: string;
  text: string;
  /** Drawn in a 24 by 24 box, and scattered around the ticket. */
  icon: string;
}

function flavours(rows: MarketRow[] | null): Flavour[] {
  const now = Date.now() / 1000;
  const open = (rows ?? []).filter((m) => m.asset === "XLM" && m.outcome === Outcome.Open && m.tradingEnds > now);
  const [market] = open.toSorted((a, b) => Math.abs(a.chance - 0.5) - Math.abs(b.chance - 0.5));
  const [chance, line] = market ? [market.chance, `$${priceText(market.level)}`] : [0.48, "$0.1115"];
  return [
    { word: "YES", colour: "#4d8dff", label: "Yes", stub: `XLM at or above ${line}`, number: cents(chance), about: "a Yes ticket now", text: "You think the price ends above the line. If it does, every Yes ticket pays $1.", icon: "M5 15 L12 8 L19 15" },
    { word: "NO", colour: "#ff5c63", label: "No", stub: `XLM below ${line}`, number: cents(1 - chance), about: "a No ticket now", text: "You think it ends below. If it does, every No ticket pays $1. Yes and No always add up to a dollar.", icon: "M5 9 L12 16 L19 9" },
    { word: "SELL", colour: "#ffd166", label: "Sell back", stub: "Before trading ends", number: "$9.60", about: "back right away, from a $10 ticket", text: "Changed your mind? Sell to the pool at the price right now. You don't have to wait for the end.", icon: "M8 5 L4 9 L8 13 M4 9 H15 A5 5 0 0 1 15 19 H9" },
    { word: "COVER", colour: "#2fd08a", label: "Cover", stub: "XLM below $0.1085 on Friday", number: "$49.87", about: "if XLM ends below $0.1085, for $12.54", text: "Hold XLM? A No ticket pays when the price drops, so it makes up for some of what you'd lose.", icon: "M12 3 L19 6 V12 C19 16 16 19 12 21 C8 19 5 16 5 12 V6 Z" },
  ];
}

/** Where the small shapes float: across, down (in % of the screen), size and turn. */
const FLOATERS = [
  [9, 20, 64, -14], [20, 62, 44, 18], [31, 12, 38, 8], [36, 80, 34, -22],
  [66, 16, 46, 20], [72, 74, 58, -10], [86, 30, 72, 14], [92, 66, 40, -18],
]; // prettier-ignore

/** Degrees the ticket is turned away at rest, so it looks solid. */
const REST = 14;

/** Holds still at each side, then turns quickly to the next. */
function turned(progress: number, last: number) {
  const at = progress * last;
  const side = Math.min(last - 1, Math.floor(at));
  const k = Math.min(1, Math.max(0, (at - side - 0.22) / 0.56));
  return side + k * k * (3 - 2 * k);
}

export function FlavourSpin({ rows }: { rows: MarketRow[] | null }) {
  const track = useRef<HTMLDivElement>(null);
  const sides = flavours(rows);
  const last = sides.length - 1;
  const [turn, setTurn] = useState(0);

  useGSAP(() => {
    if (reducedMotion()) return;
    const state = { progress: 0 };
    gsap.to(state, {
      progress: 1,
      ease: "none",
      onUpdate: () => setTurn(turned(state.progress, last)),
      scrollTrigger: { trigger: track.current, start: "top top", end: "bottom bottom", scrub: 0.5 },
    });
  });

  if (reducedMotion()) return <StillSides sides={sides} />;

  const now = Math.round(turn);
  const side = sides[now];
  const goTo = (i: number) => {
    if (!track.current) return;
    const { top, height } = track.current.getBoundingClientRect();
    scrollTo(top + scrollY + ((height - innerHeight) * i) / last, true);
  };
  /** How far the turn to the next side has got. The next colour opens as a circle behind the ticket. */
  const from = Math.floor(turn);
  const part = turn - from;

  return (
    <section ref={track} aria-label="Yes, No, selling and cover" className="relative h-[360svh] text-ink">
      <div className="sticky top-0 h-svh overflow-hidden" style={{ background: sides[from].colour }}>
        {/* Big enough at full size to cover the corners. Scaling it is cheap; clipping would repaint. */}
        {from < last && <div className="absolute top-[48%] left-1/2 size-[160vmax] rounded-full will-change-transform" style={{ background: sides[from + 1].colour, transform: `translate(-50%, -50%) scale(${part})` }} />}

        {sides.map(({ word }, i) => (
          <p
            key={word}
            aria-hidden="true"
            className="font-display absolute inset-x-0 top-[37%] text-center md:top-[46%] leading-none font-bold tracking-tighter whitespace-nowrap text-white/35 will-change-transform select-none"
            style={{ fontSize: `min(${132 / word.length}vw, 78svh)`, transform: `translateY(calc(-50% + ${(i - turn) * 105}svh))`, visibility: Math.abs(i - turn) < 1 ? "visible" : "hidden" }}
          >
            {word}
          </p>
        ))}

        {FLOATERS.map(([left, top, size, tilt], i) => (
          <svg
            key={i}
            aria-hidden="true"
            viewBox="0 0 24 24"
            className={`absolute will-change-transform ${i % 2 ? "max-md:hidden" : ""}`}
            style={{ left: `${left}%`, top: `${top}%`, width: size, height: size, transform: `translate(-50%, ${((turn * (i % 3 ? -70 : 55)) % 140) * (i % 2 ? 1 : -1)}px) rotate(${tilt + turn * (i % 2 ? 360 : -360)}deg)` }}
          >
            <path d={side.icon} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ))}

        <div className="absolute inset-x-0 top-[37%] flex md:top-[46%] -translate-y-1/2 justify-center [perspective:1400px]">
          <div className="absolute top-[16%] h-full w-[min(37svh,56vw,344px)] will-change-transform" style={{ background: "radial-gradient(closest-side, rgb(0 0 0 / 0.42), transparent)", transform: `scale(${0.55 + 0.95 * Math.abs(Math.cos((turn - REST / 180) * Math.PI))}, 1.25)` }} />
          <Ticket sides={sides} turn={turn} />
        </div>

        <div className="absolute inset-x-0 bottom-0 mx-auto flex max-w-[1500px] flex-wrap items-end justify-between gap-x-10 gap-y-3 px-5 pb-6 sm:px-8 lg:px-12 lg:pb-10">
          <p className="leading-none">
            <span className="font-display block text-5xl font-bold tracking-tight md:text-7xl">{side.number}</span>
            <span className="mt-2 block font-medium md:text-lg">{side.about}</span>
          </p>
          <div className="flex w-full flex-col gap-4 md:w-auto md:max-w-md md:items-end">
            <p className="min-h-[4.2em] text-lg leading-snug font-medium text-pretty md:text-right md:text-xl">{side.text}</p>
            <div className="flex gap-2">
              {sides.map(({ label, colour }, i) => (
                <button key={label} type="button" aria-label={label} aria-current={i === now ? "true" : undefined} onClick={() => goTo(i)} className="grid size-9 place-items-center rounded-full">
                  <span className={`block rounded-full border-2 border-ink transition-all ${i === now ? "size-7" : "size-5"}`} style={{ background: colour }} />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** A card with thickness. The face you can't see is relabelled while it's turned away. */
function Ticket({ sides, turn }: { sides: Flavour[]; turn: number }) {
  // It rests a little turned, so its edge comes round slightly after the halfway point.
  const nearest = Math.round(turn - REST / 180);
  const [front, back] = nearest % 2 ? [sides[nearest + 1] ?? sides[nearest - 1], sides[nearest]] : [sides[nearest], sides[nearest + 1] ?? sides[nearest - 1]];
  const lean = Math.sin((turn % 1) * Math.PI);
  return (
    <div className="relative aspect-[2/3] w-[min(37svh,56vw,344px)] [transform-style:preserve-3d]" style={{ transform: `rotateZ(${-7 + lean * 11}deg) rotateX(${6 - lean * 4}deg) rotateY(${turn * 180 - REST}deg) scale(${1 - lean * 0.06})` }}>
      {/* Thin layers between the two faces make its edge. */}
      {[-6, -2, 2, 6].map((z) => (
        <Shape key={z} fill="#26343d" style={{ transform: `translateZ(${z}px)` }} />
      ))}
      <Face side={front} style={{ transform: "translateZ(8px)" }} />
      <Face side={back} style={{ transform: "rotateY(180deg) translateZ(8px)" }} />
    </div>
  );
}

/** A ticket's outline: rounded, with a bite out of each side where the stub tears off. */
function Shape({ fill, className = "", style }: { fill: string; className?: string; style?: CSSProperties }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 200 300" className={`absolute inset-0 h-full w-full ${className}`} style={style}>
      <path fill={fill} d="M15 0 H185 A15 15 0 0 1 200 15 V203 A9 9 0 0 0 200 221 V285 A15 15 0 0 1 185 300 H15 A15 15 0 0 1 0 285 V221 A9 9 0 0 0 0 203 V15 A15 15 0 0 1 15 0 Z" />
    </svg>
  );
}

function Face({ side, style }: { side: Flavour; style: CSSProperties }) {
  return (
    <div aria-hidden="true" className="absolute inset-0 flex flex-col p-[8%] text-foreground will-change-transform [backface-visibility:hidden]" style={style}>
      <Shape fill="var(--color-background)" className="-z-10" />
      <div className="flex items-center justify-between">
        <img src="./icon.svg" width="34" height="34" alt="" />
        <span className="font-display font-semibold">closeline</span>
      </div>
      <div className="font-display mt-auto leading-[0.9] font-bold tracking-tight text-balance" style={{ color: side.colour, fontSize: side.label.length > 3 ? "min(9.5svh, 14.5vw, 88px)" : "min(13svh, 20vw, 120px)" }}>
        {side.label}
      </div>
      <p className="mt-3 text-sm leading-tight text-foreground/85 md:text-lg">{side.stub}</p>
      <div className="mt-[9%] flex items-end justify-between border-t-2 border-dashed border-muted/50 pt-[9%]">
        <span className="font-display text-2xl leading-none font-semibold md:text-3xl">{side.number}</span>
        <span className="h-7 w-16 bg-[repeating-linear-gradient(90deg,currentColor_0_2px,transparent_2px_4px,currentColor_4px_8px,transparent_8px_11px)]" />
      </div>
    </div>
  );
}

/** The same four sides, side by side, for people who prefer less motion. */
function StillSides({ sides }: { sides: Flavour[] }) {
  return (
    <ul className="mx-auto grid max-w-6xl gap-4 px-4 py-16 text-ink sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
      {sides.map((side) => (
        <li key={side.word} className="flex flex-col rounded-[28px] p-6" style={{ background: side.colour }}>
          <h3 className="font-display text-4xl font-bold">{side.label}</h3>
          <p className="mt-3 text-lg leading-snug">{side.text}</p>
          <p className="font-display mt-auto pt-6 text-3xl font-bold">{side.number}</p>
          <p>{side.about}</p>
        </li>
      ))}
    </ul>
  );
}
