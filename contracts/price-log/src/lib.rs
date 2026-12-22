//! A public price log, for assets that no oracle on Stellar covers. Closeline uses it for
//! tokenized stocks, with prices copied from Kraken.
//!
//! One key posts the prices, so you have to trust it to copy them honestly. The contract limits
//! what it can do:
//!
//! - Each 5-minute price can be posted once and can never be changed.
//! - It has to arrive within 10 minutes of its time. A market can't settle until those 10 minutes
//!   have passed, so no price can be added once a result could be worked out.
//! - The key can't be replaced, and the contract can't be upgraded.
//!
//! It answers the same calls as Reflector (SEP-40), so the market contract can't tell them apart.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, Env, Map, Symbol, Vec,
};

/// Seconds between prices.
pub const STEP: u64 = 300;
/// How long after its time a price may still be posted. The market waits this long to settle.
pub const POST_WITHIN: u64 = 600;
/// The most assets in one post, and the most prices from one call to `prices`.
pub const MAX_ASSETS: u32 = 20;
pub const MAX_RECORDS: u32 = 20;

const DAY: u32 = 17_280;
/// Markets settle within 12 hours. Prices stay for two days, so results can be checked after that.
const KEEP: u32 = 2 * DAY;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Poster,
    /// The time of the newest price.
    Latest,
    /// Every asset's price at one time.
    At(u64),
}

/// An asset as SEP-40 names it. This log only knows assets by symbol.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The time isn't a whole multiple of 5 minutes, or hasn't come yet.
    BadTime = 1,
    /// It's more than 10 minutes past this price's time.
    TooLate = 2,
    /// Prices for this time are already posted. They can't be changed.
    AlreadyPosted = 3,
    /// No prices, too many, or one that isn't positive.
    BadPrices = 4,
}

#[contractevent]
pub struct Posted {
    #[topic]
    pub timestamp: u64,
    pub prices: Map<Symbol, i128>,
}

#[contract]
pub struct PriceLog;

#[contractimpl]
impl PriceLog {
    pub fn __constructor(env: Env, poster: Address) {
        env.storage().instance().set(&DataKey::Poster, &poster);
        env.storage().instance().set(&DataKey::Latest, &0u64);
    }

    /// Post every asset's price for one 5-minute mark. Only the poster can, and only once.
    pub fn post(env: Env, timestamp: u64, prices: Map<Symbol, i128>) -> Result<(), Error> {
        poster(&env).require_auth();
        let now = env.ledger().timestamp();
        if !timestamp.is_multiple_of(STEP) || timestamp > now {
            return Err(Error::BadTime);
        }
        if now >= timestamp + POST_WITHIN {
            return Err(Error::TooLate);
        }
        if prices.is_empty() || prices.len() > MAX_ASSETS || prices.values().iter().any(|p| p <= 0) {
            return Err(Error::BadPrices);
        }
        let key = DataKey::At(timestamp);
        let slots = env.storage().temporary();
        if slots.has(&key) {
            return Err(Error::AlreadyPosted);
        }
        slots.set(&key, &prices);
        slots.extend_ttl(&key, KEEP, KEEP);

        let instance = env.storage().instance();
        instance.set(&DataKey::Latest, &timestamp.max(latest(&env)));
        instance.extend_ttl(DAY, 7 * DAY);
        Posted { timestamp, prices }.publish(&env);
        Ok(())
    }

    // ---- SEP-40, as Reflector answers it ----

    pub fn decimals(_env: Env) -> u32 {
        14
    }

    pub fn resolution(_env: Env) -> u32 {
        STEP as u32
    }

    /// The price at exactly this time, if it was posted.
    pub fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        let Asset::Other(symbol) = asset else { return None };
        let prices: Map<Symbol, i128> = env.storage().temporary().get(&DataKey::At(timestamp))?;
        Some(PriceData { price: prices.get(symbol)?, timestamp })
    }

    /// The newest price, if this asset has one in the last three posts.
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let latest = latest(&env);
        (0..3).find_map(|back| Self::price(env.clone(), asset.clone(), latest.checked_sub(back * STEP)?))
    }

    /// The newest prices, newest first, from the last `records` 5-minute marks (20 at most).
    pub fn prices(env: Env, asset: Asset, records: u32) -> Option<Vec<PriceData>> {
        let latest = latest(&env);
        let mut found = Vec::new(&env);
        for back in 0..records.min(MAX_RECORDS) as u64 {
            let Some(timestamp) = latest.checked_sub(back * STEP) else { break };
            if let Some(price) = Self::price(env.clone(), asset.clone(), timestamp) {
                found.push_back(price);
            }
        }
        (!found.is_empty()).then_some(found)
    }

    /// The assets in the newest post.
    pub fn assets(env: Env) -> Vec<Asset> {
        let prices: Option<Map<Symbol, i128>> = env.storage().temporary().get(&DataKey::At(latest(&env)));
        let mut assets = Vec::new(&env);
        for symbol in prices.unwrap_or(Map::new(&env)).keys() {
            assets.push_back(Asset::Other(symbol));
        }
        assets
    }

    pub fn last_timestamp(env: Env) -> u64 {
        latest(&env)
    }

    /// The only address that can post.
    pub fn poster(env: Env) -> Address {
        poster(&env)
    }
}

fn poster(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Poster).unwrap()
}

fn latest(env: &Env) -> u64 {
    env.storage().instance().get(&DataKey::Latest).unwrap()
}

#[cfg(test)]
mod test;
