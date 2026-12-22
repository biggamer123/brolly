extern crate std;

use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short,
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Env, Symbol,
};

use crate::{
    oracle::{OracleAsset, PriceData},
    rule::{EXTRA_WINDOWS, SETTLE_DELAY, SETTLE_WITHIN},
    types::{Error, Outcome, Side},
    Closeline, CloselineClient, DOLLAR, MIN_TRADE,
};
use pmamm::ONE;

const E14: i128 = 100_000_000_000_000;
const STEP: u64 = 300;
const HOUR: u64 = 3600;
/// A Reflector-style timestamp: a whole number of 5-minute steps.
const START: u64 = 1_798_000_200;

// ---- a stand-in for Reflector ----

#[contracttype]
enum MockKey {
    At(u64),
    Last,
}

#[contract]
struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn decimals(_env: Env) -> u32 {
        14
    }
    pub fn resolution(_env: Env) -> u32 {
        STEP as u32
    }
    pub fn lastprice(env: Env, _asset: OracleAsset) -> Option<PriceData> {
        env.storage().instance().get(&MockKey::Last)
    }
    pub fn price(env: Env, _asset: OracleAsset, timestamp: u64) -> Option<PriceData> {
        let price = env.storage().instance().get(&MockKey::At(timestamp))?;
        Some(PriceData { price, timestamp })
    }
    pub fn post(env: Env, timestamp: u64, price: i128) {
        env.storage().instance().set(&MockKey::At(timestamp), &price);
        env.storage().instance().set(&MockKey::Last, &PriceData { price, timestamp });
    }
}

struct World {
    env: Env,
    closeline: CloselineClient<'static>,
    oracle: MockOracleClient<'static>,
    token: TokenClient<'static>,
    house: Address,
    alice: Address,
    bob: Address,
}

const BTC: Symbol = symbol_short!("BTC");

impl World {
    fn new() -> World {
        let env = Env::default();
        env.mock_all_auths();
        env.cost_estimate().budget().reset_unlimited();
        env.ledger().set_timestamp(START);
        let admin = Address::generate(&env);
        let token_id = env.register_stellar_asset_contract_v2(admin.clone()).address();
        let oracle = MockOracleClient::new(&env, &env.register(MockOracle, ()));
        oracle.post(&START, &(45_000 * E14));
        let closeline = CloselineClient::new(&env, &env.register(Closeline, (&admin, &token_id)));
        closeline.list_asset(&BTC, &oracle.address, &BTC, &5_000);
        let wallet = || {
            let who = Address::generate(&env);
            StellarAssetClient::new(&env, &token_id).mint(&who, &(1_000 * DOLLAR));
            who
        };
        let (house, alice, bob) = (wallet(), wallet(), wallet());
        World { token: TokenClient::new(&env, &token_id), closeline, oracle, house, alice, bob, env }
    }

    /// Move to `t`, with a fresh oracle price for that moment.
    fn go(&self, t: u64, price: i128) {
        self.env.ledger().set_timestamp(t);
        self.oracle.post(&(t / STEP * STEP), &(price * E14));
    }

    /// A one-day market on BTC at `level`, seeded with $100.
    fn open(&self, level: i128) -> u32 {
        self.closeline.open(&self.house, &BTC, &(level * E14), &(START + 24 * HOUR), &HOUR, &(100 * DOLLAR))
    }

    /// Post a price for every step of the hour before `end`, skipping the given steps (1 to 12).
    fn post_window(&self, end: u64, price: i128, skip: &[u64]) {
        for i in 1..=12 {
            if !skip.contains(&i) {
                self.oracle.post(&(end - HOUR + i * STEP), &(price * E14));
            }
        }
    }

    /// Every YES and every NO ticket is part of a complete set, and the contract holds a dollar
    /// for each set plus the fees.
    fn assert_solvent(&self, id: u32) {
        let m = self.closeline.market(&id).market;
        // Read stored state, not the synced view: the sums don't change either way.
        let people = [&self.house, &self.alice, &self.bob].map(|w| self.closeline.position(&id, w));
        let yes: i128 = people.iter().map(|p| p.yes).sum();
        let no: i128 = people.iter().map(|p| p.no).sum();
        assert_eq!(m.pool_yes + m.creator_yes + yes, m.sets, "YES tickets");
        assert_eq!(m.pool_no + m.creator_no + no, m.sets, "NO tickets");
        assert_eq!(self.token.balance(&self.closeline.address), m.sets + m.fees, "dollars held");
    }
}

// ---- opening ----

#[test]
fn a_market_opens_at_the_fair_chance() {
    let w = World::new();
    let id = w.open(45_000);
    let v = w.closeline.market(&id);
    assert_eq!(id, 1);
    assert!((v.chance - ONE / 2).abs() < ONE / 50, "at the money is about even: {}", v.chance);
    assert!((v.chance - v.fair.unwrap()).abs() < ONE / 1_000_000);
    assert_eq!(w.token.balance(&w.house), 900 * DOLLAR);
    w.assert_solvent(id);

    let higher = w.closeline.market(&w.open(46_000)).chance;
    let lower = w.closeline.market(&w.open(44_000)).chance;
    assert!(higher < v.chance && v.chance < lower);
}

#[test]
fn opening_checks_its_inputs() {
    let w = World::new();
    let (day, seed, level) = (START + 24 * HOUR, 100 * DOLLAR, 45_000 * E14);
    let open = |asset: &Symbol, level: i128, deadline: u64, window: u64, seed: i128| {
        w.closeline.try_open(&w.house, asset, &level, &deadline, &window, &seed).unwrap_err().unwrap()
    };
    assert_eq!(open(&symbol_short!("DOGE"), level, day, HOUR, seed), Error::UnknownAsset);
    assert_eq!(open(&BTC, level, day + 1, HOUR, seed), Error::BadSchedule);
    assert_eq!(open(&BTC, level, day, HOUR + 1, seed), Error::BadSchedule);
    assert_eq!(open(&BTC, level, day, 2 * STEP, seed), Error::BadSchedule);
    assert_eq!(open(&BTC, level, day, 13 * STEP, seed), Error::BadSchedule);
    assert_eq!(open(&BTC, level, START + HOUR, HOUR, seed), Error::BadSchedule);
    assert_eq!(open(&BTC, level, START + 9 * 24 * HOUR, HOUR, seed), Error::BadSchedule);
    assert_eq!(open(&BTC, 0, day, HOUR, seed), Error::BadLevel);
    assert_eq!(open(&BTC, level, day, HOUR, DOLLAR), Error::BadAmount);
    assert_eq!(open(&BTC, 60_000 * E14, day, HOUR, seed), Error::LongShot);
    w.env.ledger().set_timestamp(START + 1_000);
    assert_eq!(open(&BTC, level, day, HOUR, seed), Error::StalePrice);
}

// ---- trading ----

#[test]
fn buying_moves_the_price_and_selling_moves_it_back() {
    let w = World::new();
    let id = w.open(45_000);
    let before = w.closeline.market(&id).chance;
    let quote = w.closeline.quote_buy(&id, &Side::Yes, &DOLLAR);
    let tickets = w.closeline.buy(&w.alice, &id, &Side::Yes, &DOLLAR, &quote);
    assert_eq!(tickets, quote);
    assert!(
        tickets > 17 * DOLLAR / 10 && tickets < 21 * DOLLAR / 10,
        "about two tickets at 50 cents: {tickets}"
    );
    assert!(w.closeline.market(&id).chance > before);
    w.assert_solvent(id);

    let back = w.closeline.sell(&w.alice, &id, &Side::Yes, &tickets, &0);
    assert!(back < DOLLAR && back > 9 * DOLLAR / 10, "both fees and nothing more: {back}");
    w.assert_solvent(id);
    let p = w.closeline.position(&id, &w.alice);
    assert_eq!((p.yes, p.spent, p.received), (0, DOLLAR, back));
}

#[test]
fn trades_check_their_limits() {
    let w = World::new();
    let id = w.open(45_000);
    let c = &w.closeline;
    let quote = c.quote_buy(&id, &Side::No, &DOLLAR);
    assert_eq!(c.try_buy(&w.alice, &id, &Side::No, &DOLLAR, &(quote + 1)), Err(Ok(Error::Slippage)));
    assert_eq!(c.try_buy(&w.alice, &id, &Side::No, &(MIN_TRADE - 1), &0), Err(Ok(Error::BadAmount)));
    assert_eq!(c.try_buy(&w.alice, &id, &Side::No, &-DOLLAR, &0), Err(Ok(Error::BadAmount)));
    assert_eq!(c.try_buy(&w.alice, &id, &Side::No, &(960 * DOLLAR), &0), Err(Ok(Error::TooBigForPool)));
    assert_eq!(c.try_buy(&w.alice, &9, &Side::No, &DOLLAR, &0), Err(Ok(Error::UnknownMarket)));
    assert_eq!(c.try_sell(&w.alice, &id, &Side::No, &DOLLAR, &0), Err(Ok(Error::NotEnoughTickets)));
    assert_eq!(c.try_sell(&w.alice, &id, &Side::No, &-DOLLAR, &0), Err(Ok(Error::BadAmount)));
    let tickets = c.buy(&w.alice, &id, &Side::No, &DOLLAR, &0);
    assert_eq!(c.try_sell(&w.alice, &id, &Side::Yes, &tickets, &0), Err(Ok(Error::NotEnoughTickets)));
    assert_eq!(c.try_sell(&w.alice, &id, &Side::No, &tickets, &DOLLAR), Err(Ok(Error::Slippage)));
}

#[test]
fn trading_stops_when_the_window_opens_or_the_price_is_stale() {
    let w = World::new();
    let id = w.open(45_000);
    w.env.ledger().set_timestamp(START + 901);
    assert_eq!(w.closeline.try_buy(&w.alice, &id, &Side::Yes, &DOLLAR, &0), Err(Ok(Error::StalePrice)));
    w.go(START + 23 * HOUR - 1, 45_000);
    w.closeline.buy(&w.alice, &id, &Side::Yes, &DOLLAR, &0);
    w.go(START + 23 * HOUR, 45_000);
    assert_eq!(w.closeline.try_buy(&w.alice, &id, &Side::Yes, &DOLLAR, &0), Err(Ok(Error::TradingClosed)));
}

#[test]
fn a_stale_pool_is_repegged_before_it_can_be_picked_off() {
    let w = World::new();
    let id = w.open(45_000);
    let cheap = w.closeline.quote_buy(&id, &Side::Yes, &DOLLAR);
    // Bitcoin jumps 2%. The pool still sits at the old price, but no one can buy there.
    w.go(START + STEP, 45_900);
    let v = w.closeline.market(&id);
    assert!(v.fair.unwrap() > ONE * 7 / 10);
    assert!((v.chance - v.fair.unwrap()).abs() < ONE / 1_000);
    let now = w.closeline.buy(&w.alice, &id, &Side::Yes, &DOLLAR, &0);
    assert!(now < cheap * 3 / 4, "bought {now}, the stale pool would have given {cheap}");
    w.assert_solvent(id);
}

#[test]
fn small_moves_leave_the_pool_to_the_traders() {
    let w = World::new();
    let id = w.open(45_000);
    w.closeline.buy(&w.alice, &id, &Side::Yes, &DOLLAR, &0);
    let traded = w.closeline.market(&id).chance;
    w.go(START + STEP, 45_020);
    let v = w.closeline.market(&id);
    assert!((v.chance - traded).abs() < ONE / 10_000, "within the band, the traders' price stands");
}

// ---- settling ----

#[test]
fn a_market_settles_on_the_average_and_pays_out_everything() {
    let w = World::new();
    let id = w.open(45_000);
    let end = START + 24 * HOUR;
    let yes = w.closeline.buy(&w.alice, &id, &Side::Yes, &(5 * DOLLAR), &0);
    w.closeline.buy(&w.bob, &id, &Side::No, &(3 * DOLLAR), &0);
    assert_eq!(w.closeline.try_claim(&id, &w.alice), Err(Ok(Error::NotSettled)));

    // The last print is far below the level, but the average is above it.
    w.post_window(end, 45_100, &[12]);
    w.oracle.post(&end, &(44_500 * E14));
    w.env.ledger().set_timestamp(end + SETTLE_DELAY - 1);
    assert_eq!(w.closeline.try_settle(&id), Err(Ok(Error::TooEarly)));
    w.env.ledger().set_timestamp(end + SETTLE_DELAY);
    assert_eq!(w.closeline.settle(&id), Outcome::Yes);
    assert_eq!(w.closeline.settle(&id), Outcome::Yes);

    let fixing = w.closeline.fixing(&BTC, &end, &HOUR).unwrap();
    assert_eq!(fixing.average, Some((45_100 * 11 + 44_500) * E14 / 12));
    assert_eq!((fixing.prices.len(), fixing.extra_windows), (12, 0));

    let before = w.token.balance(&w.alice);
    assert_eq!(w.closeline.claim(&id, &w.alice), yes);
    assert_eq!(w.token.balance(&w.alice), before + yes);
    assert_eq!(w.closeline.try_claim(&id, &w.alice), Err(Ok(Error::NothingToClaim)));
    assert_eq!(w.closeline.try_claim(&id, &w.bob), Err(Ok(Error::NothingToClaim)));
    w.closeline.claim(&id, &w.house);
    assert_eq!(w.closeline.try_claim(&id, &w.house), Err(Ok(Error::NothingToClaim)));
    assert_eq!(w.token.balance(&w.closeline.address), 0, "nothing is left behind");
}

#[test]
fn exactly_at_the_level_is_yes_and_markets_share_a_fixing() {
    let w = World::new();
    let (at, above) = (w.open(45_000), w.open(45_001));
    let end = START + 24 * HOUR;
    w.post_window(end, 45_000, &[]);
    w.env.ledger().set_timestamp(end + SETTLE_DELAY);
    assert_eq!(w.closeline.settle(&at), Outcome::Yes);
    // Even if the oracle's history then vanished, the second market uses the same receipt.
    w.post_window(end, 1, &[]);
    assert_eq!(w.closeline.settle(&above), Outcome::No);
}

#[test]
fn a_few_missing_prices_are_fine_but_a_gap_moves_the_window() {
    let end = START + 24 * HOUR;
    let settle_with = |skip: &[u64]| {
        let w = World::new();
        let id = w.open(45_000);
        w.post_window(end, 45_100, skip);
        w.post_window(end + HOUR, 44_000, &[]);
        w.env.ledger().set_timestamp(end + SETTLE_DELAY);
        let first = w.closeline.try_settle(&id);
        w.env.ledger().set_timestamp(end + HOUR + SETTLE_DELAY);
        let outcome = w.closeline.settle(&id);
        (first.is_ok(), outcome, w.closeline.fixing(&BTC, &end, &HOUR).unwrap().extra_windows)
    };
    // Up to 3 of 12 missing, never two in a row: the scheduled window counts.
    assert_eq!(settle_with(&[1, 5, 12]), (true, Outcome::Yes, 0));
    // Two in a row, or too many: wait for the next full window, and its prices decide.
    assert_eq!(settle_with(&[6, 7]), (false, Outcome::No, 1));
    assert_eq!(settle_with(&[2, 4, 6, 8]), (false, Outcome::No, 1));
}

#[test]
fn a_wild_price_is_ignored() {
    let w = World::new();
    let id = w.open(45_000);
    let end = START + 24 * HOUR;
    w.post_window(end, 45_100, &[]);
    // One bad print would drag the average down by 3,700 and flip the result.
    w.oracle.post(&(end - HOUR + 4 * STEP), &E14);
    w.env.ledger().set_timestamp(end + SETTLE_DELAY);
    assert_eq!(w.closeline.settle(&id), Outcome::Yes);
    let fixing = w.closeline.fixing(&BTC, &end, &HOUR).unwrap();
    assert_eq!((fixing.average, fixing.prices.len()), (Some(45_100 * E14), 11));
}

#[test]
fn no_complete_window_or_no_settlement_in_time_voids_the_market() {
    let end = START + 24 * HOUR;
    for (post, at) in
        [(false, end + HOUR * EXTRA_WINDOWS as u64 + SETTLE_DELAY), (true, end + SETTLE_WITHIN + 1)]
    {
        let w = World::new();
        let id = w.open(45_000);
        let yes = w.closeline.buy(&w.alice, &id, &Side::Yes, &DOLLAR, &0);
        let no = w.closeline.buy(&w.alice, &id, &Side::No, &DOLLAR, &0);
        if post {
            w.post_window(end, 45_100, &[]);
        }
        w.env.ledger().set_timestamp(at);
        assert_eq!(w.closeline.settle(&id), Outcome::Void);
        assert_eq!(w.closeline.claim(&id, &w.alice), (yes + no) / 2);
        w.closeline.claim(&id, &w.house);
        assert!(w.token.balance(&w.closeline.address) <= 1, "at most a rounding unit stays behind");
    }
}

// ---- the whole life of a market, at random ----

/// 12 markets with random trades, times and price moves. After every step the contract must hold
/// a dollar for every ticket that could win, and after settlement it must pay out all of it.
fn random_markets(mut seed: u64) {
    let mut random = |n: u64| {
        // xorshift64
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % n
    };
    let (mut trades, mut sales) = (0, 0);
    for round in 0..12u64 {
        let w = World::new();
        let id = w.open(44_000 + random(2_000) as i128);
        let end = START + 24 * HOUR;
        let (mut t, mut price) = (START, 45_000i128);
        while t < end - HOUR - 7_200 {
            t += 60 + random(5_400);
            price += random(601) as i128 - 300;
            w.go(t, price);
            let who = if random(2) == 0 { &w.alice } else { &w.bob };
            let side = if random(2) == 0 { Side::Yes } else { Side::No };
            let held = w.closeline.position(&id, who);
            let held = if side == Side::Yes { held.yes } else { held.no };
            if held > DOLLAR && random(3) == 0 {
                sales += w.closeline.try_sell(who, &id, &side, &held, &0).is_ok() as u32;
            } else {
                let amount = MIN_TRADE + random(8 * DOLLAR as u64) as i128;
                trades += w.closeline.try_buy(who, &id, &side, &amount, &0).is_ok() as u32;
            }
            w.assert_solvent(id);
        }
        if round % 5 != 0 {
            w.post_window(end, price, &[]);
        }
        w.env.ledger().set_timestamp(end + 2 * HOUR + SETTLE_DELAY);
        let outcome = w.closeline.settle(&id);
        assert_eq!(outcome == Outcome::Void, round % 5 == 0);
        for who in [&w.alice, &w.bob, &w.house] {
            let _ = w.closeline.try_claim(&id, who);
        }
        assert!(w.token.balance(&w.closeline.address) <= 3, "only rounding units stay behind");
        let total: i128 = [&w.alice, &w.bob, &w.house].iter().map(|a| w.token.balance(a)).sum();
        assert!((3_000 * DOLLAR - 3..=3_000 * DOLLAR).contains(&total));
    }
    assert!(trades > 100 && sales > 15, "{trades} buys, {sales} sales");
}

// Four tests, so they run side by side.
#[test]
fn random_trading_never_breaks_solvency_1() {
    random_markets(42);
}
#[test]
fn random_trading_never_breaks_solvency_2() {
    random_markets(1_337);
}
#[test]
fn random_trading_never_breaks_solvency_3() {
    random_markets(2_026);
}
#[test]
fn random_trading_never_breaks_solvency_4() {
    random_markets(90_210);
}

// ---- who can do what ----

#[test]
fn the_admin_cannot_change_an_oracle_and_pausing_never_blocks_payouts() {
    let w = World::new();
    let id = w.open(45_000);
    w.closeline.buy(&w.alice, &id, &Side::Yes, &DOLLAR, &0);
    assert_eq!(
        w.closeline.try_list_asset(&BTC, &w.alice, &BTC, &5_000).unwrap_err().unwrap(),
        Error::AlreadyListed
    );
    assert_eq!(w.closeline.try_set_volatility(&BTC, &0), Err(Ok(Error::BadAsset)));
    let before = w.closeline.market(&id).fair;
    w.closeline.set_volatility(&BTC, &9_000);
    assert_eq!(w.closeline.market(&id).fair, before, "open markets keep their volatility");

    w.closeline.set_paused(&true);
    assert_eq!(w.closeline.try_buy(&w.alice, &id, &Side::Yes, &DOLLAR, &0), Err(Ok(Error::Paused)));
    let end = START + 24 * HOUR;
    w.post_window(end, 46_000, &[]);
    w.env.ledger().set_timestamp(end + SETTLE_DELAY);
    assert_eq!(w.closeline.settle(&id), Outcome::Yes);
    assert!(w.closeline.claim(&id, &w.alice) > 0);
}

#[test]
fn only_the_owner_can_spend_and_only_the_admin_can_administer() {
    let w = World::new();
    let id = w.open(45_000);
    w.closeline.buy(&w.alice, &id, &Side::Yes, &DOLLAR, &0);
    w.env.set_auths(&[]);
    assert!(w.closeline.try_buy(&w.alice, &id, &Side::Yes, &DOLLAR, &0).is_err());
    assert!(w.closeline.try_sell(&w.alice, &id, &Side::Yes, &DOLLAR, &0).is_err());
    assert!(w.closeline.try_set_paused(&true).is_err());
    assert!(w.closeline.try_set_volatility(&BTC, &4_000).is_err());
    assert!(w.closeline.try_list_asset(&symbol_short!("ETH"), &w.oracle.address, &BTC, &4_000).is_err());
}

#[test]
fn markets_are_listed_newest_first() {
    let w = World::new();
    for level in [44_800, 45_000, 45_200] {
        w.open(level);
    }
    let ids = |before: u32, limit: u32| -> std::vec::Vec<u32> {
        w.closeline.markets(&before, &limit).iter().map(|v| v.market.id).collect()
    };
    assert_eq!(ids(0, 2), [3, 2]);
    assert_eq!(ids(2, 5), [1]);
    assert!(ids(1, 5).is_empty());
    assert_eq!(w.closeline.count(), 3);
}
