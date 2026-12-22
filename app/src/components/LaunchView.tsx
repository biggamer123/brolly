import { useMemo, useState } from "react";
import type { Act } from "../App.tsx";
import type { Asset, MarketRow } from "../lib/chain.ts";
import { look } from "../lib/assets.ts";
import { parsePrice, parseUnits, percent, priceText, usd, toDollars, when } from "../lib/format.ts";
import { fairChance } from "../lib/model.ts";
import { isStock } from "../lib/kraken.ts";
import { AmountInput, Card, Chip, PrimaryButton, Row, StockNote } from "./bits.tsx";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DURATIONS = [
  { label: "1 hour", secs: HOUR, window: 15 * MINUTE },
  { label: "4 hours", secs: 4 * HOUR, window: 30 * MINUTE },
  { label: "1 day", secs: 24 * HOUR, window: HOUR },
  { label: "3 days", secs: 72 * HOUR, window: HOUR },
  { label: "1 week", secs: 168 * HOUR, window: HOUR },
];

/** Open a market. The contract sets the starting chance, so there's no price to get wrong. */
export function LaunchView({ assets, rows, now, act, busy, onOpened }: { assets: Map<string, Asset>; rows: MarketRow[]; now: number; act: Act; busy: boolean; onOpened: (id: number) => void }) {
  const symbols = [...assets.keys()];
  const [symbol, setSymbol] = useState(symbols[0] ?? "BTC");
  const [levelText, setLevelText] = useState("");
  const [duration, setDuration] = useState(DURATIONS[2]);
  const [seedText, setSeedText] = useState("25");

  const asset = assets.get(symbol);
  const spot = rows.find((m) => m.asset === symbol && m.spot != null)?.spot ?? null;
  const step = asset?.resolution ?? 300;
  const deadline = useMemo(() => Math.ceil((now + duration.secs) / step) * step, [Math.floor(now / 30), duration, step]); // eslint-disable-line react-hooks/exhaustive-deps
  const level = asset ? parsePrice(levelText, asset.decimals) : null;
  const levelNumber = level && asset ? Number(level) / 10 ** asset.decimals : null;
  const seed = parseUnits(seedText);
  const chance = spot && levelNumber && asset ? fairChance(spot, levelNumber, asset.sigma, now, deadline, duration.window) : null;

  const problem =
    chance != null && (chance < 0.03 || chance > 0.97)
      ? "That price is too far from today's for this deadline. Pick a closer one, or allow more time."
      : seed != null && seed < 100_000_000n
        ? "The starting pool must be at least $10."
        : null;

  const open = () =>
    act(async (wallet) => {
      const opened = await wallet.run((a) => a.open(symbol, level!, deadline, duration.window, seed!));
      onOpened(opened.value);
      return { text: `Market #${opened.value} is open.`, hash: opened.hash };
    });

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card>
        <h1 className="font-display text-2xl font-semibold">Launch a market</h1>
        <p className="mt-2 max-w-xl text-muted">Pick a price and a deadline. The contract sets the opening chance from the oracle and settles it from the oracle, so nobody can pick the result, including you.</p>
        <h2 className="mt-6 mb-2 text-sm text-muted">Asset</h2>
        <div className="flex flex-wrap gap-2">
          {symbols.map((s) => (
            <Chip
              key={s}
              on={s === symbol}
              onClick={() => {
                setSymbol(s);
                setLevelText("");
              }}
            >
              {look(s).name}
            </Chip>
          ))}
        </div>
        <div className="mt-5 grid max-w-lg gap-4 sm:grid-cols-2">
          <AmountInput label={spot ? `Will it end at or above (now ${priceText(spot)})` : "Will it end at or above"} value={levelText} onChange={setLevelText} />
          <AmountInput label="Your starting pool" value={seedText} onChange={setSeedText} />
        </div>
        <h2 className="mt-5 mb-2 text-sm text-muted">Ends in</h2>
        <div className="flex flex-wrap gap-2">
          {DURATIONS.map((d) => (
            <Chip key={d.label} on={d === duration} onClick={() => setDuration(d)}>
              {d.label}
            </Chip>
          ))}
        </div>
      </Card>
      <Card className="self-start">
        <div className="font-display mb-3 text-lg font-semibold">
          {look(symbol).name} at or above {levelNumber ? priceText(levelNumber) : "…"}?
        </div>
        <dl>
          <Row label="Opens at about">{chance != null ? percent(chance) : "–"}</Row>
          <Row label="Trading stops">{when(deadline - duration.window)}</Row>
          <Row label="Settles on">the average of the next {duration.window / MINUTE} minutes</Row>
          <Row label="You put in">{seed ? usd(toDollars(seed)) : "–"}</Row>
        </dl>
        <p className="mt-2 mb-4 text-sm text-muted">Your pool takes the other side of trades and earns a 2% fee on each. After settlement you get back what's left, which can be more or less than you put in.</p>
        {isStock(asset) && (
          <div className="mb-4">
            <StockNote />
          </div>
        )}
        {problem && <p className="mb-3 text-sm text-no">{problem}</p>}
        <PrimaryButton busy={busy} disabled={!level || !seed || !!problem} onClick={open}>
          Open market
        </PrimaryButton>
      </Card>
    </div>
  );
}
