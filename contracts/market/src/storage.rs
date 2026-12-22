//! Reading and writing the ledger, and keeping entries alive.

use soroban_sdk::{Address, Env, IntoVal, Symbol, TryFromVal, Val, Vec};

use crate::types::{AssetConfig, DataKey, Error, Fixing, Market, Position};

/// Ledgers in a day at 5 seconds each.
const DAY: u32 = 17_280;

// Rent is paid by whoever sends the transaction, so we renew an entry only when it's written
// within two days of expiring, and then for a week. An entry that does expire isn't lost: the
// network restores it in the next transaction that needs it. The contract's own code and
// instance are renewed from outside (`stellar contract extend`), never at a trader's cost.
const RENEW_BELOW: u32 = 2 * DAY;
const RENEW_TO: u32 = 7 * DAY;

fn load<T: TryFromVal<Env, Val>>(env: &Env, key: &DataKey) -> Option<T> {
    env.storage().persistent().get(key)
}

fn save<T: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &T) {
    env.storage().persistent().set(key, value);
    env.storage().persistent().extend_ttl(key, RENEW_BELOW, RENEW_TO);
}

pub fn admin(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Admin).unwrap()
}

pub fn token(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Token).unwrap()
}

pub fn paused(env: &Env) -> bool {
    env.storage().instance().get(&DataKey::Paused).unwrap_or(false)
}

pub fn count(env: &Env) -> u32 {
    env.storage().instance().get(&DataKey::Count).unwrap_or(0)
}

pub fn assets(env: &Env) -> Vec<Symbol> {
    env.storage().instance().get(&DataKey::Assets).unwrap_or(Vec::new(env))
}

pub fn asset(env: &Env, symbol: &Symbol) -> Result<AssetConfig, Error> {
    env.storage().instance().get(&DataKey::Asset(symbol.clone())).ok_or(Error::UnknownAsset)
}

pub fn set_asset(env: &Env, symbol: &Symbol, config: &AssetConfig) {
    env.storage().instance().set(&DataKey::Asset(symbol.clone()), config);
}

pub fn market(env: &Env, id: u32) -> Result<Market, Error> {
    load(env, &DataKey::Market(id)).ok_or(Error::UnknownMarket)
}

pub fn set_market(env: &Env, market: &Market) {
    save(env, &DataKey::Market(market.id), market);
}

pub fn position(env: &Env, id: u32, who: &Address) -> Position {
    load(env, &DataKey::Position(id, who.clone())).unwrap_or_default()
}

pub fn set_position(env: &Env, id: u32, who: &Address, position: &Position) {
    save(env, &DataKey::Position(id, who.clone()), position);
}

pub fn fixing(env: &Env, asset: &Symbol, deadline: u64, window: u64) -> Option<Fixing> {
    load(env, &DataKey::Fixing(asset.clone(), deadline, window))
}

pub fn set_fixing(env: &Env, asset: &Symbol, deadline: u64, window: u64, fixing: &Fixing) {
    save(env, &DataKey::Fixing(asset.clone(), deadline, window), fixing);
}
