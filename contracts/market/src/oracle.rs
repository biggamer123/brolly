//! The part of the SEP-40 price oracle interface that Closeline reads. Reflector implements it.

use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol};

/// An asset as SEP-40 names it.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OracleAsset {
    Stellar(Address),
    Other(Symbol),
}

/// One oracle price and the time it's for.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "OracleClient")]
#[allow(dead_code)]
pub trait PriceOracle {
    fn decimals(env: Env) -> u32;
    /// Seconds between prices.
    fn resolution(env: Env) -> u32;
    fn lastprice(env: Env, asset: OracleAsset) -> Option<PriceData>;
    fn price(env: Env, asset: OracleAsset, timestamp: u64) -> Option<PriceData>;
}
