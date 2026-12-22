//! Closeline: YES/NO price tickets on Stellar.
//!
//! A ticket asks one question about a real price: "will Bitcoin's average price over the hour
//! before Friday 4 PM be at or above $45,000?" A YES ticket pays $1 if so, a NO ticket pays $1
//! if not. Tickets trade against a pm-AMM pool held by this contract, so each winning ticket is
//! backed by a dollar the contract already holds.
//!
//! The oracle does the three jobs a trusted operator usually does:
//!
//! - **Opening.** The creator picks a level and a deadline. The contract works out the starting
//!   chance from the oracle's price, so a market can't be opened at a silly price.
//! - **Trading.** Before each trade the pool is checked against the oracle, and re-pegged if it
//!   has gone stale (see [`pool::repeg`]).
//! - **Settling.** Anyone can call [`Closeline::settle`]. The contract reads the window's prices
//!   from the oracle's own history and applies the published rule (see [`rule`]).
//!
//! The admin can list assets, set the volatility used for *new* markets, and pause opening and
//! trading. It can't touch a pool, a ticket, a result or a payout, and the contract can't be
//! upgraded.
#![no_std]

mod events;
pub mod oracle;
pub mod pool;
pub mod rule;
mod storage;
#[cfg(test)]
mod test;
pub mod types;

use pmamm::{cash_for_no, cash_for_yes, liquidity_for, no_out, price, reserves, yes_out, MAX_AMOUNT, ONE};
use soroban_sdk::{contract, contractimpl, token::TokenClient, Address, Env, Symbol, Vec};

use oracle::OracleClient;
use types::{AssetConfig, DataKey, Error, Fixing, Market, MarketView, Outcome, Position, Side};

/// One dollar, and one ticket: 7 decimals, like every Stellar asset.
pub const DOLLAR: i128 = 10_000_000;
/// 2% on the dollar side of each trade, paid to the market's creator.
pub const FEE_BPS: i128 = 200;
pub const MIN_TRADE: i128 = DOLLAR / 100;
pub const MIN_SEED: i128 = 10 * DOLLAR;
/// The most a pool or a single trade may hold. Keeps the maths well inside its limits.
pub const MAX_SEED: i128 = 100_000 * DOLLAR;
/// Markets open between 3% and 97%: long shots are too cheap to push around.
pub const MIN_OPEN_CHANCE: i128 = 3 * ONE / 100;
pub const MIN_TRADING_TIME: u64 = 300;
pub const MAX_DURATION: u64 = 8 * 24 * 3600;
pub const MIN_WINDOW_PRICES: u64 = 3;

#[contract]
pub struct Closeline;

#[contractimpl]
impl Closeline {
    /// `token` is the dollar that tickets are bought with and paid in (7 decimals).
    pub fn __constructor(env: Env, admin: Address, token: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Token, &token);
    }

    // ---- admin ----

    /// List an asset. Its oracle and ticker are then fixed for good.
    pub fn list_asset(
        env: Env,
        asset: Symbol,
        oracle: Address,
        ticker: Symbol,
        sigma_bps: u32,
    ) -> Result<(), Error> {
        storage::admin(&env).require_auth();
        if storage::asset(&env, &asset).is_ok() {
            return Err(Error::AlreadyListed);
        }
        let client = OracleClient::new(&env, &oracle);
        let config = AssetConfig {
            ticker,
            sigma_bps,
            decimals: client.decimals(),
            resolution: client.resolution(),
            oracle,
        };
        // A price must exist now, so a typo in the ticker fails here and not at settlement.
        pool::latest_price(&env, &config)?;
        if !valid_sigma(sigma_bps)
            || config.resolution == 0
            || config.resolution > 900
            || config.decimals > 14
        {
            return Err(Error::BadAsset);
        }
        storage::set_asset(&env, &asset, &config);
        let mut assets = storage::assets(&env);
        assets.push_back(asset);
        env.storage().instance().set(&DataKey::Assets, &assets);
        Ok(())
    }

    /// Change the volatility used for markets opened from now on.
    pub fn set_volatility(env: Env, asset: Symbol, sigma_bps: u32) -> Result<(), Error> {
        storage::admin(&env).require_auth();
        let mut config = storage::asset(&env, &asset)?;
        if !valid_sigma(sigma_bps) {
            return Err(Error::BadAsset);
        }
        config.sigma_bps = sigma_bps;
        storage::set_asset(&env, &asset, &config);
        Ok(())
    }

    /// Stop or restart opening and trading. Settling and claiming always work.
    pub fn set_paused(env: Env, paused: bool) {
        storage::admin(&env).require_auth();
        env.storage().instance().set(&DataKey::Paused, &paused);
    }

    // ---- markets ----

    /// Open a market and seed its pool with `seed` dollars. Returns its id.
    ///
    /// - `deadline` and `window` must be whole multiples of the oracle's resolution.
    /// - `window` must hold 3 to 12 oracle prices (15 to 60 minutes on Reflector).
    /// - Trading must stay open for at least 5 minutes, and the deadline be within 8 days.
    ///
    /// The creator gets back the pool's tickets and all trading fees after settlement. That can
    /// be more or less than the seed.
    pub fn open(
        env: Env,
        creator: Address,
        asset: Symbol,
        level: i128,
        deadline: u64,
        window: u64,
        seed: i128,
    ) -> Result<u32, Error> {
        creator.require_auth();
        if storage::paused(&env) {
            return Err(Error::Paused);
        }
        let config = storage::asset(&env, &asset)?;
        let now = env.ledger().timestamp();
        let step = config.resolution as u64;
        let prices = window / step;
        if !window.is_multiple_of(step)
            || !deadline.is_multiple_of(step)
            || !(MIN_WINDOW_PRICES..=rule::MAX_PRICES as u64).contains(&prices)
            || deadline < now + window + MIN_TRADING_TIME
            || deadline > now + MAX_DURATION
        {
            return Err(Error::BadSchedule);
        }
        if level <= 0 {
            return Err(Error::BadLevel);
        }
        if !(MIN_SEED..=MAX_SEED).contains(&seed) {
            return Err(Error::BadAmount);
        }

        let mut market = Market {
            id: storage::count(&env) + 1,
            creator: creator.clone(),
            asset: asset.clone(),
            level,
            deadline,
            window,
            sigma_bps: config.sigma_bps,
            opened_at: now,
            seed,
            pool_yes: 0,
            pool_no: 0,
            liquidity: 0,
            synced_at: now,
            creator_yes: 0,
            creator_no: 0,
            sets: seed,
            fees: 0,
            volume: 0,
            trades: 0,
            outcome: Outcome::Open,
            creator_paid: false,
        };
        let spot = pool::latest_price(&env, &config)?;
        let chance = pool::fair_chance(&market, spot.price, now);
        if !(MIN_OPEN_CHANCE..=ONE - MIN_OPEN_CHANCE).contains(&chance) {
            return Err(Error::LongShot);
        }
        // The seed mints as many YES as NO tickets. The pool takes what the curve needs at the
        // opening chance, and the creator keeps the rest.
        market.liquidity = liquidity_for(chance, seed, seed);
        let (yes, no) = reserves(chance, market.liquidity);
        (market.pool_yes, market.pool_no) = (yes, no);
        (market.creator_yes, market.creator_no) = (seed - yes, seed - no);

        collect(&env, &creator, seed);
        storage::set_market(&env, &market);
        env.storage().instance().set(&DataKey::Count, &market.id);
        events::Opened { id: market.id, creator, asset, level, deadline, window, seed, chance }.publish(&env);
        Ok(market.id)
    }

    /// Spend `amount` dollars on YES or NO tickets. Fails if fewer than `min_tickets` would come
    /// back. Returns the tickets bought.
    pub fn buy(
        env: Env,
        who: Address,
        id: u32,
        side: Side,
        amount: i128,
        min_tickets: i128,
    ) -> Result<i128, Error> {
        who.require_auth();
        let mut market = tradable(&env, id)?;
        let order = price_buy(&market, side, amount)?;
        if order.tickets < min_tickets {
            return Err(Error::Slippage);
        }
        collect(&env, &who, amount);
        let mut position = storage::position(&env, id, &who);
        match side {
            Side::Yes => {
                market.pool_yes -= order.from_pool;
                market.pool_no += order.net;
                position.yes += order.tickets;
            }
            Side::No => {
                market.pool_no -= order.from_pool;
                market.pool_yes += order.net;
                position.no += order.tickets;
            }
        }
        position.spent += amount;
        market.sets += order.net;
        market.fees += amount - order.net;
        market.volume += amount;
        market.trades += 1;
        storage::set_market(&env, &market);
        storage::set_position(&env, id, &who, &position);
        events::Bought { id, who, side, paid: amount, tickets: order.tickets }.publish(&env);
        Ok(order.tickets)
    }

    /// Sell `tickets` YES or NO tickets back to the pool. Fails if less than `min_dollars` would
    /// come back. Returns the dollars received.
    pub fn sell(
        env: Env,
        who: Address,
        id: u32,
        side: Side,
        tickets: i128,
        min_dollars: i128,
    ) -> Result<i128, Error> {
        who.require_auth();
        let mut market = tradable(&env, id)?;
        let mut position = storage::position(&env, id, &who);
        let held = match side {
            Side::Yes => &mut position.yes,
            Side::No => &mut position.no,
        };
        if *held < tickets {
            return Err(Error::NotEnoughTickets);
        }
        let order = price_sell(&market, side, tickets)?;
        if order.dollars < min_dollars {
            return Err(Error::Slippage);
        }
        *held -= tickets;
        position.received += order.dollars;
        match side {
            Side::Yes => {
                market.pool_yes += tickets - order.gross;
                market.pool_no -= order.gross;
            }
            Side::No => {
                market.pool_no += tickets - order.gross;
                market.pool_yes -= order.gross;
            }
        }
        market.sets -= order.gross;
        market.fees += order.gross - order.dollars;
        market.volume += order.gross;
        market.trades += 1;
        storage::set_market(&env, &market);
        storage::set_position(&env, id, &who, &position);
        pay(&env, &who, order.dollars);
        events::Sold { id, who, side, tickets, received: order.dollars }.publish(&env);
        Ok(order.dollars)
    }

    /// Settle a market from the oracle's price history. Anyone can call this, from 10 minutes
    /// after the deadline. Calling it again changes nothing.
    pub fn settle(env: Env, id: u32) -> Result<Outcome, Error> {
        let mut market = storage::market(&env, id)?;
        if market.outcome != Outcome::Open {
            return Ok(market.outcome);
        }
        let fixing = match storage::fixing(&env, &market.asset, market.deadline, market.window) {
            Some(fixing) => fixing,
            None => {
                let config = storage::asset(&env, &market.asset)?;
                let fixing = rule::fix(&env, &config, market.deadline, market.window)?;
                storage::set_fixing(&env, &market.asset, market.deadline, market.window, &fixing);
                fixing
            }
        };
        market.outcome = match fixing.average {
            Some(average) if average >= market.level => Outcome::Yes,
            Some(_) => Outcome::No,
            None => Outcome::Void,
        };
        // The pool's tickets belong to the creator.
        market.creator_yes += market.pool_yes;
        market.creator_no += market.pool_no;
        (market.pool_yes, market.pool_no, market.liquidity) = (0, 0, 0);
        storage::set_market(&env, &market);
        events::Settled {
            id,
            asset: market.asset,
            outcome: market.outcome,
            level: market.level,
            average: fixing.average,
        }
        .publish(&env);
        Ok(market.outcome)
    }

    /// Pay `who` what they're owed in a settled market. Anyone can call this for anyone: the
    /// money only ever goes to the holder. Returns the dollars paid.
    pub fn claim(env: Env, id: u32, who: Address) -> Result<i128, Error> {
        let mut market = storage::market(&env, id)?;
        if market.outcome == Outcome::Open {
            return Err(Error::NotSettled);
        }
        let mut position = storage::position(&env, id, &who);
        let mut amount = 0;
        if !position.claimed {
            amount += payout(market.outcome, position.yes, position.no);
        }
        if who == market.creator && !market.creator_paid {
            amount += payout(market.outcome, market.creator_yes, market.creator_no) + market.fees;
            market.creator_paid = true;
            storage::set_market(&env, &market);
        }
        if amount == 0 {
            return Err(Error::NothingToClaim);
        }
        position.claimed = true;
        position.payout += amount;
        storage::set_position(&env, id, &who, &position);
        pay(&env, &who, amount);
        events::Claimed { id, who, amount }.publish(&env);
        Ok(amount)
    }

    // ---- reading ----

    pub fn market(env: Env, id: u32) -> Result<MarketView, Error> {
        Ok(view(&env, storage::market(&env, id)?))
    }

    /// Up to `limit` markets, newest first, starting below id `before` (0 for the newest).
    pub fn markets(env: Env, before: u32, limit: u32) -> Vec<MarketView> {
        let count = storage::count(&env);
        let mut id = if before == 0 { count } else { count.min(before - 1) };
        let mut out = Vec::new(&env);
        while id > 0 && out.len() < limit {
            if let Ok(market) = storage::market(&env, id) {
                out.push_back(view(&env, market));
            }
            id -= 1;
        }
        out
    }

    /// How many markets have been opened. Ids run from 1 to this.
    pub fn count(env: Env) -> u32 {
        storage::count(&env)
    }

    pub fn position(env: Env, id: u32, who: Address) -> Position {
        storage::position(&env, id, &who)
    }

    /// One address's positions in several markets, in the order asked.
    pub fn positions(env: Env, who: Address, ids: Vec<u32>) -> Vec<Position> {
        let mut out = Vec::new(&env);
        for id in ids.iter() {
            out.push_back(storage::position(&env, id, &who));
        }
        out
    }

    /// The tickets `amount` dollars would buy right now.
    pub fn quote_buy(env: Env, id: u32, side: Side, amount: i128) -> Result<i128, Error> {
        Ok(price_buy(&tradable(&env, id)?, side, amount)?.tickets)
    }

    /// The dollars selling `tickets` would return right now.
    pub fn quote_sell(env: Env, id: u32, side: Side, tickets: i128) -> Result<i128, Error> {
        Ok(price_sell(&tradable(&env, id)?, side, tickets)?.dollars)
    }

    /// The settlement receipt for an asset, deadline and window, once a market used it.
    pub fn fixing(env: Env, asset: Symbol, deadline: u64, window: u64) -> Option<Fixing> {
        storage::fixing(&env, &asset, deadline, window)
    }

    pub fn assets(env: Env) -> Vec<(Symbol, AssetConfig)> {
        let mut out = Vec::new(&env);
        for symbol in storage::assets(&env).iter() {
            if let Ok(config) = storage::asset(&env, &symbol) {
                out.push_back((symbol, config));
            }
        }
        out
    }

    pub fn token(env: Env) -> Address {
        storage::token(&env)
    }

    pub fn admin(env: Env) -> Address {
        storage::admin(&env)
    }

    pub fn paused(env: Env) -> bool {
        storage::paused(&env)
    }
}

/// A buy before it's booked. `net` dollars mint that many YES and NO tickets: the wanted side
/// goes to the buyer along with `from_pool` more, and the other side goes into the pool.
struct BuyOrder {
    net: i128,
    from_pool: i128,
    tickets: i128,
}

/// A sale before it's booked. `gross` complete sets are burned, and `dollars` is that less fees.
struct SellOrder {
    gross: i128,
    dollars: i128,
}

/// Load a market for trading, with its pool brought up to date.
fn tradable(env: &Env, id: u32) -> Result<Market, Error> {
    if storage::paused(env) {
        return Err(Error::Paused);
    }
    let mut market = storage::market(env, id)?;
    let now = env.ledger().timestamp();
    if market.outcome != Outcome::Open || now >= market.trading_ends() {
        return Err(Error::TradingClosed);
    }
    let spot = pool::latest_price(env, &storage::asset(env, &market.asset)?)?;
    pool::decay_to(&mut market, now);
    let fair = pool::fair_chance(&market, spot.price, now);
    pool::repeg(&mut market, fair);
    Ok(market)
}

fn price_buy(market: &Market, side: Side, amount: i128) -> Result<BuyOrder, Error> {
    if !(MIN_TRADE..=MAX_SEED).contains(&amount) {
        return Err(Error::BadAmount);
    }
    // Round the fee up.
    let net = amount - (amount * FEE_BPS + 9_999) / 10_000;
    if market.sets + net > MAX_AMOUNT {
        return Err(Error::TooBigForPool);
    }
    let pool = pool::pool(market);
    let from_pool = match side {
        Side::Yes => yes_out(&pool, net),
        Side::No => no_out(&pool, net),
    }
    .ok_or(Error::TooBigForPool)?;
    Ok(BuyOrder { net, from_pool, tickets: net + from_pool })
}

fn price_sell(market: &Market, side: Side, tickets: i128) -> Result<SellOrder, Error> {
    if !(MIN_TRADE..=MAX_AMOUNT).contains(&tickets) {
        return Err(Error::BadAmount);
    }
    let pool = pool::pool(market);
    let gross = match side {
        Side::Yes => cash_for_yes(&pool, tickets),
        Side::No => cash_for_no(&pool, tickets),
    }
    .ok_or(Error::TooBigForPool)?;
    let dollars = gross - (gross * FEE_BPS + 9_999) / 10_000;
    if dollars <= 0 {
        return Err(Error::BadAmount);
    }
    Ok(SellOrder { gross, dollars })
}

fn view(env: &Env, mut market: Market) -> MarketView {
    let now = env.ledger().timestamp();
    let settled = |chance| (chance, None, None);
    let (chance, fair, spot) = match market.outcome {
        Outcome::Yes => settled(ONE),
        Outcome::No => settled(0),
        Outcome::Void => settled(ONE / 2),
        Outcome::Open => {
            let spot = storage::asset(env, &market.asset).and_then(|a| pool::latest_price(env, &a)).ok();
            pool::decay_to(&mut market, now);
            let fair = spot.as_ref().map(|s| pool::fair_chance(&market, s.price, now));
            if let (Some(fair), true) = (fair, now < market.trading_ends()) {
                pool::repeg(&mut market, fair);
            }
            (price(&pool::pool(&market)), fair, spot)
        }
    };
    MarketView {
        market,
        chance,
        fair,
        spot: spot.as_ref().map(|s| s.price),
        spot_time: spot.as_ref().map(|s| s.timestamp),
    }
}

fn payout(outcome: Outcome, yes: i128, no: i128) -> i128 {
    match outcome {
        Outcome::Yes => yes,
        Outcome::No => no,
        Outcome::Void => (yes + no) / 2,
        Outcome::Open => 0,
    }
}

fn valid_sigma(sigma_bps: u32) -> bool {
    (100..=50_000).contains(&sigma_bps)
}

fn collect(env: &Env, from: &Address, amount: i128) {
    TokenClient::new(env, &storage::token(env)).transfer(from, env.current_contract_address(), &amount);
}

fn pay(env: &Env, to: &Address, amount: i128) {
    TokenClient::new(env, &storage::token(env)).transfer(&env.current_contract_address(), to, &amount);
}
