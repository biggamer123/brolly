import { createContext, useContext, useId, type ReactNode } from "react";
import { look } from "../lib/assets.ts";

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <img src="./icon.svg" width="28" height="28" alt="" />
      <span className="font-display text-xl font-semibold">closeline</span>
    </span>
  );
}

export function AssetBadge({ symbol, size = 36 }: { symbol: string; size?: number }) {
  const { badge, bg, fg } = look(symbol);
  return (
    <span
      aria-hidden="true"
      className="font-display inline-flex shrink-0 items-center justify-center rounded-full font-semibold"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: size * (badge.length > 2 ? 0.3 : 0.4) }}
    >
      {badge}
    </span>
  );
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm ${on ? "border-yes bg-yes/15 text-foreground" : "border-line text-muted hover:border-muted hover:text-foreground"}`}
    >
      {children}
    </button>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-3xl border border-line bg-surface p-5 sm:p-6 ${className}`}>{children}</section>;
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

/** What every main button says while it can't be pressed: why the app is busy. */
export const BusyLabel = createContext("Sending to Stellar…");

export function PrimaryButton({ busy, disabled, tone = "yes", onClick, children }: { busy?: boolean; disabled?: boolean; tone?: "yes" | "no"; onClick: () => void; children: ReactNode }) {
  const busyLabel = useContext(BusyLabel);
  return (
    <button
      type="button"
      disabled={busy || disabled}
      onClick={onClick}
      className={`font-display w-full rounded-full px-5 py-3 text-lg font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${tone === "yes" ? "bg-yes text-[#06122b]" : "bg-no text-[#2b0608]"}`}
    >
      {busy ? busyLabel : children}
    </button>
  );
}

export function AmountInput({ label, value, onChange, prefix = "$" }: { label: string; value: string; onChange: (v: string) => void; prefix?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm text-muted">
        {label}
      </label>
      <div className="flex items-center rounded-xl border border-line bg-background px-3 focus-within:border-yes">
        <span className="text-muted">{prefix}</span>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))}
          className="font-display w-full bg-transparent px-2 py-2.5 text-lg outline-none"
        />
      </div>
    </div>
  );
}

/** Said wherever someone trades a stock, because it's the one price they have to trust us for. */
export function StockNote() {
  return <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted">We copy this price from Kraken every 5 minutes, so here you're trusting us. Receipts lets you check each one against Kraken.</p>;
}
