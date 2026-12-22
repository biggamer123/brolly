//! The settlement rule. It reads prices straight from the oracle, so nobody hands us a result.
//!
//! 1. The scheduled window is the last `window` seconds before the deadline. Trading stopped
//!    when it opened.
//! 2. The oracle posts one price per `resolution` seconds. We ask it for every one inside the
//!    window, by timestamp.
//! 3. A price more than 10% from the window's median is treated as missing.
//! 4. At least three quarters of the prices must be there, with never two missing in a row.
//! 5. If so, the plain average is the settlement price: at or above the level is YES.
//! 6. If not, the next window of the same length is tried, up to [`EXTRA_WINDOWS`] times. If
//!    none is complete, there is no settlement price and every ticket pays 50 cents.

use soroban_sdk::{Env, Vec};

use crate::{
    oracle::{OracleAsset, OracleClient, PriceData},
    types::{AssetConfig, Error, Fixing},
};

/// How many later windows may stand in for an incomplete one.
pub const EXTRA_WINDOWS: u32 = 2;
/// How long after a window ends we wait for the oracle to post its last price.
pub const SETTLE_DELAY: u64 = 600;
/// Oracles only keep recent prices (Reflector keeps under a day), so a market nobody settles in
/// 12 hours has no settlement price. Anyone can settle, so a winner always can.
pub const SETTLE_WITHIN: u64 = 12 * 3600;
/// The most prices a window can hold: an hour of 5-minute prices.
pub const MAX_PRICES: usize = 12;

/// Work out the settlement price for one deadline, or [`Error::TooEarly`].
pub fn fix(env: &Env, asset: &AssetConfig, deadline: u64, window: u64) -> Result<Fixing, Error> {
    let now = env.ledger().timestamp();
    if now < deadline + SETTLE_DELAY {
        return Err(Error::TooEarly);
    }
    if now <= deadline + SETTLE_WITHIN {
        for extra in 0..=EXTRA_WINDOWS {
            let end = deadline + window * extra as u64;
            if now < end + SETTLE_DELAY {
                return Err(Error::TooEarly);
            }
            let start = end - window;
            if let Some(prices) = complete_window(env, asset, start, end) {
                let sum: i128 = prices.iter().map(|p| p.price).sum();
                return Ok(Fixing {
                    average: Some(sum / prices.len() as i128),
                    window_start: start,
                    window_end: end,
                    extra_windows: extra,
                    prices,
                    fixed_at: now,
                });
            }
        }
    }
    Ok(Fixing {
        average: None,
        window_start: deadline - window,
        window_end: deadline,
        extra_windows: 0,
        prices: Vec::new(env),
        fixed_at: now,
    })
}

/// The oracle's prices in `(start, end]`, or `None` if too many are missing.
fn complete_window(env: &Env, asset: &AssetConfig, start: u64, end: u64) -> Option<Vec<PriceData>> {
    let oracle = OracleClient::new(env, &asset.oracle);
    let ticker = OracleAsset::Other(asset.ticker.clone());
    let step = asset.resolution as u64;

    let mut found = [0i128; MAX_PRICES];
    let mut slots = 0;
    let mut t = start + step;
    while t <= end {
        // `try_` so that an oracle error counts as a missing price instead of blocking settlement.
        if let Ok(Ok(Some(p))) = oracle.try_price(&ticker, &t) {
            if p.price > 0 {
                found[slots] = p.price;
            }
        }
        slots += 1;
        t += step;
    }

    let median = median(&found[..slots])?;
    let mut prices = Vec::new(env);
    let mut missed_last = false;
    for (i, &price) in found[..slots].iter().enumerate() {
        if price == 0 || (price - median).abs() > median / 10 {
            if missed_last {
                return None;
            }
            missed_last = true;
        } else {
            missed_last = false;
            prices.push_back(PriceData { price, timestamp: start + step * (i as u64 + 1) });
        }
    }
    (prices.len() as usize * 4 >= slots * 3).then_some(prices)
}

/// The middle price, ignoring missing ones (zeros).
fn median(found: &[i128]) -> Option<i128> {
    let mut sorted = [0i128; MAX_PRICES];
    let mut n = 0;
    for &price in found.iter().filter(|p| **p > 0) {
        let mut i = n;
        while i > 0 && sorted[i - 1] > price {
            sorted[i] = sorted[i - 1];
            i -= 1;
        }
        sorted[i] = price;
        n += 1;
    }
    (n > 0).then(|| sorted[n / 2])
}
