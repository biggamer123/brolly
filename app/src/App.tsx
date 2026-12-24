import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BusyLabel, Card, Logo } from "./components/bits.tsx";
import { LaunchView } from "./components/LaunchView.tsx";
import { ProtectView } from "./components/ProtectView.tsx";
import { ReceiptsView } from "./components/ReceiptsView.tsx";
import { TradeView } from "./components/TradeView.tsx";
import { Intro, type Tab } from "./intro/Intro.tsx";
import { LetterPortal } from "./intro/LetterPortal.tsx";
import { Opening } from "./intro/Opening.tsx";
import { contractUrl, deployment, txUrl } from "./lib/chain.ts";
import { shortAddress, toDollars, usd } from "./lib/format.ts";
import { reducedMotion, scrollTo } from "./lib/scroll.ts";
import { useMarkets, useNow } from "./lib/useMarkets.ts";
import { useWallet, type Wallet } from "./lib/useWallet.ts";

const TABS: { id: Tab; label: string }[] = [
  { id: "markets", label: "Markets" },
  { id: "protect", label: "Protect" },
  { id: "launch", label: "Launch" },
  { id: "receipts", label: "Receipts" },
];
/** The tab named in the address, as in `#protect`. A link to one skips the intro. */
const linkedTab = () => TABS.find(({ id }) => location.hash === `#${id}`)?.id;

interface Notice {
  ok: boolean;
  text: string;
  hash?: string;
}

/** Runs something the user asked for, then reports how it went and refreshes the page's numbers. */
export type Act = (work: (wallet: Wallet) => Promise<{ text: string; hash: string } | null>) => Promise<void>;

export function App() {
  const wallet = useWallet();
  const now = useNow();
  const { assets, rows, positions, problem, reload } = useMarkets(wallet.address);
  const [tab, setTab] = useState<Tab>(linkedTab() ?? "markets");
  const [intro, setIntro] = useState(() => !linkedTab());
  // The umbrella opens once per visit. The intro waits behind it, so its own animations start in view.
  const [opening, setOpening] = useState<"rain" | "parting" | "over">(() => (intro && !reducedMotion() ? "rain" : "over"));
  const partOpening = useCallback(() => setOpening("parting"), []);
  const endOpening = useCallback(() => setOpening("over"), []);
  const appTop = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const openTab = useCallback((id: Tab) => {
    setTab(id);
    history.replaceState(null, "", `#${id}`);
    if (appTop.current) scrollTo(appTop.current);
  }, []);
  // A link to a tab, followed while the page is already open.
  useEffect(() => {
    const follow = () => {
      const id = linkedTab();
      if (id) openTab(id);
    };
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, [openTab]);
  const showIntro = () => {
    setIntro(true);
    history.replaceState(null, "", location.pathname + location.search);
    scrollTo(0);
  };

  const act: Act = useCallback(
    async (work) => {
      setBusy(true);
      setNotice(null);
      try {
        const done = await work(wallet);
        if (done) {
          setNotice({ ok: true, ...done });
          await Promise.all([reload(), wallet.refresh()]);
        }
      } catch (error) {
        setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
      } finally {
        setBusy(false);
      }
    },
    [wallet, reload],
  );

  const shared = { rows: rows ?? [], now, act, busy: busy || wallet.status !== "ready" };
  const busyLabel = busy ? "Sending to Stellar…" : wallet.status === "failed" ? "No test money yet" : "Getting your test money…";
  const screen = (
    <>
      <header className="sticky top-0 z-10 border-b border-line bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <button type="button" onClick={showIntro} title="What is Brolly?">
            <Logo />
          </button>
          <nav aria-label="Sections" className="scroll-thin order-last flex w-full gap-1 overflow-x-auto md:order-none md:w-auto">
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? "page" : undefined}
                onClick={() => openTab(id)}
                className={`rounded-full px-3 py-1.5 font-medium sm:px-3.5 ${tab === id ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground"}`}
              >
                {label}
              </button>
            ))}
          </nav>
          <WalletStatus wallet={wallet} />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {wallet.status === "failed" && (
          <div role="alert" className="mb-5 rounded-2xl border border-no/50 bg-no/10 px-4 py-3 text-sm">
            {wallet.problem}{" "}
            <button type="button" className="underline" onClick={wallet.retry}>
              Try again
            </button>
          </div>
        )}

        {tab === "markets" && (
          <div className="mb-7 max-w-2xl">
            <h1 className="font-display text-3xl leading-tight font-semibold sm:text-4xl">Will it close above the line?</h1>
            <p className="mt-2 text-muted">Buy Yes or No. Each ticket pays $1 if you're right, and you can't lose more than you spend. Prices come from an on-chain oracle, and the contract settles itself.</p>
          </div>
        )}

        {!rows ? (
          <Card>
            <p className="text-muted">{problem ? `Couldn't load the markets: ${problem} Trying again shortly.` : "Loading markets from Stellar…"}</p>
          </Card>
        ) : (
          <>
            {tab === "markets" && <TradeView {...shared} key={focus} assets={assets} positions={positions} balance={wallet.balance} focus={focus} />}
            {tab === "protect" && <ProtectView {...shared} />}
            {tab === "launch" && (
              <LaunchView
                {...shared}
                assets={assets}
                onOpened={(id) => {
                  setFocus(id);
                  openTab("markets");
                }}
              />
            )}
            {tab === "receipts" && <ReceiptsView {...shared} assets={assets} />}
          </>
        )}
      </main>
    </>
  );
  const showing = intro && opening !== "rain";
  // The intro appears above the app. Start it from the top.
  useLayoutEffect(() => {
    if (showing) scrollTo(0);
  }, [showing]);
  const portal = showing && !reducedMotion();
  return (
    <BusyLabel value={busyLabel}>
      {opening !== "over" && <Opening onCover={partOpening} onDone={endOpening} />}
      {showing && <Intro assets={assets} rows={rows} onOpen={openTab} />}
      {portal && <LetterPortal onOpen={() => openTab(tab)}>{screen}</LetterPortal>}
      {/* The app starts exactly where the portal's last screen is, under it. */}
      <div ref={appTop} className={`min-h-screen ${portal ? "-mt-[100svh]" : ""}`}>
        {screen}

        {notice && (
          <div
            role="status"
            className={`fixed inset-x-4 bottom-4 z-20 mx-auto flex max-w-lg items-start justify-between gap-4 rounded-2xl border bg-surface-2 px-4 py-3 text-sm shadow-xl shadow-black/40 ${notice.ok ? "border-up" : "border-no"}`}
          >
            <p>
              {notice.text}{" "}
              {notice.hash && (
                <a className="underline" href={txUrl(notice.hash)} target="_blank" rel="noreferrer">
                  See the transaction
                </a>
              )}
            </p>
            <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)} className="text-muted hover:text-foreground">
              ✕
            </button>
          </div>
        )}

        <footer className="mx-auto max-w-6xl px-4 pt-4 pb-10 text-sm text-muted sm:px-6">
          Stellar testnet, test money only. Not audited.{" "}
          <button type="button" className="underline" onClick={showIntro}>
            What is Brolly?
          </button>{" "}
          <a className="underline" href={contractUrl(deployment.market)} target="_blank" rel="noreferrer">
            Contract
          </a>
        </footer>
      </div>
    </BusyLabel>
  );
}

function WalletStatus({ wallet }: { wallet: Wallet }) {
  return (
    <div className="ml-auto flex items-center gap-2 text-sm" title={`Test wallet ${wallet.address}, kept in this browser`}>
      <span className="hidden rounded-full border border-line px-3 py-1.5 text-muted md:inline">Testnet</span>
      <span className="rounded-full border border-line px-3 py-1.5">
        {wallet.status === "ready" && wallet.balance != null ? (
          <>
            <span className="font-display font-semibold">{usd(toDollars(wallet.balance))}</span>
            <span className="hidden text-muted sm:inline"> · {shortAddress(wallet.address)}</span>
          </>
        ) : wallet.status === "failed" ? (
          "No test money"
        ) : (
          "Getting test money…"
        )}
      </span>
    </div>
  );
}
