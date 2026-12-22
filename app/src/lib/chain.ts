// Reading and calling the contracts from the browser.
import { Keypair, contract, rpc } from "@stellar/stellar-sdk";
import deployment from "../../../deployments/testnet.json";
import { Client as DollarClient } from "../bindings/dollar.ts";
import { Client as MarketClient, Outcome, Side, type AssetConfig, type Fixing, type MarketView, type Position } from "../bindings/market.ts";
import type { OraclePrice } from "./model.ts";

export { Outcome, Side, deployment };
export type { Fixing, Position };

/**
 * Simulation reports the exact instructions a call used, but the pricing maths takes slightly
 * different steps as the clock and the oracle move, so by the time the transaction runs it can need
 * a few more and fail. This asks for a little headroom. Unused instructions cost almost nothing.
 */
class RoomyServer extends rpc.Server {
  override simulateTransaction(...[tx, room, ...rest]: Parameters<rpc.Server["simulateTransaction"]>) {
    return super.simulateTransaction(tx, room ?? { cpuInstructions: 2_000_000 }, ...rest);
  }
}

const network = { rpcUrl: deployment.rpcUrl, networkPassphrase: deployment.networkPassphrase, server: new RoomyServer(deployment.rpcUrl) };
const reader = new MarketClient({ contractId: deployment.market, ...network });
const dollars = new DollarClient({ contractId: deployment.dollar, ...network });

export const txUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`;

export interface Asset {
  symbol: string;
  oracle: string;
  ticker: string;
  sigma: number;
  decimals: number;
  resolution: number;
}

export interface MarketRow {
  id: number;
  asset: string;
  creator: string;
  level: number;
  levelRaw: bigint;
  deadline: number;
  window: number;
  tradingEnds: number;
  /** The pool's chance of YES, 0 to 1. */
  chance: number;
  /** The model's chance at the oracle's latest price. Null when that price is stale. */
  fair: number | null;
  spot: number | null;
  volume: bigint;
  trades: number;
  seed: bigint;
  outcome: Outcome;
}

const CHANCE = 1e15;

/** The public RPC refuses calls when it's busy, so reads get three tries. */
async function retry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt === 3 || error instanceof ContractError) throw error;
      await new Promise((r) => setTimeout(r, 400 * 2 ** attempt * (0.5 + Math.random())));
    }
  }
}

/** The contract said no. `code` is the name of the error in contracts/market/src/types.rs. */
export class ContractError extends Error {
  constructor(public code: string) {
    super(MESSAGES[code] ?? `The contract refused: ${code}.`);
  }
}

const MESSAGES: Record<string, string> = {
  BadSchedule: "That deadline doesn't work. Trading has to stay open for at least 5 minutes, and the deadline must be within 8 days.",
  BadAmount: "That amount is too small or too large.",
  LongShot: "That price is too far away: the chance would be under 3% or over 97%. Pick a level closer to today's price.",
  Paused: "Trading is paused. You can still collect from settled markets.",
  TradingClosed: "Trading has stopped for this market.",
  StalePrice: "The oracle hasn't posted a price in the last 15 minutes, so trading is on hold. Try again soon.",
  Slippage: "The price moved while you were deciding. Check the new price and try again.",
  TooBigForPool: "That's more than this pool can take. Try a smaller amount.",
  NotEnoughTickets: "You don't hold that many tickets.",
  TooEarly: "This market can't settle yet. It opens for settlement 10 minutes after the deadline.",
  NotSettled: "This market hasn't settled yet.",
  NothingToClaim: "There's nothing to collect here.",
};

function unwrap<T>(result: T | contract.Result<T>): T {
  const r = result as contract.Result<T>;
  if (r && typeof r === "object" && "isErr" in r && typeof r.isErr === "function") {
    if (r.isErr()) throw new ContractError(r.unwrapErr().message);
    return r.unwrap();
  }
  return result as T;
}

const read = <T>(call: () => Promise<{ result: T | contract.Result<T> }>) => retry(async () => unwrap((await call()).result));

export async function fetchAssets(): Promise<Map<string, Asset>> {
  const list = (await read(() => reader.assets())) as unknown as [string, AssetConfig][];
  return new Map(
    list.map(([symbol, a]) => [
      symbol,
      { symbol, oracle: a.oracle, ticker: a.ticker, sigma: a.sigma_bps / 10_000, decimals: a.decimals, resolution: a.resolution },
    ]),
  );
}

function toRow(view: MarketView, assets: Map<string, Asset>): MarketRow {
  const m = view.market;
  const scale = 10 ** (assets.get(m.asset)?.decimals ?? 14);
  return {
    id: m.id,
    asset: m.asset,
    creator: m.creator,
    level: Number(m.level) / scale,
    levelRaw: m.level,
    deadline: Number(m.deadline),
    window: Number(m.window),
    tradingEnds: Number(m.deadline - m.window),
    chance: Number(view.chance) / CHANCE,
    fair: view.fair == null ? null : Number(view.fair) / CHANCE,
    spot: view.spot == null ? null : Number(view.spot) / scale,
    volume: m.volume,
    trades: m.trades,
    seed: m.seed,
    outcome: m.outcome,
  };
}

/** Run `work` over `items` a few at a time: the public RPC refuses bursts. */
async function inGroups<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(work))));
  return out;
}

const PAGE = 25;
/** Markets last up to 8 days, so an open one can sit behind a few hundred newer ones. */
const LOOK_BACK = 300;
/** Blocks of markets that have all settled. They can't change, so they're read once. */
const settledBlocks = new Map<number, MarketRow[]>();

/** The recent markets, newest first. Ids are read in fixed blocks: 1 to 25, 26 to 50, and so on. */
export async function fetchMarkets(assets: Map<string, Asset>): Promise<MarketRow[]> {
  const count = await read(() => reader.count());
  const blocks: number[] = [];
  for (let first = Math.floor((count - 1) / PAGE) * PAGE; first >= 0 && first > count - LOOK_BACK; first -= PAGE) blocks.push(first);
  const pages = await inGroups(blocks, 4, async (first) => {
    const known = settledBlocks.get(first);
    if (known) return known;
    const size = Math.min(PAGE, count - first);
    const views = await read(() => reader.markets({ before: first + size + 1, limit: size }));
    const rows = views.map((v) => toRow(v, assets));
    if (rows.length === PAGE && rows.every((m) => m.outcome !== Outcome.Open)) settledBlocks.set(first, rows);
    return rows;
  });
  return pages.flat();
}

/** One wallet's tickets in each of these markets. */
export async function fetchPositions(who: string, ids: number[]): Promise<[number, Position][]> {
  const slices: number[][] = [];
  for (let i = 0; i < ids.length; i += 40) slices.push(ids.slice(i, i + 40));
  const pages = await inGroups(slices, 4, (slice) => read(() => reader.positions({ who, ids: slice })));
  return pages.flatMap((page, i) => page.map((p, j): [number, Position] => [slices[i][j], p]));
}

export const quoteBuy = (id: number, side: Side, amount: bigint) => read(() => reader.quote_buy({ id, side, amount }));
export const quoteSell = (id: number, side: Side, tickets: bigint) => read(() => reader.quote_sell({ id, side, tickets }));
export const dollarBalance = (who: string) => read(() => dollars.balance({ id: who }));

/** The dollars it takes to buy `tickets`, found by asking the contract for a few quotes. */
export async function costOf(id: number, side: Side, tickets: bigint, startPrice: number): Promise<bigint> {
  let amount = BigInt(Math.ceil(Number(tickets) * Math.min(0.98, Math.max(startPrice, 0.02)) * 1.03));
  for (let i = 0; i < 4; i++) {
    const got = await quoteBuy(id, side, amount);
    const next = (amount * tickets) / got;
    const change = next > amount ? next - amount : amount - next;
    amount = next;
    if (change * 500n < amount) break;
  }
  return amount;
}

export async function fetchFixing(asset: string, deadline: number, window: number): Promise<Fixing | null> {
  return (await read(() => reader.fixing({ asset, deadline: BigInt(deadline), window: BigInt(window) }))) ?? null;
}

// ---- the oracle, read directly so the app never relies on our word for a price ----

type PriceData = { price: bigint; timestamp: bigint };
interface OracleClient {
  prices(args: { asset: unknown; records: number }): Promise<{ result: PriceData[] | undefined }>;
  price(args: { asset: unknown; timestamp: bigint }): Promise<{ result: PriceData | undefined }>;
}
const oracles = new Map<string, Promise<OracleClient>>();

function oracleFor(asset: Asset) {
  let client = oracles.get(asset.oracle);
  if (!client) {
    client = retry(() => contract.Client.from({ contractId: asset.oracle, ...network })) as unknown as Promise<OracleClient>;
    client.catch(() => oracles.delete(asset.oracle));
    oracles.set(asset.oracle, client);
  }
  return client;
}
const oracleId = (asset: Asset) => ({ tag: "Other", values: [asset.ticker] });

/** The most prices Reflector returns from one call. Ask for more and it returns nothing. */
const MAX_RECORDS = 20;

/** The oracle's latest prices, oldest first. */
export async function recentPrices(asset: Asset): Promise<OraclePrice[]> {
  const oracle = await oracleFor(asset);
  const { result: rows } = await retry(() => oracle.prices({ asset: oracleId(asset), records: MAX_RECORDS }));
  if (!rows) throw new Error("The oracle returned no price history.");
  return rows.map((p) => ({ price: p.price, timestamp: Number(p.timestamp) })).sort((a, b) => a.timestamp - b.timestamp);
}

/** Every price the oracle still has in `(start, end]`. */
export function pricesBetween(asset: Asset, start: number, end: number): Promise<Map<number, bigint>> {
  const times: number[] = [];
  for (let t = start + asset.resolution; t <= end; t += asset.resolution) times.push(t);
  return pricesAt(asset, times);
}

/** The prices the oracle still has for these times. */
export async function pricesAt(asset: Asset, times: number[]): Promise<Map<number, bigint>> {
  const oracle = await oracleFor(asset);
  const out = new Map<number, bigint>();
  await inGroups(times, 3, async (t) => {
    const p = await retry(async () => (await oracle.price({ asset: oracleId(asset), timestamp: BigInt(t) })).result);
    if (p) out.set(t, p.price);
  });
  return out;
}

// ---- transactions ----

export interface Receipt<T> {
  value: T;
  hash: string;
}

type Sendable<T> = contract.AssembledTransaction<T | contract.Result<T>>;

async function send<T>(pending: Promise<unknown>): Promise<Receipt<T>> {
  const tx = (await pending) as Sendable<T>;
  unwrap(tx.result); // stop here with the contract's reason if the dry run failed
  const sent = await tx.signAndSend();
  if (sent.getTransactionResponse?.status === "FAILED") throw new Error("Stellar rejected that transaction, so nothing changed. Please try again.");
  return { value: unwrap(sent.result) as T, hash: sent.sendTransactionResponse?.hash ?? "" };
}

/** The calls one wallet can make. */
export function actionsFor(keypair: Keypair) {
  const who = keypair.publicKey();
  const signer = { publicKey: who, ...contract.basicNodeSigner(keypair, network.networkPassphrase) };
  const market = new MarketClient({ contractId: deployment.market, ...network, ...signer });
  const dollar = new DollarClient({ contractId: deployment.dollar, ...network, ...signer });
  return {
    faucet: () => send<bigint>(dollar.faucet({ to: who })),
    buy: (id: number, side: Side, amount: bigint, min_tickets: bigint) => send<bigint>(market.buy({ who, id, side, amount, min_tickets })),
    sell: (id: number, side: Side, tickets: bigint, min_dollars: bigint) => send<bigint>(market.sell({ who, id, side, tickets, min_dollars })),
    open: (asset: string, level: bigint, deadline: number, window: number, seed: bigint) =>
      send<number>(market.open({ creator: who, asset, level, deadline: BigInt(deadline), window: BigInt(window), seed })),
    settle: (id: number) => send<Outcome>(market.settle({ id })),
    claim: (id: number) => send<bigint>(market.claim({ id, who })),
  };
}
export type Actions = ReturnType<typeof actionsFor>;
