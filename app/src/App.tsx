import { useCallback, useState } from "react";
import { Card, Logo } from "./components/bits.tsx";
import { LaunchView } from "./components/LaunchView.tsx";
import { ProtectView } from "./components/ProtectView.tsx";
import { ReceiptsView } from "./components/ReceiptsView.tsx";
import { TradeView } from "./components/TradeView.tsx";
import { contractUrl, deployment, txUrl } from "./lib/chain.ts";
import { shortAddress, toDollars, usd } from "./lib/format.ts";
import { useMarkets, useNow } from "./lib/useMarkets.ts";
import { useWallet, type Wallet } from "./lib/useWallet.ts";

const TABS = [
  { id: "trade", label: "Markets" },
  { id: "protect", label: "Protect" },
  { id: "launch", label: "Launch" },
  { id: "receipts", label: "Receipts" },
] as const;
type Tab = (typeof TABS)[number]["id"];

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
  const [tab, setTab] = useState<Tab>("trade");
  const [focus, setFocus] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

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
  return (
    <>
      <header className="sticky top-0 z-10 border-b border-line bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Logo />
          <nav aria-label="Sections" className="scroll-thin order-last flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto">
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? "page" : undefined}
                onClick={() => setTab(id)}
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

        {tab === "trade" && (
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
            {tab === "trade" && <TradeView {...shared} key={focus} assets={assets} positions={positions} balance={wallet.balance} focus={focus} />}
            {tab === "protect" && <ProtectView {...shared} />}
            {tab === "launch" && (
              <LaunchView
                {...shared}
                assets={assets}
                onOpened={(id) => {
                  setFocus(id);
                  setTab("trade");
                }}
              />
            )}
            {tab === "receipts" && <ReceiptsView {...shared} assets={assets} />}
          </>
        )}
      </main>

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
        <a className="underline" href={contractUrl(deployment.market)} target="_blank" rel="noreferrer">
          Contract
        </a>
      </footer>
    </>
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
