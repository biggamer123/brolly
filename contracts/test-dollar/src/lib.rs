//! A test dollar with a faucet, so anyone can try Closeline on testnet. It is not money.
//!
//! It implements the standard token interface (SEP-41), so the market contract can't tell it
//! from USDC: a real deployment only passes a different token address.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token::TokenInterface, Address,
    Env, MuxedAddress, String,
};
use soroban_token_sdk::events::{Approve, Burn, MintWithAmountOnly, Transfer, TransferWithAmountOnly};

pub const DOLLAR: i128 = 10_000_000;
pub const FAUCET_AMOUNT: i128 = 100 * DOLLAR;
/// The faucet only tops up addresses holding less than this.
pub const FAUCET_BELOW: i128 = 25 * DOLLAR;
pub const FAUCET_EVERY: u64 = 3600;

const DAY: u32 = 17_280;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Balance(Address),
    Allowance(Address, Address),
    LastFaucet(Address),
}

#[contracttype]
#[derive(Clone)]
struct Allowance {
    amount: i128,
    live_until_ledger: u32,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NegativeAmount = 1,
    InsufficientBalance = 2,
    InsufficientAllowance = 3,
    /// An allowance can't expire in the past.
    BadExpiry = 4,
    /// The faucet is for addresses holding under $25.
    EnoughAlready = 5,
    /// The faucet works once an hour per address.
    FaucetTooSoon = 6,
}

#[contract]
pub struct TestDollar;

#[contractimpl]
impl TestDollar {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
    }

    /// Give `to` $100, once an hour, if it holds under $25. Anyone can ask for anyone.
    pub fn faucet(env: Env, to: Address) -> i128 {
        if balance(&env, &to) >= FAUCET_BELOW {
            panic_with_error!(&env, Error::EnoughAlready);
        }
        let key = DataKey::LastFaucet(to.clone());
        let now = env.ledger().timestamp();
        let last: Option<u64> = env.storage().temporary().get(&key);
        if last.is_some_and(|t| now < t + FAUCET_EVERY) {
            panic_with_error!(&env, Error::FaucetTooSoon);
        }
        env.storage().temporary().set(&key, &now);
        // Outlives the hour it has to be remembered for.
        env.storage().temporary().extend_ttl(&key, DAY / 12, DAY / 12);
        mint(&env, &to, FAUCET_AMOUNT);
        FAUCET_AMOUNT
    }

    /// Create test dollars, for the wallet that seeds the demo markets.
    pub fn mint(env: Env, to: Address, amount: i128) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        mint(&env, &to, amount);
    }
}

#[contractimpl]
impl TokenInterface for TestDollar {
    fn allowance(env: Env, from: Address, spender: Address) -> i128 {
        allowance(&env, &from, &spender).amount
    }

    fn approve(env: Env, from: Address, spender: Address, amount: i128, live_until_ledger: u32) {
        from.require_auth();
        check_amount(&env, amount);
        let current = env.ledger().sequence();
        if amount > 0 && live_until_ledger < current {
            panic_with_error!(&env, Error::BadExpiry);
        }
        let key = DataKey::Allowance(from.clone(), spender.clone());
        env.storage().temporary().set(&key, &Allowance { amount, live_until_ledger });
        if amount > 0 {
            let live_for = live_until_ledger - current;
            env.storage().temporary().extend_ttl(&key, live_for, live_for);
        }
        Approve { from, spender, amount, live_until_ledger }.publish(&env);
    }

    fn balance(env: Env, id: Address) -> i128 {
        balance(&env, &id)
    }

    fn transfer(env: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        let dest = to.address();
        move_balance(&env, &from, &dest, amount);
        match to.id() {
            Some(id) => Transfer { from, to: dest, to_muxed_id: Some(id), amount }.publish(&env),
            None => TransferWithAmountOnly { from, to: dest, amount }.publish(&env),
        }
    }

    fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&env, &from, &spender, amount);
        move_balance(&env, &from, &to, amount);
        TransferWithAmountOnly { from, to, amount }.publish(&env);
    }

    fn burn(env: Env, from: Address, amount: i128) {
        from.require_auth();
        debit(&env, &from, amount);
        Burn { from, amount }.publish(&env);
    }

    fn burn_from(env: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&env, &from, &spender, amount);
        debit(&env, &from, amount);
        Burn { from, amount }.publish(&env);
    }

    fn decimals(_env: Env) -> u32 {
        7
    }

    fn name(env: Env) -> String {
        String::from_str(&env, "Closeline Test Dollar")
    }

    fn symbol(env: Env) -> String {
        String::from_str(&env, "tUSD")
    }
}

fn check_amount(env: &Env, amount: i128) {
    if amount < 0 {
        panic_with_error!(env, Error::NegativeAmount);
    }
}

fn balance(env: &Env, id: &Address) -> i128 {
    env.storage().persistent().get(&DataKey::Balance(id.clone())).unwrap_or(0)
}

fn set_balance(env: &Env, id: &Address, amount: i128) {
    let key = DataKey::Balance(id.clone());
    env.storage().persistent().set(&key, &amount);
    env.storage().persistent().extend_ttl(&key, 2 * DAY, 7 * DAY);
}

fn debit(env: &Env, from: &Address, amount: i128) {
    check_amount(env, amount);
    let held = balance(env, from);
    if held < amount {
        panic_with_error!(env, Error::InsufficientBalance);
    }
    set_balance(env, from, held - amount);
}

fn move_balance(env: &Env, from: &Address, to: &Address, amount: i128) {
    debit(env, from, amount);
    set_balance(env, to, balance(env, to) + amount);
}

fn mint(env: &Env, to: &Address, amount: i128) {
    check_amount(env, amount);
    set_balance(env, to, balance(env, to) + amount);
    MintWithAmountOnly { to: to.clone(), amount }.publish(env);
}

fn allowance(env: &Env, from: &Address, spender: &Address) -> Allowance {
    let key = DataKey::Allowance(from.clone(), spender.clone());
    env.storage()
        .temporary()
        .get::<_, Allowance>(&key)
        .filter(|a| a.live_until_ledger >= env.ledger().sequence())
        .unwrap_or(Allowance { amount: 0, live_until_ledger: 0 })
}

fn spend_allowance(env: &Env, from: &Address, spender: &Address, amount: i128) {
    check_amount(env, amount);
    let current = allowance(env, from, spender);
    if current.amount < amount {
        panic_with_error!(env, Error::InsufficientAllowance);
    }
    if amount > 0 {
        let key = DataKey::Allowance(from.clone(), spender.clone());
        env.storage().temporary().set(&key, &Allowance { amount: current.amount - amount, ..current });
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger, MuxedAddress as _};

    fn setup() -> (Env, TestDollarClient<'static>, Address, Address) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_000_000);
        let id = env.register(TestDollar, (Address::generate(&env),));
        let client = TestDollarClient::new(&env, &id);
        let (a, b) = (Address::generate(&env), Address::generate(&env));
        (env, client, a, b)
    }

    #[test]
    fn faucet_is_hourly_and_only_for_low_balances() {
        let (env, token, a, b) = setup();
        assert_eq!(token.faucet(&a), FAUCET_AMOUNT);
        assert_eq!(token.try_faucet(&a), Err(Ok(Error::EnoughAlready.into())));
        token.transfer(&a, &b, &FAUCET_AMOUNT);
        assert_eq!(token.try_faucet(&a), Err(Ok(Error::FaucetTooSoon.into())));
        env.ledger().set_timestamp(1_000_000 + FAUCET_EVERY);
        token.faucet(&a);
        assert_eq!((token.balance(&a), token.balance(&b)), (FAUCET_AMOUNT, FAUCET_AMOUNT));
    }

    #[test]
    fn transfers_need_a_balance_and_a_positive_amount() {
        let (env, token, a, b) = setup();
        token.faucet(&a);
        assert_eq!(
            token.try_transfer(&a, &b, &(FAUCET_AMOUNT + 1)),
            Err(Ok(Error::InsufficientBalance.into()))
        );
        assert_eq!(token.try_transfer(&a, &b, &-1), Err(Ok(Error::NegativeAmount.into())));
        token.transfer(&a, &a, &DOLLAR);
        assert_eq!(token.balance(&a), FAUCET_AMOUNT);
        let muxed = MuxedAddress::new(b.clone(), 42);
        token.transfer(&a, &muxed, &DOLLAR);
        assert_eq!(token.balance(&b), DOLLAR);
        token.burn(&b, &DOLLAR);
        assert_eq!(token.balance(&b), 0);
        let _ = env;
    }

    #[test]
    fn allowances_are_spent_and_expire() {
        let (env, token, a, b) = setup();
        token.faucet(&a);
        let until = env.ledger().sequence() + 100;
        token.approve(&a, &b, &(3 * DOLLAR), &until);
        token.transfer_from(&b, &a, &b, &(2 * DOLLAR));
        assert_eq!((token.balance(&b), token.allowance(&a, &b)), (2 * DOLLAR, DOLLAR));
        assert_eq!(
            token.try_transfer_from(&b, &a, &b, &(2 * DOLLAR)),
            Err(Ok(Error::InsufficientAllowance.into()))
        );
        env.ledger().set_sequence_number(until + 1);
        assert_eq!(token.allowance(&a, &b), 0);
    }
}
