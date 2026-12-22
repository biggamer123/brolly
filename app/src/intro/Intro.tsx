// The cover page: what a ticket is, one to play with, who it's for, and why nobody has to run it.
// Nothing here trades. Everything live comes from the same contract reads the app uses.
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { memo, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { AssetBadge } from "../components/bits.tsx";
import { Outcome, contractUrl, deployment, txUrl, type Asset, type MarketRow } from "../lib/chain.ts";
import { cents, priceText } from "../lib/format.ts";
import { reducedMotion, scrollTo, smoothScrolling } from "../lib/scroll.ts";
import SplitText from "../vendor/react-bits/SplitText.tsx";
import SpotlightCard from "../vendor/react-bits/SpotlightCard.tsx";
import { CoverStory } from "./CoverStory.tsx";
import { Playground } from "./Playground.tsx";
import { TicketStory } from "./TicketStory.tsx";
import { Reveal, ScrollWords } from "./kit.tsx";

export type Tab = "markets" | "protect" | "launch" | "receipts";
const REPO = "https://github.com/biggamer123/closeline-stellar";

const go = (id: string) => {
  const section = document.getElementById(id);
  if (section) scrollTo(section, true);
};

interface Props {
  assets: Map<string, Asset>;
  rows: MarketRow[] | null;
  onOpen: (tab: Tab) => void;
}

export const Intro = memo(function Intro({ assets, rows, onOpen }: Props) {
  const page = useRef<HTMLDivElement>(null);
  useEffect(smoothScrolling, []);
  // The scroll scenes measure the page once. Live prices make it taller, so measure again.
  useEffect(() => {
    const watcher = new ResizeObserver(() => ScrollTrigger.refresh());
    if (page.current) watcher.observe(page.current);
    return () => watcher.disconnect();
  }, []);
  return (
    <div ref={page} className="bg-paper text-ink">
      <Hero rows={rows} onOpen={onOpen} />

      <section id="how" className="mx-auto max-w-6xl px-4 pt-16 pb-6 sm:px-6 md:pt-22">
        <ScrollWords text="A ticket is a yes-or-no question about a price." />
        <Reveal>
          <p className="mx-auto mt-5 max-w-2xl text-center text-lg text-ink-2">“Will XLM be at or above $0.11 on Friday evening?” Buy Yes if you think so, No if you don't. Whoever is right gets $1 a ticket. Keep scrolling to follow one.</p>
        </Reveal>
      </section>
      <TicketStory />

      <Section id="try">
        <ScrollWords text="Try one. Drag the price, watch the chance." />
        <Reveal>
          <p className="mx-auto mt-5 max-w-2xl text-center text-lg text-ink-2">The less likely it is, the cheaper the ticket and the bigger the payout. Nothing here spends anything.</p>
        </Reveal>
        <Reveal className="mt-12">
          <Playground assets={assets} rows={rows} onOpen={() => onOpen("markets")} />
        </Reveal>
      </Section>

      <div className="rounded-t-[36px] bg-background text-foreground md:rounded-t-[56px]">
        <Section id="cover">
          <CoverStory onOpen={() => onOpen("protect")} />
        </Section>
        <Section id="trust">
          <NoOperator onOpen={onOpen} />
        </Section>
        <Section>
          <ScrollWords text="Protect it, trade it, launch it, check it." />
          <WaysIn onOpen={onOpen} />
        </Section>
        <Section id="faq">
          <Questions />
        </Section>
        <Section>
          <Reveal>
            <div className="rounded-[36px] bg-[linear-gradient(120deg,#1c3f80,#131c22_60%,#43202b)] px-6 py-16 text-center md:py-24">
              <h2 className="font-display text-4xl font-semibold text-balance md:text-6xl">Start with $100 of test money.</h2>
              <p className="mx-auto mt-4 max-w-xl text-lg text-foreground/80">There's no sign-up and no wallet to install. Buy a ticket, sell it back, or watch a market settle itself.</p>
              <button type="button" onClick={() => onOpen("markets")} className="font-display mt-8 rounded-full bg-white px-8 py-4 text-lg font-semibold text-ink hover:bg-paper">
                Open the app
              </button>
            </div>
          </Reveal>
        </Section>
      </div>
    </div>
  );
});

function Section({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <section id={id} className="mx-auto max-w-6xl scroll-mt-10 px-4 py-16 sm:px-6 md:py-22">
      {children}
    </section>
  );
}

// ---- the first screen

function Hero({ rows, onOpen }: { rows: MarketRow[] | null; onOpen: (tab: Tab) => void }) {
  const now = Date.now() / 1000;
  const open = (rows ?? []).filter((m) => m.asset === "XLM" && m.outcome === Outcome.Open && m.spot != null && m.tradingEnds > now);
  // The most even XLM market makes the clearest example.
  const [ticket] = open.toSorted((a, b) => Math.abs(a.chance - 0.5) - Math.abs(b.chance - 0.5));
  const hero = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      if (reducedMotion()) return;
      gsap.from(".hero-chip", { scale: 0, duration: 0.7, ease: "back.out(1.8)", stagger: 0.18, delay: 1.1 });
      // As the page scrolls away, the layers part at different speeds.
      const leaving = gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: hero.current, start: "top top", end: "bottom top", scrub: true } });
      leaving.to(".hero-art", { yPercent: 22 }, 0).to(".hero-text", { y: 130, opacity: 0.15 }, 0);
      gsap.utils.toArray<HTMLElement>(".hero-chip").forEach((chip, i) => leaving.to(chip, { y: [-190, -330, 60][i] }, 0));
    },
    { scope: hero },
  );
  return (
    <header ref={hero} className="px-2 pt-2 sm:px-4 sm:pt-4">
      <div className="relative isolate overflow-hidden rounded-[28px] bg-background text-foreground md:rounded-[44px]">
        <HeroArt />
        <Chip place="top-[24%] left-[6%]" className="bg-yes [--tilt:-6deg]">{ticket ? `XLM at $${priceText(ticket.level)}: Yes ${cents(ticket.chance)}` : "Yes 63¢"}</Chip>
        <Chip place="top-[65%] right-[7%]" className="bg-no [--tilt:5deg] [animation-delay:-1.8s]">{ticket ? `No ${cents(1 - ticket.chance)}` : "No 37¢"}</Chip>
        <Chip place="bottom-[13%] left-[11%]" className="bg-up [--tilt:3deg] [animation-delay:-3.4s]">Right? $1 a ticket</Chip>

        <nav aria-label="About Closeline" className="flex items-center justify-between gap-4 px-5 pt-5 md:px-9 md:pt-7">
          <span className="flex items-center gap-2">
            <img src="./icon.svg" width="32" height="32" alt="" />
            <span className="font-display text-xl font-semibold">closeline</span>
          </span>
          <div className="flex items-center gap-1">
            {[
              ["how", "How it works"],
              ["try", "Try a ticket"],
              ["cover", "Cover"],
              ["trust", "Why trust it"],
              ["faq", "Questions"],
            ].map(([id, label]) => (
              <button key={id} type="button" onClick={() => go(id)} className="hidden rounded-full px-3 py-2 text-foreground/80 hover:bg-white/10 hover:text-foreground lg:block">
                {label}
              </button>
            ))}
            <button type="button" onClick={() => onOpen("markets")} className="ml-2 rounded-full bg-white/12 px-4 py-2 font-medium hover:bg-white/20">
              Open app
            </button>
          </div>
        </nav>

        <div className="hero-text flex min-h-[min(80svh,780px)] flex-col items-center justify-center px-5 pt-10 pb-16 text-center">
          <p className="rise-in flex min-h-9 items-center gap-2 rounded-full border border-white/20 bg-background/60 py-1 pr-4 pl-1.5 text-sm">
            <AssetBadge symbol="XLM" size={26} />
            {ticket?.spot ? `XLM is $${priceText(ticket.spot)} on Stellar's oracle` : "Price tickets on Stellar"}
          </p>
          <h1 className="font-display mt-6 text-[2.4rem] leading-[1.06] font-semibold text-balance sm:text-6xl lg:text-7xl">
            <HeroLine text="Pick a price." />
            <HeroLine text="See the chance." wait={0.25} />
            <HeroLine text="Never lose more than you pay." wait={0.5} className="text-[#93baff]" />
          </h1>
          <p className="rise-in mt-6 max-w-2xl text-lg text-foreground/85 [animation-delay:0.46s] md:text-xl">
            Yes-or-no tickets on XLM, Bitcoin, gold and more. Use them to cover what you hold or to back a hunch. Each pays $1 if you're right, and the contract settles it by itself.
          </p>
          <div className="rise-in mt-8 flex flex-wrap justify-center gap-3 [animation-delay:0.58s]">
            <button type="button" onClick={() => onOpen("markets")} className="font-display rounded-full bg-white px-6 py-3.5 font-semibold sm:px-7 sm:text-lg text-ink hover:bg-paper">
              Start with $100 of test money
            </button>
            <button type="button" onClick={() => go("how")} className="font-display rounded-full border border-white/35 bg-background/40 px-6 py-3.5 font-semibold sm:px-7 sm:text-lg hover:bg-white/10">
              See how it works
            </button>
          </div>
          <p className="rise-in mt-6 text-sm text-foreground/75 [animation-delay:0.7s]">
            No sign-up. Runs on Stellar testnet.{" "}
            <a className="underline underline-offset-4 hover:text-foreground" href={contractUrl(deployment.market)} target="_blank" rel="noreferrer">
              Contract
            </a>{" "}
            and{" "}
            <a className="underline underline-offset-4 hover:text-foreground" href={REPO} target="_blank" rel="noreferrer">
              source code
            </a>{" "}
            are public.
          </p>
        </div>
      </div>
    </header>
  );
}

/** One line of the headline, its letters rising into place (React Bits, on GSAP). */
function HeroLine({ text, wait = 0, className = "" }: { text: string; wait?: number; className?: string }) {
  return (
    <span className="block">
      <SplitText tag="span" text={text} trigger="load" splitType="words, chars" delay={22} duration={0.9} from={{ opacity: 0, y: 48, rotate: 5 }} to={{ opacity: 1, y: 0, rotate: 0, delay: wait }} className={`-mb-[0.14em] pb-[0.14em] align-top ${className}`} />
    </span>
  );
}

function Chip({ place, className, children }: { place: string; className: string; children: ReactNode }) {
  return (
    <div aria-hidden="true" className={`hero-chip absolute hidden xl:block ${place}`}>
      <div className={`bob font-display rounded-2xl px-5 py-3 text-lg font-semibold text-ink shadow-2xl shadow-black/50 ${className}`}>{children}</div>
    </div>
  );
}

/** A made-up price path. Seeded, so it's the same on every visit. */
function walk(seed: number, drift: number) {
  let state = seed;
  let y = 560;
  return Array.from({ length: 64 }, (_, i) => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    y = Math.max(140, Math.min(720, y + (state / 4294967296 - 0.5) * 46 - drift));
    return `${i ? "L" : "M"}${((i / 63) * 1240 - 20).toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");
}

function HeroArt() {
  const [main, second, third] = useMemo(() => [walk(7, 5.2), walk(21, 2.2), walk(3, 6.5)], []);
  const level = 420;
  return (
    <svg aria-hidden="true" className="hero-art absolute inset-0 -z-10 h-full w-full" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="hero-above" x2="0" y2="1">
          <stop stopColor="var(--color-yes)" stopOpacity="0.28" />
          <stop offset="1" stopColor="var(--color-yes)" stopOpacity="0.03" />
        </linearGradient>
        <linearGradient id="hero-below" x2="0" y2="1">
          <stop stopColor="var(--color-no)" stopOpacity="0.03" />
          <stop offset="1" stopColor="var(--color-no)" stopOpacity="0.26" />
        </linearGradient>
        <radialGradient id="hero-veil" r="0.55">
          <stop stopColor="var(--color-background)" stopOpacity="0.94" />
          <stop offset="0.7" stopColor="var(--color-background)" stopOpacity="0.6" />
          <stop offset="1" stopColor="var(--color-background)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1200" height={level} fill="url(#hero-above)" />
      <rect y={level} width="1200" height={800 - level} fill="url(#hero-below)" />
      <path d={second} pathLength={1} fill="none" stroke="#9d8cff" strokeOpacity="0.4" strokeWidth="3" className="draw-line [animation-delay:0.3s]" />
      <path d={third} pathLength={1} fill="none" strokeOpacity="0.35" strokeWidth="3" className="draw-line stroke-up [animation-delay:0.5s]" />
      <path d={main} pathLength={1} fill="none" strokeWidth="6" strokeLinejoin="round" className="draw-line stroke-yes" />
      <line x2="1200" y1={level} y2={level} stroke="#fff" strokeOpacity="0.5" strokeWidth="2" strokeDasharray="10 12" />
      <rect width="1200" height="800" fill="url(#hero-veil)" />
    </svg>
  );
}

// ---- why nobody has to run it

/** Our card colours, for the React Bits card that lights up under the pointer. */
const CARD = { "--spotlight-card-surface": "var(--color-surface)", "--spotlight-card-border": "var(--color-line)", "--spotlight-card-shadow": "none", borderRadius: 28 } as CSSProperties;

const JOBS = [
  ["Set the opening price", "The person who opens the market picks it.", "The contract works it out from the oracle's price, the level and the time left."],
  ["Keep the price right", "Fast traders spot a stale price and take the pool's money.", "The contract checks the oracle before every trade and moves a stale pool itself."],
  ["Decide the result", "Someone reports it, or people vote.", "The contract averages the oracle's own prices. Nobody types in a result."],
  ["Pay the winners", "You come back and collect.", "Anyone can trigger it, and the money can only go to whoever holds the ticket."],
] as const;

function NoOperator({ onOpen }: { onOpen: (tab: Tab) => void }) {
  return (
    <>
      <ScrollWords text="Most markets need someone to run them. This one runs itself." />
      <Reveal>
        <p className="mx-auto mt-5 max-w-2xl text-center text-lg text-muted">Four jobs usually go to an operator you have to trust. Here the contract does them, using Reflector, a price oracle on Stellar.</p>
      </Reveal>
      <ul className="mt-12 grid gap-4 md:grid-cols-2">
        {JOBS.map(([job, usual, ours], i) => (
          <li key={job}>
            <Reveal delay={(i % 2) * 90} className="h-full">
              <SpotlightCard spotlightColor="#4d8dff" intensity={0.22} spotlightSize={320} className="h-full" style={CARD}>
                <h3 className="font-display text-2xl font-semibold">{job}</h3>
                <p className="mt-3 text-muted">
                  <span className="font-medium">Usually:</span> {usual}
                </p>
                <p className="mt-2">
                  <span className="font-medium text-[#93baff]">Here:</span> {ours}
                </p>
              </SpotlightCard>
            </Reveal>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Proof title="A dollar behind every ticket" text="One dollar makes one Yes and one No, and exactly one of them pays $1. The contract holds that dollar from start to finish.">
          <div className="font-display flex items-center gap-2 text-lg font-semibold text-ink">
            <span className="rounded-full bg-up px-4 py-2">$1</span>
            <span className="text-foreground">=</span>
            <span className="rounded-full bg-yes px-4 py-2">Yes</span>
            <span className="text-foreground">+</span>
            <span className="rounded-full bg-no px-4 py-2">No</span>
          </div>
        </Proof>
        <Proof title="An average, not one moment" text="The result is the average price over the last 15 to 60 minutes. One wild price in that window is thrown out.">
          <svg viewBox="0 0 240 72" className="h-18 w-full" preserveAspectRatio="xMinYMid" aria-hidden="true">
            <rect x="146" y="2" width="92" height="68" rx="10" className="fill-yes/20" />
            <path d="M4 56 L30 48 L52 54 L80 34 L104 40 L128 26 L150 34 L170 22 L190 38 L212 24 L236 32" fill="none" className="stroke-yes" strokeWidth="3" strokeLinejoin="round" />
            <line x1="148" x2="236" y1="30" y2="30" className="stroke-up" strokeWidth="3" strokeDasharray="6 5" />
          </svg>
        </Proof>
        <Proof title="A receipt you can check" text="Every price used is kept on-chain. Press Check and your browser redoes the sum and compares it with the oracle.">
          <p className="rounded-2xl bg-surface-2 px-4 py-3">
            <span className="text-muted">Market 1, Bitcoin averaged</span> <span className="font-medium">45,101.22</span>
            <br />
            <span className="text-muted">Below 45,180, so</span> <strong>No</strong>.{" "}
            <a className="underline underline-offset-4" href={txUrl("3d824a4edd592f2041196ac201ef35577ed31dccb38bd70a87c596ddf57d5406")} target="_blank" rel="noreferrer">
              See it settle
            </a>
          </p>
        </Proof>
      </div>
      <Reveal>
        <p className="mx-auto mt-8 max-w-3xl text-center text-muted">
          You still have to trust Reflector for prices. Our admin key can list assets and pause new trades, but it can't change a market, a result or a payout.{" "}
          <button type="button" onClick={() => onOpen("receipts")} className="text-foreground underline underline-offset-4">
            Check a receipt yourself
          </button>
        </p>
      </Reveal>
    </>
  );
}

function Proof({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <Reveal className="h-full">
      <SpotlightCard spotlightColor="#2fd08a" intensity={0.16} spotlightSize={280} className="flex h-full flex-col" style={{ ...CARD, padding: "1.5rem" }}>
        <div className="flex min-h-24 flex-col justify-center">{children}</div>
        <h3 className="font-display mt-5 text-xl font-semibold">{title}</h3>
        <p className="mt-2 text-muted">{text}</p>
      </SpotlightCard>
    </Reveal>
  );
}

// ---- ways in

const WAYS: { tab: Tab; title: string; text: string; color: string }[] = [
  { tab: "protect", title: "Protect", text: "Say what you hold and pick a level. Get paid if the price ends below it.", color: "bg-no" },
  { tab: "markets", title: "Markets", text: "Buy Yes or No on six assets, and sell back whenever you like.", color: "bg-yes" },
  { tab: "launch", title: "Launch", text: "Ask your own question about a price. The contract sets the odds, and you earn the fees.", color: "bg-[#ffd166]" },
  { tab: "receipts", title: "Receipts", text: "See the exact prices behind every result, and check them against the oracle.", color: "bg-up" },
];

function WaysIn({ onOpen }: { onOpen: (tab: Tab) => void }) {
  return (
    <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {WAYS.map(({ tab, title, text, color }, i) => (
        <li key={tab}>
          <Reveal delay={i * 90} className="h-full">
            <button type="button" onClick={() => onOpen(tab)} className={`flex h-full w-full flex-col sm:min-h-60 rounded-[28px] p-6 text-left text-ink transition-transform hover:-translate-y-1 ${color}`}>
              <span className="font-display text-3xl font-semibold">{title}</span>
              <span className="mt-3 text-lg leading-snug">{text}</span>
              <span className="font-display mt-auto pt-6 font-semibold underline underline-offset-4">Open {title}</span>
            </button>
          </Reveal>
        </li>
      ))}
    </ul>
  );
}

// ---- questions

const QUESTIONS = [
  ["Is this real money?", "No. It runs on Stellar's test network with free test dollars, and it hasn't been audited. The wallet is a key kept in your browser, which is fine for test money and wrong for real money."],
  ["Who decides if I won?", "The contract. Ten minutes after the deadline, anyone can press Settle. It reads Reflector's price for every five minutes of the window, averages them and compares the average with your level."],
  ["Could someone push the price at the last second?", "One odd price can't decide it. The result is an average, and any price more than 10% away from the middle of the window is dropped."],
  ["What if the oracle goes down?", "The contract tries the next two windows. If prices are still missing, or nobody settles within 12 hours, every ticket pays 50¢."],
  ["Where does the money come from?", "From the other side of the trade. Whoever opens a market puts up a pool, earns the 2% fee on each trade, and can end up with more or less than they put in."],
  ["Why Stellar?", "People are paid and save in XLM and need a simple way to cover a bad week. Reflector already posts prices on Stellar every five minutes, so the contract can price and settle a market without a server of ours."],
] as const;

function Questions() {
  return (
    <div className="mx-auto max-w-3xl">
      <h2 className="font-display text-center text-4xl font-semibold md:text-5xl">Questions people ask first</h2>
      <div className="mt-10 divide-y divide-line border-y border-line">
        {QUESTIONS.map(([question, answer]) => (
          <details key={question} className="group py-5">
            <summary className="font-display flex cursor-pointer list-none items-center justify-between gap-4 text-xl font-semibold [&::-webkit-details-marker]:hidden">
              {question}
              <span aria-hidden="true" className="text-2xl text-muted transition-transform group-open:rotate-45">
                +
              </span>
            </summary>
            <p className="mt-3 pr-8 text-lg text-muted">{answer}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
