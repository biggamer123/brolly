import { useCallback, useEffect, useRef, useState } from "react";
import { Outcome, fetchAssets, fetchMarkets, fetchPositions, type Asset, type MarketRow, type Position } from "./chain.ts";

const REFRESH_MS = 20_000;

export interface Markets {
  assets: Map<string, Asset>;
  /** Null until the first load. */
  rows: MarketRow[] | null;
  positions: Map<number, Position>;
  problem: string | null;
  reload: () => Promise<void>;
}

/** Every market and this wallet's tickets, refreshed while the tab is visible. */
export function useMarkets(address: string): Markets {
  const [assets, setAssets] = useState<Map<string, Asset>>(new Map());
  const [rows, setRows] = useState<MarketRow[] | null>(null);
  const [positions, setPositions] = useState<Map<number, Position>>(new Map());
  const [problem, setProblem] = useState<string | null>(null);
  const held = useRef(new Map<number, Position>());

  const reload = useCallback(async () => {
    try {
      const listed = await fetchAssets();
      const markets = await fetchMarkets(listed);
      setAssets(listed);
      setRows(markets);
      setProblem(null);
      // In a settled market, an empty or paid position can't change again.
      const final = (m: MarketRow) => {
        const p = held.current.get(m.id);
        return m.outcome !== Outcome.Open && p != null && (p.claimed || (p.yes === 0n && p.no === 0n));
      };
      const fresh = await fetchPositions(address, markets.filter((m) => !final(m)).map((m) => m.id));
      held.current = new Map([...held.current, ...fresh]);
      setPositions(held.current);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }, [address]);

  useEffect(() => {
    void reload();
    const timer = setInterval(() => {
      if (!document.hidden) void reload();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);

  return { assets, rows, positions, problem, reload };
}

/** The current time in unix seconds, ticking every second. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
