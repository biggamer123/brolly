//! Keeping a market's pool in line with time and with the oracle.

use pmamm::{chance_above, decay, liquidity_for, price, reserves, Pool, ONE};
use soroban_sdk::Env;

use crate::{
    oracle::{OracleAsset, OracleClient, PriceData},
    types::{AssetConfig, Error, Market},
};

/// Trades need an oracle price at most this old. Reflector posts every 5 minutes.
pub const MAX_PRICE_AGE: u64 = 900;
/// A pool further than this from the fair chance is re-pegged before the next trade.
pub const BAND: i128 = ONE / 20;
/// Re-pegging keeps the price between 2% and 98%.
const MIN_PEG: i128 = ONE / 50;

/// The oracle's latest price, if it's fresh.
pub fn latest_price(env: &Env, asset: &AssetConfig) -> Result<PriceData, Error> {
    let now = env.ledger().timestamp();
    match OracleClient::new(env, &asset.oracle).try_lastprice(&OracleAsset::Other(asset.ticker.clone())) {
        Ok(Ok(Some(p))) if p.price > 0 && p.timestamp + MAX_PRICE_AGE >= now => Ok(p),
        _ => Err(Error::StalePrice),
    }
}

/// The model's chance of YES if the asset is at `spot` now.
///
/// The market settles on an average over the window, and the average of a random walk over a
/// window has only a third of the window's variance. So the time that counts is the time until
/// the window opens plus a third of the window.
pub fn fair_chance(market: &Market, spot: i128, now: u64) -> i128 {
    let secs = market.trading_ends().saturating_sub(now) + market.window / 3;
    chance_above(spot, market.level, market.sigma_bps as i128 * (ONE / 10_000), secs)
}

pub fn pool(market: &Market) -> Pool {
    Pool { x: market.pool_yes, y: market.pool_no, l: market.liquidity }
}

/// Shrink the pool's liquidity for the time that has passed, as the dynamic pm-AMM does. The
/// price doesn't change, and the tickets it frees go to the creator.
pub fn decay_to(market: &mut Market, now: u64) {
    let end = market.trading_ends();
    let now = now.min(end);
    if now <= market.synced_at {
        return;
    }
    let before = market.liquidity;
    market.liquidity = decay(before, end - market.synced_at, end - now);
    let yes = market.pool_yes * market.liquidity / before;
    let no = market.pool_no * market.liquidity / before;
    release(market, yes, no);
    market.synced_at = now;
}

/// If the pool has drifted more than [`BAND`] from the fair chance, move it there.
///
/// Nobody trades against the pool to do this: it only hands its surplus tickets back to the
/// creator, until what's left sits on the curve at the fair price. So a price move can't be
/// picked off by whoever trades first, and no keeper has to push the pool back. The cost is some
/// liquidity each time.
pub fn repeg(market: &mut Market, fair: i128) {
    let fair = fair.clamp(MIN_PEG, ONE - MIN_PEG);
    if (price(&pool(market)) - fair).abs() <= BAND {
        return;
    }
    let liquidity = liquidity_for(fair, market.pool_yes, market.pool_no);
    if liquidity <= 0 {
        return;
    }
    let (yes, no) = reserves(fair, liquidity);
    release(market, yes.min(market.pool_yes), no.min(market.pool_no));
    market.liquidity = liquidity;
}

/// Shrink the pool to `yes` and `no` tickets and give the rest to the creator.
fn release(market: &mut Market, yes: i128, no: i128) {
    market.creator_yes += market.pool_yes - yes;
    market.creator_no += market.pool_no - no;
    market.pool_yes = yes;
    market.pool_no = no;
}
