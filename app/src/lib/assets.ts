// Names and badge colours for the listed assets. An asset missing here still works, by its symbol.
interface Look {
  name: string;
  badge: string;
  bg: string;
  fg: string;
}

const LOOKS: Record<string, Look> = {
  BTC: { name: "Bitcoin", badge: "BTC", bg: "#3a2508", fg: "#ffb347" },
  ETH: { name: "Ethereum", badge: "ETH", bg: "#1b2350", fg: "#a5b4ff" },
  SOL: { name: "Solana", badge: "SOL", bg: "#1d1640", fg: "#b69cff" },
  XLM: { name: "Stellar Lumens", badge: "XLM", bg: "#0d3330", fg: "#5ee0c8" },
  EUR: { name: "Euro", badge: "€", bg: "#0e2a44", fg: "#7cc0ff" },
  GOLD: { name: "Gold", badge: "Au", bg: "#3a3108", fg: "#f2cf55" },
};

export const look = (symbol: string): Look => LOOKS[symbol] ?? { name: symbol, badge: symbol.slice(0, 3), bg: "#1a252d", fg: "#e7eef3" };
