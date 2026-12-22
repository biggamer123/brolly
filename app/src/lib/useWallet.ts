// A throwaway testnet wallet that lives in this browser, so anyone can try Closeline without an
// extension. The key sits in localStorage: fine for test money, never for real money.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import { UNIT } from "./format.ts";
import { actionsFor, dollarBalance, type Actions } from "./chain.ts";

const KEY = "closeline:testnet-wallet";
const TOP_UP_BELOW = 25n * BigInt(UNIT);

function loadKeypair(): Keypair {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return Keypair.fromSecret(saved);
  } catch {
    // no storage, or a damaged key: make a new one
  }
  const fresh = Keypair.random();
  try {
    localStorage.setItem(KEY, fresh.secret());
  } catch {
    // private browsing: the wallet lasts until the tab closes
  }
  return fresh;
}

export interface Wallet {
  address: string;
  balance: bigint | null;
  status: "preparing" | "ready" | "failed";
  problem: string | null;
  /** Run wallet actions one at a time: two at once would reuse a sequence number. */
  run: <T>(work: (actions: Actions) => Promise<T>) => Promise<T>;
  refresh: () => Promise<void>;
  retry: () => void;
}

export function useWallet(): Wallet {
  const [keypair] = useState(loadKeypair);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [status, setStatus] = useState<Wallet["status"]>("preparing");
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const address = keypair.publicKey();
  const actions = useMemo(() => actionsFor(keypair), [keypair]);

  const refresh = useCallback(async () => setBalance(await dollarBalance(address)), [address]);

  const run = useCallback(
    <T,>(work: (a: Actions) => Promise<T>): Promise<T> => {
      const next = queue.current.then(
        () => work(actions),
        () => work(actions),
      );
      queue.current = next.catch(() => {});
      return next;
    },
    [actions],
  );

  useEffect(() => {
    let stopped = false;
    setStatus("preparing");
    setProblem(null);
    // Queued, so React's double mount in development can't fund the wallet twice at once.
    run(async (a) => {
      if (stopped) return;
      const exists = await fetch(`https://horizon-testnet.stellar.org/accounts/${address}`);
      if (exists.status === 404) {
        const funded = await fetch(`https://friendbot.stellar.org?addr=${address}`);
        if (!funded.ok) throw new Error("Stellar's testnet faucet is busy, so this wallet has nothing to pay fees with yet.");
      }
      let held = await dollarBalance(address);
      if (held < TOP_UP_BELOW) {
        // Refused if this wallet used the faucet within the hour: then keep what's there.
        await a.faucet().catch(() => {});
        held = await dollarBalance(address);
      }
      if (stopped) return;
      setBalance(held);
      setStatus("ready");
    }).catch((error: unknown) => {
      if (stopped) return;
      setProblem(error instanceof Error ? error.message : String(error));
      setStatus("failed");
    });
    return () => {
      stopped = true;
    };
  }, [address, run, attempt]);

  return { address, balance, status, problem, run, refresh, retry: () => setAttempt((n) => n + 1) };
}
