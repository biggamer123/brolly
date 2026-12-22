//! The pm-AMM curve: reserves, prices and swaps.
//!
//! Ticket and dollar amounts are plain integers in token units. Liquidity is held in token
//! units times [`LIQ_SCALE`], so that decaying it many times loses nothing that matters.
//! Every amount the pool pays out is rounded down, and then shaved by [`margin`], so rounding
//! always favours the pool.

use crate::{
    normal::{isqrt, pdf, phi, phi_inv},
    ONE,
};

/// Liquidity carries six more digits than token amounts.
pub const LIQ_SCALE: i128 = 1_000_000;

/// The largest amount the maths accepts: $1,000,000 at 7 decimals. Keeps products in `i128`.
pub const MAX_AMOUNT: i128 = 10_000_000_000_000;

/// Trades may not push a pool past `u = +-4` (a price of about 0.003% or 99.997%). Further out
/// the curve is so flat that rounding would start to matter.
pub const MAX_U: i128 = 4 * ONE;

/// A pool: `x` YES tickets, `y` NO tickets, and liquidity `l` (token units * [`LIQ_SCALE`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pool {
    pub x: i128,
    pub y: i128,
    pub l: i128,
}

/// `y / L` on the curve: `u*Phi(u) + phi(u)`. Increasing and convex, with `G' = Phi`.
pub fn g(u: i128) -> i128 {
    // Past 8 the normal tail is zero at our precision, so G(u) = max(u, 0).
    if u.abs() > 8 * ONE {
        return u.max(0);
    }
    (u * phi(u) / ONE + pdf(u)).max(0)
}

/// `x / L` on the curve: `G(u) - u`, which equals `G(-u)`.
pub fn h(u: i128) -> i128 {
    g(-u)
}

/// `amount / l` as a fixed-point number.
fn per_l(amount: i128, l: i128) -> i128 {
    amount * LIQ_SCALE * ONE / l
}

/// `l * f` in token units, rounded down.
fn times_l(l: i128, f: i128) -> i128 {
    l * f / LIQ_SCALE / ONE
}

/// What we shave off every payout: more than the maths can be wrong by for `|u| <= 4`.
fn margin(l: i128) -> i128 {
    l / LIQ_SCALE / 10_000_000_000 + 2
}

/// The price of a YES ticket, 0 to [`ONE`].
pub fn price(p: &Pool) -> i128 {
    if p.l <= 0 {
        return ONE / 2;
    }
    phi(per_l(p.y - p.x, p.l))
}

/// The most liquidity that `x` YES and `y` NO tickets can back at a YES price.
pub fn liquidity_for(price: i128, x: i128, y: i128) -> i128 {
    let u = phi_inv(price);
    let from_x = x * LIQ_SCALE * ONE / h(u);
    let from_y = y * LIQ_SCALE * ONE / g(u);
    from_x.min(from_y)
}

/// The tickets a pool holds at a YES price with liquidity `l`.
pub fn reserves(price: i128, l: i128) -> (i128, i128) {
    let u = phi_inv(price);
    (times_l(l, h(u)), times_l(l, g(u)))
}

/// `l` after its remaining time falls from `before` to `after` seconds: it shrinks like the
/// square root of the time left.
pub fn decay(l: i128, before: u64, after: u64) -> i128 {
    if after >= before {
        return l;
    }
    let after = after.max(1) as i128;
    let ratio = isqrt(after * ONE * ONE / before as i128);
    l * ratio / ONE
}

/// The `u` with `G(u) = t`, for `t > 0`. Newton's method inside a shrinking bracket, so it
/// always converges.
pub fn solve_g(t: i128) -> i128 {
    assert!(t > 0, "solve_g needs t > 0");
    if t > 8 * ONE {
        return t;
    }
    // max(u, 0) <= G(u) <= max(u, 0) + phi(0), and phi(0) < 0.4.
    let mut hi = t;
    let mut lo = if t > 2 * ONE / 5 { t - 2 * ONE / 5 } else { -8 * ONE };
    let mut u = if t > 2 * ONE / 5 { t - ONE / 5 } else { 0.min(hi - ONE / 5) };
    for _ in 0..70 {
        let slope = phi(u);
        let f = u * slope / ONE + pdf(u) - t;
        if f == 0 {
            return u;
        }
        if f > 0 {
            hi = u;
        } else {
            lo = u;
        }
        let mut next = if slope > 0 { u - f * ONE / slope } else { lo };
        if next <= lo || next >= hi {
            next = (lo + hi) / 2;
        }
        if (next - u).abs() <= 2 {
            return next;
        }
        u = next;
    }
    u
}

/// How many YES tickets leave the pool when `dy` NO tickets go in, or `None` if that would
/// push the price past the limit. Buying YES with `d` dollars mints `d` YES and `d` NO: the
/// NO go into the pool, and the buyer gets `d + yes_out(d)` YES.
pub fn yes_out(p: &Pool, dy: i128) -> Option<i128> {
    let u = solve_g(per_l(p.y + dy, p.l));
    if u > MAX_U {
        return None;
    }
    Some((p.x - times_l(p.l, h(u)) - margin(p.l)).clamp(0, p.x))
}

/// How many NO tickets leave the pool when `dx` YES tickets go in.
pub fn no_out(p: &Pool, dx: i128) -> Option<i128> {
    yes_out(&mirror(p), dx)
}

/// How many dollars selling `a` YES tickets returns, before fees. The pool takes the tickets,
/// hands back `c` NO, and `c` YES and `c` NO are burned for `c` dollars.
pub fn cash_for_yes(p: &Pool, a: i128) -> Option<i128> {
    let u = per_l(p.y - p.x - a, p.l);
    if u < -MAX_U {
        return None;
    }
    Some((p.y - times_l(p.l, g(u)) - margin(p.l)).clamp(0, p.y.min(a)))
}

/// How many dollars selling `a` NO tickets returns, before fees.
pub fn cash_for_no(p: &Pool, a: i128) -> Option<i128> {
    cash_for_yes(&mirror(p), a)
}

/// YES and NO swapped. The curve is symmetric, so each NO trade is a YES trade in the mirror.
fn mirror(p: &Pool) -> Pool {
    Pool { x: p.y, y: p.x, l: p.l }
}
