use soroban_sdk::{contracterror, contracttype, Address, Symbol, Vec};

use crate::oracle::PriceData;

/// Which ticket: YES pays $1 if the average ends at or above the level, NO if it doesn't.
#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Side {
    Yes = 0,
    No = 1,
}

#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Outcome {
    Open = 0,
    Yes = 1,
    No = 2,
    /// No complete price window: every ticket pays 50 cents.
    Void = 3,
}

/// An asset markets can be opened on, and where its price comes from. The oracle and ticker
/// can never change once listed, because open markets settle from them.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AssetConfig {
    pub oracle: Address,
    pub ticker: Symbol,
    /// Yearly volatility used for fair chances, 5000 = 50%.
    pub sigma_bps: u32,
    /// Decimals of the oracle's prices.
    pub decimals: u32,
    /// Seconds between the oracle's prices.
    pub resolution: u32,
}

/// One question: "will the asset's average price over the last `window` seconds before
/// `deadline` be at or above `level`?"
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Market {
    pub id: u32,
    pub creator: Address,
    pub asset: Symbol,
    /// In the oracle's decimals.
    pub level: i128,
    pub deadline: u64,
    /// Length of the settlement window. Trading stops when it opens.
    pub window: u64,
    pub sigma_bps: u32,
    pub opened_at: u64,
    pub seed: i128,

    /// The pool: YES tickets, NO tickets and liquidity as of `synced_at` (see `pmamm::Pool`).
    pub pool_yes: i128,
    pub pool_no: i128,
    pub liquidity: i128,
    pub synced_at: u64,

    /// Tickets the pool has handed back to the creator as liquidity decayed.
    pub creator_yes: i128,
    pub creator_no: i128,

    /// Complete sets in existence: the dollars held to pay winners.
    pub sets: i128,
    /// Trading fees, paid to the creator after settlement.
    pub fees: i128,
    pub volume: i128,
    pub trades: u32,

    pub outcome: Outcome,
    pub creator_paid: bool,
}

impl Market {
    pub fn trading_ends(&self) -> u64 {
        self.deadline - self.window
    }
}

/// A market with its live numbers. Chances are scaled by 1e15.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MarketView {
    pub market: Market,
    /// The pool's price of a YES ticket for the next trade.
    pub chance: i128,
    /// The model's fair chance at the oracle's latest price, if that price is fresh.
    pub fair: Option<i128>,
    /// The oracle's latest price and the time it's for, if fresh.
    pub spot: Option<i128>,
    pub spot_time: Option<u64>,
}

/// What one address holds in one market.
#[contracttype]
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Position {
    pub yes: i128,
    pub no: i128,
    /// Dollars paid in, fees included.
    pub spent: i128,
    /// Dollars taken out by selling.
    pub received: i128,
    /// Dollars paid out after settlement.
    pub payout: i128,
    pub claimed: bool,
}

/// The settlement price of an asset for one deadline and window, shared by every market that
/// asks about it. This is the receipt: it holds every oracle price that was used.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Fixing {
    /// Average of `prices`, in the oracle's decimals. `None` if no window was complete.
    pub average: Option<i128>,
    pub window_start: u64,
    pub window_end: u64,
    /// 0 for the scheduled window, 1 or 2 if a gap moved settlement to a later one.
    pub extra_windows: u32,
    pub prices: Vec<PriceData>,
    pub fixed_at: u64,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Token,
    Paused,
    Count,
    /// Symbols of every listed asset.
    Assets,
    Asset(Symbol),
    Market(u32),
    Position(u32, Address),
    /// Asset, deadline, window.
    Fixing(Symbol, u64, u64),
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The asset isn't listed.
    UnknownAsset = 1,
    /// The asset is already listed: its oracle can't be changed.
    AlreadyListed = 2,
    /// Volatility must be 1% to 500% a year, and the oracle must post at least every 15 minutes.
    BadAsset = 3,
    /// No market with this id.
    UnknownMarket = 4,
    /// The deadline or window doesn't fit the rules (see `open`).
    BadSchedule = 5,
    /// The level must be positive.
    BadLevel = 6,
    /// Amount too small, too large, or negative.
    BadAmount = 7,
    /// The level is so far from the price that the chance is outside 3% to 97%.
    LongShot = 8,
    /// Opening and trading are paused. Settling and claiming never are.
    Paused = 9,
    /// Trading has stopped for this market.
    TradingClosed = 10,
    /// The oracle has no price from the last 15 minutes.
    StalePrice = 11,
    /// The price moved past the caller's limit.
    Slippage = 12,
    /// The trade is too big for the pool.
    TooBigForPool = 13,
    /// The caller doesn't hold that many tickets.
    NotEnoughTickets = 14,
    /// The settlement window, or the next one it needs, hasn't closed yet.
    TooEarly = 15,
    /// The market isn't settled yet.
    NotSettled = 16,
    /// Nothing (more) to pay to this address.
    NothingToClaim = 17,
}
