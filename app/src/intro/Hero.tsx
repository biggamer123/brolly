// The opening screen is the product: XLM's real last day, the ways the next one could go, and a
// line to drag through them.
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { contractUrl, deployment, pricesAt, type Asset, type MarketRow } from "../lib/chain.ts";
import { cents, priceText } from "../lib/format.ts";
import { fairChance } from "../lib/model.ts";
import { reducedMotion } from "../lib/scroll.ts";
import SplitText from "../vendor/react-bits/SplitText.tsx";
import { POINTS, THREADS, makeThreads } from "./futures.ts";

const REPO = "https://github.com/biggamer123/closeline-stellar";
const DAY = 86_400;
const HOUR = 3_600;
/** The chart shows this many typical moves above and below today's price. */
const REACH = 2.95;
/** The line can go this far. Beyond it, the contract refuses the market as a long shot. */
const LIMIT = 1.8;
/** Used until the real price arrives. */
const FALLBACK = { spot: 0.11, sigma: 0.9 };

interface Props {
  assets: Map<string, Asset>;
  rows: MarketRow[] | null;
  onOpen: () => void;
  onExplain: () => void;
}

export function Hero({ assets, rows, onOpen, onExplain }: Props) {
  const xlm = assets.get("XLM");
  const live = rows?.find((m) => m.asset === "XLM" && m.spot != null)?.spot ?? null;
  const spot = live ?? FALLBACK.spot;
  const move = (xlm?.sigma ?? FALLBACK.sigma) * Math.sqrt((DAY - HOUR + HOUR / 3) / (365.25 * DAY));

  /** Where the line is, in typical one-day moves from today's price. */
  const [line, setLine] = useState(() => (reducedMotion() ? 0.35 : 1.5));
  const level = Number((spot * Math.exp(line * move)).toPrecision(4));
  const yes = fairChance(spot, level, xlm?.sigma ?? FALLBACK.sigma, 0, DAY, HOUR);

  // The last day, hour by hour, as distances from today's price.
  const [past, setPast] = useState<number[] | null>(null);
  useEffect(() => {
    if (!xlm || live == null || past) return;
    let gone = false;
    const latest = Math.floor(Date.now() / 1000 / xlm.resolution - 1) * xlm.resolution;
    const times = Array.from({ length: 19 }, (_, i) => latest - (18 - i) * HOUR);
    pricesAt(xlm, times)
      .then((found) => !gone && found.size > 8 && setPast([...times.flatMap((t) => (found.has(t) ? [Math.log(Number(found.get(t)) / 10 ** xlm.decimals / live) / move] : [])), 0]))
      .catch(() => {}); // The picture works without it.
    return () => {
      gone = true;
    };
  }, [xlm, live]); // eslint-disable-line react-hooks/exhaustive-deps

  // The line slides into place once, to show that it moves. A touch takes over for good.
  const intro = useRef<gsap.core.Tween | null>(null);
  useGSAP(() => {
    if (reducedMotion()) return;
    const at = { line: 1.5 };
    intro.current = gsap.to(at, { line: 0.35, duration: 2.2, delay: 1.5, ease: "power3.inOut", onUpdate: () => setLine(at.line) });
  });
  const moveTo = (distance: number) => {
    intro.current?.kill();
    setLine(Math.max(-LIMIT, Math.min(LIMIT, distance)));
  };

  return (
    <header className="relative isolate flex min-h-svh flex-col overflow-hidden lg:block lg:h-svh lg:min-h-[640px]">
      <nav aria-label="About Closeline" className="relative z-10 mx-auto flex w-full max-w-[1500px] items-center justify-between gap-4 px-5 pt-5 sm:px-8 lg:px-12 lg:pt-8">
        <span className="flex items-center gap-2.5">
          <img src="./icon.svg" width="34" height="34" alt="" />
          <span className="font-display text-2xl font-semibold">closeline</span>
        </span>
        <span className="flex items-center gap-1 sm:gap-2">
          <button type="button" onClick={onExplain} className="hidden rounded-full px-4 py-2 text-muted hover:text-foreground sm:block">
            How it works
          </button>
          <a href={REPO} target="_blank" rel="noreferrer" className="hidden rounded-full px-4 py-2 text-muted hover:text-foreground sm:block">
            Source code
          </a>
          <button type="button" onClick={onOpen} className="rounded-full bg-surface-2 px-4 py-2 font-medium hover:bg-line">
            Open app
          </button>
        </span>
      </nav>

      <div className="pointer-events-none relative z-10 mx-auto w-full max-w-[1500px] px-5 pt-10 sm:px-8 lg:absolute lg:inset-0 lg:flex lg:items-center lg:px-12 lg:pt-16">
        <div className="lg:w-[41%]">
          <h1 className="font-display text-[2.7rem] leading-[1.02] font-semibold tracking-tight sm:text-6xl xl:text-7xl 2xl:text-[5.2rem]">
            <SplitText tag="span" text="Will XLM close above your line?" trigger="load" splitType="words, chars" textAlign="left" delay={20} duration={0.9} from={{ opacity: 0, y: 50, rotate: 4 }} to={{ opacity: 1, y: 0, rotate: 0 }} className="-mb-[0.14em] pb-[0.14em]" />
          </h1>
          <p className="rise-in mt-5 max-w-xl text-lg text-foreground/80 [animation-delay:0.6s] md:text-xl">Drag the line and watch the chance. Then buy Yes or No. Each ticket pays $1 if you're right, and you can't lose more than you spend.</p>
          <div className="rise-in pointer-events-auto mt-7 flex flex-wrap items-center gap-x-6 gap-y-3 [animation-delay:0.75s]">
            <button type="button" onClick={onOpen} className="font-display rounded-full bg-foreground px-7 py-3.5 text-lg font-semibold text-ink hover:bg-white">
              Start with $100 of test money
            </button>
            <button type="button" onClick={onExplain} className="font-display py-2 text-lg font-semibold underline decoration-muted underline-offset-6 hover:decoration-foreground sm:hidden lg:block">
              See how it works
            </button>
          </div>
          <p className="rise-in mt-6 hidden text-muted [animation-delay:0.9s] lg:block">
            No sign-up. Runs on Stellar testnet, and the{" "}
            <a className="pointer-events-auto underline underline-offset-4 hover:text-foreground" href={contractUrl(deployment.market)} target="_blank" rel="noreferrer">
              contract
            </a>{" "}
            settles every ticket itself.
          </p>
        </div>
      </div>

      <Futures line={line} moveTo={moveTo} past={past} price={priceText(level)} yes={yes} now={live} />
    </header>
  );
}

/** The chart. Threads that end above the line are blue, and those that end below it are red. */
function Futures({ line, moveTo, past, price, yes, now }: { line: number; moveTo: (distance: number) => void; past: number[] | null; price: string; yes: number; now: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dots = useRef<HTMLCanvasElement>(null);
  const threads = useMemo(makeThreads, []);
  const latest = useRef({ line, past });
  latest.current = { line, past };

  useEffect(() => {
    const [frame, surface, overlay] = [box.current, canvas.current, dots.current];
    const [pen, dotPen] = [surface?.getContext("2d"), overlay?.getContext("2d")];
    if (!frame || !surface || !overlay || !pen || !dotPen) return;
    const still = reducedMotion();
    const colour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const [blue, red] = [colour("--color-yes"), colour("--color-no")];
    /** How far each thread has turned from red (0) to blue (1). */
    const turned: number[] = threads.map((t) => (t.end >= latest.current.line ? 1 : 0));
    const show = { grown: still ? 1 : 0, past: 0 };
    const growing = gsap.to(show, { grown: 1, duration: still ? 0 : 2.6, delay: still ? 0 : 0.4, ease: "power2.out" });
    let pastShown = false;
    let [width, height] = [0, 0];
    const measure = () => {
      const scale = Math.min(1.5, devicePixelRatio);
      [width, height] = [frame.clientWidth, frame.clientHeight];
      for (const [layer, itsPen] of [[surface, pen], [overlay, dotPen]] as const) {
        [layer.width, layer.height] = [width * scale, height * scale];
        itsPen.setTransform(scale, 0, 0, scale, 0, 0);
      }
      drawn = "";
    };
    /** What the threads looked like when they were last drawn. They're redrawn only when that changes. */
    let drawn = "";

    const draw = (seconds: number) => {
      const { line, past } = latest.current;
      const gutter = width > 700 ? 186 : 122;
      const [start, end] = [width * 0.3, width - gutter];
      const x = (t: number) => start + (end - start) * t;
      const y = (distance: number) => height / 2 - (distance / REACH) * (height / 2);

      if (!still && show.grown > 0.98) {
        dotPen.clearRect(0, 0, width, height);
        threads.forEach((thread, i) => {
          if (i % 2) return;
          const t = (seconds * 0.11 + thread.phase) % 1;
          const k = Math.min(POINTS - 1, Math.floor(t * POINTS));
          const part = t * POINTS - k;
          dotPen.fillStyle = turned[i] > 0.5 ? blue : red;
          dotPen.globalAlpha = Math.sin(t * Math.PI);
          dotPen.beginPath();
          dotPen.arc(x(t), y(thread.path[k] * (1 - part) + thread.path[k + 1] * part), 2.1, 0, 7);
          dotPen.fill();
        });
      }

      if (past && !pastShown) {
        pastShown = true;
        gsap.to(show, { past: 1, duration: still ? 0 : 1.4, ease: "power2.inOut" });
      }
      let turning = 0;
      threads.forEach((thread, i) => {
        const change = (thread.end >= line ? 1 : 0) - turned[i];
        turned[i] = still || Math.abs(change) < 0.02 ? turned[i] + change : turned[i] + change * 0.14;
        turning += turned[i];
      });
      const look = `${show.grown}|${show.past}|${past?.length}|${turning}`;
      if (look === drawn) return;
      drawn = look;

      pen.clearRect(0, 0, width, height);
      pen.lineJoin = "round";
      threads.forEach((thread, i) => {
        const reached = show.grown * POINTS;
        pen.beginPath();
        pen.moveTo(x(0), y(0));
        for (let k = 1; k <= reached; k++) pen.lineTo(x(k / POINTS), y(thread.path[k]));
        // Each thread is drawn once in each colour it's turning between.
        for (const [tint, share] of [[blue, turned[i]], [red, 1 - turned[i]]] as const) {
          if (share < 0.02) continue;
          pen.strokeStyle = tint;
          pen.globalAlpha = 0.42 * share;
          pen.lineWidth = 1.4;
          pen.stroke();
        }
        if (show.grown > 0.98) {
          pen.fillStyle = turned[i] > 0.5 ? blue : red;
          pen.globalAlpha = 0.95;
          pen.beginPath();
          pen.arc(x(1), y(thread.end), 2.4, 0, 7);
          pen.fill();
        }
      });

      pen.globalAlpha = 1;
      pen.strokeStyle = "#e7eef3";
      pen.lineWidth = 2.5;
      pen.beginPath();
      if (past) {
        const from = Math.floor((1 - show.past) * (past.length - 1));
        past.slice(from).forEach((distance, i) => pen.lineTo((start * (from + i)) / (past.length - 1), y(distance)));
      }
      pen.stroke();
      pen.fillStyle = "#ffffff";
      pen.shadowColor = "#ffffff";
      pen.shadowBlur = 18;
      pen.beginPath();
      pen.arc(x(0), y(0), 5.5, 0, 7);
      pen.fill();
      pen.shadowBlur = 0;
    };

    measure();
    // Nothing is drawn while the chart is off the screen.
    let visible = true;
    const tick = (seconds: number) => {
      if (visible) draw(seconds);
    };
    gsap.ticker.add(tick);
    const sized = new ResizeObserver(measure);
    sized.observe(frame);
    const seen = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    seen.observe(frame);
    return () => {
      gsap.ticker.remove(tick);
      growing.kill();
      sized.disconnect();
      seen.disconnect();
    };
  }, [threads]);

  const distanceAt = (e: PointerEvent) => {
    const { top, height } = box.current!.getBoundingClientRect();
    return (0.5 - (e.clientY - top) / height) * 2 * REACH;
  };
  const drag = (e: PointerEvent) => e.currentTarget.hasPointerCapture(e.pointerId) && moveTo(distanceAt(e));
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowUp: 0.1, ArrowRight: 0.1, ArrowDown: -0.1, ArrowLeft: -0.1, PageUp: 0.5, PageDown: -0.5 }[e.key];
    if (!step) return;
    e.preventDefault();
    moveTo(line + step);
  };
  const top = `${50 - (line / REACH) * 50}%`;

  return (
    <div className="relative mt-6 min-h-[340px] flex-1 lg:absolute lg:inset-y-0 lg:right-0 lg:left-[43%] lg:mt-0">
      <div
        ref={box}
        className="absolute inset-x-0 top-2 bottom-14 cursor-ns-resize lg:top-24 lg:bottom-20"
        // A mouse can grab the line from anywhere. A finger uses the handle, so the page still scrolls.
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse" || e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          moveTo(distanceAt(e));
        }}
        onPointerMove={drag}
      >
        <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 h-full w-full" />
        <canvas ref={dots} aria-hidden="true" className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-x-0 h-0" style={{ top }}>
          <div className="absolute inset-x-0 -top-px h-0.5 bg-linear-to-r from-transparent via-white/90 to-white shadow-[0_0_18px_2px_rgb(255_255_255/0.45)]" />
          <p className="font-display absolute right-4 bottom-8 text-right leading-none font-semibold text-yes select-none lg:right-8">
            <span className="block text-base lg:text-lg">Yes</span>
            <span className="block text-4xl lg:text-6xl">{cents(yes)}</span>
          </p>
          <p className="font-display absolute top-8 right-4 text-right leading-none font-semibold text-no select-none lg:right-8">
            <span className="block text-4xl lg:text-6xl">{cents(1 - yes)}</span>
            <span className="mt-1 block text-base lg:text-lg">No</span>
          </p>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Your line, a price for XLM this time tomorrow"
            aria-orientation="vertical"
            aria-valuemin={-LIMIT}
            aria-valuemax={LIMIT}
            aria-valuenow={Number(line.toFixed(2))}
            aria-valuetext={`$${price}. Yes ${cents(yes)}, No ${cents(1 - yes)}`}
            onKeyDown={onKey}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              moveTo(distanceAt(e));
            }}
            onPointerMove={drag}
            className="font-display absolute right-4 flex h-12 -translate-y-1/2 cursor-grab touch-none items-center gap-2 rounded-full bg-white pr-4 pl-3 text-lg font-semibold text-ink shadow-xl shadow-black/50 select-none active:cursor-grabbing lg:right-8"
          >
            <svg width="14" height="22" viewBox="0 0 14 22" aria-hidden="true">
              <path d="M2 7 L7 2 L12 7 M2 15 L7 20 L12 15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            ${price}
          </div>
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-4 flex text-sm text-muted lg:bottom-7">
        <p className="w-[30%] pl-5 whitespace-nowrap lg:pl-0">last 18 hours</p>
        <p className="flex-1">
          now{now != null && <span className="text-foreground"> ${priceText(now)}</span>}
          <span className="hidden sm:inline">, and {THREADS} ways the next day could go</span>
        </p>
        <p className="pr-4 lg:pr-8">tomorrow</p>
      </div>
    </div>
  );
}
