use crate::{reference::*, *};
use std::vec::Vec;

fn fx(v: f64) -> i128 {
    (v * ONE as f64).round() as i128
}

fn fl(v: i128) -> f64 {
    v as f64 / ONE as f64
}

#[track_caller]
fn near(got: f64, want: f64, tolerance: f64) {
    assert!((got - want).abs() <= tolerance, "got {got}, want {want} (within {tolerance})");
}

fn pool_at(chance: f64, deposit: i128) -> Pool {
    let l = liquidity_for(fx(chance), deposit, deposit);
    let (x, y) = reserves(fx(chance), l);
    Pool { x, y, l }
}

#[test]
fn normal_distribution_matches_the_reference() {
    for &(z, cdf, density) in NORMAL {
        near(fl(phi(fx(z))), cdf, 5e-15);
        near(fl(pdf(fx(z))), density, 5e-15);
    }
}

#[test]
fn phi_inv_undoes_phi() {
    for p in [0.0001, 0.003, 0.03, 0.3, 0.5, 0.77, 0.97, 0.9999] {
        near(fl(phi(phi_inv(fx(p)))), p, 1e-14);
    }
}

#[test]
fn logs_roots_and_exponentials() {
    for v in [1e-6, 0.3, 0.7, 1.0, 1.42, 2.0, 57.19, 45231.99] {
        near(fl(ln(fx(v))), v.ln(), 3e-9f64.min(1e-14 / v + 2e-14));
        near(fl(sqrt(fx(v))), v.sqrt(), 1e-13);
    }
    for v in [0.0, 0.1, 0.69, 1.0, 5.0, 17.4, 35.0] {
        near(fl(exp_neg(fx(v))), (-v).exp(), 3e-15);
    }
    assert_eq!(exp_neg(40 * ONE), 0);
}

#[test]
fn chance_matches_the_reference() {
    for &(price, level, sigma, secs, want) in CHANCES {
        // Oracle prices have 14 decimals.
        let e14 = |v: f64| (v * 1e14).round() as i128;
        near(fl(chance_above(e14(price), e14(level), fx(sigma), secs)), want, 1e-9);
    }
    assert_eq!(chance_above(101, 100, ONE / 2, 0), ONE);
    assert_eq!(chance_above(99, 100, ONE / 2, 0), 0);
}

#[test]
fn solve_g_undoes_g() {
    for u in [-4.0, -3.2, -1.0, -0.01, 0.0, 0.5, 1.7, 4.0, 7.9, 12.0] {
        near(fl(solve_g(g(fx(u)))), u, 1e-9);
    }
}

#[test]
fn swaps_match_the_reference_and_round_for_the_pool() {
    assert!(SWAPS.len() > 40);
    for &(chance, deposit, d, want_yes, want_no) in SWAPS {
        let (deposit, d) = (deposit.round() as i128, d.round() as i128);
        let pool = pool_at(chance, deposit);
        let slack = 20.0 + deposit as f64 * 1e-9;
        let yes = (d + yes_out(&pool, d).unwrap()) as f64;
        let no = (d + no_out(&pool, d).unwrap()) as f64;
        near(yes, want_yes, slack);
        near(no, want_no, slack);
        assert!(yes <= want_yes + 1.0 && no <= want_no + 1.0, "rounding must not favour the trader");
    }
}

/// Outputs of the reference pm-AMM SDK (@pm-amm/sdk 0.2.0, estimateSwapOutput). It uses a
/// 7-digit normal approximation, so we agree to about 6 significant figures.
#[test]
fn swaps_match_the_pm_amm_sdk() {
    let cases = [
        (100e6, 60e6, 80e6, 5e6, 92766716.24466772, 61064204.7869052),
        (40e6, 90e6, 50e6, 1e6, 40296811.19879658, 83481308.04658833),
        (10e6, 10e6, 25e6, 20e6, 28403589.897247292, 28403589.897247292),
        (500e6, 200e6, 300e6, 50e6, 506212165.9593226, 245925638.5525038),
    ];
    for (x, y, l, d, want_yes, want_no) in cases {
        let pool = Pool { x: x as i128, y: y as i128, l: l as i128 * LIQ_SCALE };
        let d = d as i128;
        if let Some(out) = yes_out(&pool, d) {
            near((d + out) as f64, want_yes, want_yes * 2e-6);
        }
        if let Some(out) = no_out(&pool, d) {
            near((d + out) as f64, want_no, want_no * 2e-6);
        }
    }
}

/// Buying and selling straight back never pays, for any price, size or pool.
#[test]
fn a_round_trip_never_makes_money() {
    let mut trades = 0;
    for deposit in [100_000_000i128, 6_000_000_000, 1_000_000_000_000, MAX_AMOUNT / 4] {
        for step in 1..20 {
            let pool = pool_at(step as f64 / 20.0, deposit);
            for share in [100_000, 1_000, 50, 4, 1] {
                let d = deposit / share;
                for yes_side in [true, false] {
                    let buy = if yes_side { yes_out(&pool, d) } else { no_out(&pool, d) };
                    let Some(out) = buy else { continue };
                    let after = if yes_side {
                        Pool { x: pool.x - out, y: pool.y + d, l: pool.l }
                    } else {
                        Pool { x: pool.x + d, y: pool.y - out, l: pool.l }
                    };
                    let tickets = d + out;
                    let sell =
                        if yes_side { cash_for_yes(&after, tickets) } else { cash_for_no(&after, tickets) };
                    assert!(sell.unwrap() <= d, "bought for {d}, sold back for {sell:?}");
                    trades += 1;
                }
            }
        }
    }
    assert!(trades > 500, "only {trades} round trips were possible");
}

#[test]
fn bigger_trades_get_worse_prices_and_move_the_pool() {
    for step in 1..10 {
        let pool = pool_at(step as f64 / 10.0, 10_000_000_000);
        let rates: Vec<f64> = [1_000_000i128, 100_000_000, 1_000_000_000]
            .iter()
            .map(|&d| (d + yes_out(&pool, d).unwrap()) as f64 / d as f64)
            .collect();
        assert!(rates[0] > rates[1] && rates[1] > rates[2], "{rates:?}");
        let d = 500_000_000;
        let out = yes_out(&pool, d).unwrap();
        let after = Pool { x: pool.x - out, y: pool.y + d, l: pool.l };
        assert!(price(&after) > price(&pool));
    }
}

#[test]
fn trades_past_the_price_limit_are_refused() {
    let pool = pool_at(0.9, 1_000_000_000);
    assert_eq!(yes_out(&pool, 100_000_000_000), None);
    assert_eq!(cash_for_no(&pool, 100_000_000_000), None);
}

#[test]
fn liquidity_decays_like_the_square_root_of_time_and_keeps_the_price() {
    let pool = pool_at(0.4, 10_000_000_000);
    near(decay(pool.l, 400, 100) as f64, pool.l as f64 / 2.0, 10.0);
    assert_eq!(decay(pool.l, 100, 100), pool.l);
    // Many small steps end up where one big step does.
    let mut l = pool.l;
    for t in (100..86_400u64).rev().step_by(60) {
        l = decay(l, t + 60, t);
    }
    let direct = decay(pool.l, 86_399 + 60, 119);
    near(l as f64 / direct as f64, 1.0, 1e-9);
}

#[test]
fn liquidity_for_uses_all_of_one_side_and_no_more_than_the_other() {
    for (chance, x, y) in
        [(0.3, 1_000_000_000, 400_000_000), (0.8, 50_000_000, 900_000_000), (0.5, 77, 1_000_000)]
    {
        let l = liquidity_for(fx(chance), x, y);
        let (rx, ry) = reserves(fx(chance), l);
        assert!(rx <= x && ry <= y);
        assert!(x - rx <= 1 || y - ry <= 1);
        if x > 1_000 {
            near(fl(price(&Pool { x: rx, y: ry, l })), chance, 1e-7);
        }
    }
}
