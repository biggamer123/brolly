extern crate std;

use closeline_market::{
    types::{Outcome, Side},
    Closeline, CloselineClient, DOLLAR,
};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    vec, Address, Env, IntoVal, Map, Symbol,
};

use crate::{Asset, Error, PriceData, PriceLog, PriceLogClient, MAX_RECORDS, POST_WITHIN, STEP};

const E14: i128 = 100_000_000_000_000;
const START: u64 = 1_798_000_200;
const NVDA: Symbol = symbol_short!("NVDAx");
const SPY: Symbol = symbol_short!("SPYx");

fn log(env: &Env) -> (PriceLogClient<'static>, Address) {
    env.ledger().set_timestamp(START);
    let poster = Address::generate(env);
    (PriceLogClient::new(env, &env.register(PriceLog, (&poster,))), poster)
}

fn open_log() -> (Env, PriceLogClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    let (log, _) = log(&env);
    (env, log)
}

fn nvda(env: &Env, dollars: i128) -> Map<Symbol, i128> {
    Map::from_array(env, [(NVDA, dollars * E14)])
}

#[test]
fn a_posted_price_can_be_read_back() {
    let (env, log) = open_log();
    log.post(&START, &Map::from_array(&env, [(NVDA, 135 * E14), (SPY, 727 * E14)]));
    let nvda = PriceData { price: 135 * E14, timestamp: START };
    assert_eq!(log.price(&Asset::Other(NVDA), &START), Some(nvda.clone()));
    assert_eq!(log.lastprice(&Asset::Other(NVDA)), Some(nvda));
    assert_eq!(log.assets(), vec![&env, Asset::Other(NVDA), Asset::Other(SPY)]);
    assert_eq!(log.last_timestamp(), START);
    // Nothing for another time, another symbol, or an asset named by address.
    assert_eq!(log.price(&Asset::Other(NVDA), &(START - STEP)), None);
    assert_eq!(log.price(&Asset::Other(symbol_short!("TSLAx")), &START), None);
    assert_eq!(log.lastprice(&Asset::Stellar(Address::generate(&env))), None);
}

#[test]
fn a_price_can_never_be_changed() {
    let (env, log) = open_log();
    log.post(&START, &nvda(&env, 135));
    assert_eq!(log.try_post(&START, &nvda(&env, 136)), Err(Ok(Error::AlreadyPosted)));
    // Not even by adding an asset that was left out.
    let more = Map::from_array(&env, [(SPY, 727 * E14)]);
    assert_eq!(log.try_post(&START, &more), Err(Ok(Error::AlreadyPosted)));
    assert_eq!(log.price(&Asset::Other(NVDA), &START).unwrap().price, 135 * E14);
}

#[test]
fn prices_are_on_time_or_not_at_all() {
    let (env, log) = open_log();
    let post = |t: u64| log.try_post(&t, &nvda(&env, 135));
    assert_eq!(post(START + STEP), Err(Ok(Error::BadTime)), "from the future");
    assert_eq!(post(START - 1), Err(Ok(Error::BadTime)), "off the 5-minute marks");
    assert_eq!(post(START - POST_WITHIN), Err(Ok(Error::TooLate)), "10 minutes late");
    assert_eq!(post(START - POST_WITHIN + STEP), Ok(Ok(())), "5 minutes late");
    // An older price that arrives second doesn't become the newest one.
    env.ledger().set_timestamp(START + STEP);
    assert_eq!(post(START + STEP), Ok(Ok(())));
    assert_eq!(post(START), Ok(Ok(())));
    assert_eq!(log.last_timestamp(), START + STEP);
}

#[test]
fn bad_prices_are_refused() {
    let (env, log) = open_log();
    let refused = Err(Ok(Error::BadPrices));
    assert_eq!(log.try_post(&START, &Map::new(&env)), refused);
    assert_eq!(log.try_post(&START, &nvda(&env, 0)), refused);
    assert_eq!(log.try_post(&START, &nvda(&env, -1)), refused);
    let mut many = Map::new(&env);
    for i in 0..21 {
        many.set(Symbol::new(&env, &std::format!("S{i}")), 1);
    }
    assert_eq!(log.try_post(&START, &many), refused);
}

#[test]
fn only_the_poster_can_post() {
    let env = Env::default();
    let (log, poster) = log(&env);
    let prices = nvda(&env, 135);
    let try_as = |who: &Address| {
        let invoke = MockAuthInvoke {
            contract: &log.address,
            fn_name: "post",
            args: (START, prices.clone()).into_val(&env),
            sub_invokes: &[],
        };
        log.mock_auths(&[MockAuth { address: who, invoke: &invoke }]).try_post(&START, &prices).is_ok()
    };
    assert!(!try_as(&Address::generate(&env)));
    assert_eq!(log.last_timestamp(), 0);
    assert!(try_as(&poster));
}

#[test]
fn the_newest_price_survives_a_gap_but_not_a_long_one() {
    let (env, log) = open_log();
    log.post(&START, &nvda(&env, 135));
    for (back, still_there) in [(1, true), (2, true), (3, false)] {
        let t = START + back * STEP;
        env.ledger().set_timestamp(t);
        log.post(&t, &Map::from_array(&env, [(SPY, 727 * E14)]));
        assert_eq!(log.lastprice(&Asset::Other(NVDA)).is_some(), still_there, "{back} posts later");
    }
}

#[test]
fn history_comes_newest_first_and_skips_gaps() {
    let (env, log) = open_log();
    for i in 0..30 {
        let t = START + i * STEP;
        env.ledger().set_timestamp(t);
        if i != 27 {
            log.post(&t, &nvda(&env, 100 + i as i128));
        }
    }
    let prices = log.prices(&Asset::Other(NVDA), &5).unwrap();
    let dollars: std::vec::Vec<i128> = prices.iter().map(|p| p.price / E14).collect();
    assert_eq!(dollars, [129, 128, 126, 125]);
    // Asking for more than it gives back is fine.
    assert_eq!(log.prices(&Asset::Other(NVDA), &500).unwrap().len(), MAX_RECORDS - 1);
    assert_eq!(log.prices(&Asset::Other(SPY), &5), None);
}

/// The whole path: a stock market opens, trades and settles on prices from this log.
#[test]
fn a_market_settles_on_the_log() {
    let (env, log) = open_log();
    env.cost_estimate().budget().reset_unlimited();
    let admin = Address::generate(&env);
    let token = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let market = CloselineClient::new(&env, &env.register(Closeline, (&admin, &token)));
    let (house, alice) = (Address::generate(&env), Address::generate(&env));
    for who in [&house, &alice] {
        StellarAssetClient::new(&env, &token).mint(who, &(1_000 * DOLLAR));
    }

    // It can't be listed before it has a price.
    assert!(market.try_list_asset(&NVDA, &log.address, &NVDA, &6_000).is_err());
    log.post(&START, &nvda(&env, 135));
    market.list_asset(&NVDA, &log.address, &NVDA, &6_000);

    let deadline = START + 4 * 3600;
    let id = market.open(&house, &NVDA, &(135 * E14), &deadline, &3600, &(100 * DOLLAR));
    let tickets = market.buy(&alice, &id, &Side::Yes, &(10 * DOLLAR), &0);

    // The price ends higher, with one post missing in the last hour.
    let mut t = START + STEP;
    while t <= deadline {
        env.ledger().set_timestamp(t);
        if t != deadline - 2 * STEP {
            log.post(&t, &nvda(&env, 140));
        }
        t += STEP;
    }
    // By the time it can settle, the missing price can't be added.
    env.ledger().set_timestamp(deadline + POST_WITHIN);
    assert_eq!(log.try_post(&deadline, &nvda(&env, 100)), Err(Ok(Error::TooLate)));
    assert_eq!(market.settle(&id), Outcome::Yes);
    assert_eq!(market.fixing(&NVDA, &deadline, &3600).unwrap().prices.len(), 11);
    assert_eq!(market.claim(&id, &alice), tickets);
}
