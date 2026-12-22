//! Fixed-point maths for the pm-AMM, the market maker for YES/NO outcome tickets
//! described by Moallemi and Robinson (Paradigm, 2024).
//!
//! A pool holds `x` YES tickets and `y` NO tickets. With `u = (y - x) / L` it sits on
//!
//! ```text
//! x = L*H(u),  y = L*G(u),  G(u) = u*Phi(u) + phi(u),  H(u) = G(u) - u = G(-u)
//! ```
//!
//! and the price of a YES ticket is `Phi(u)`, the standard normal distribution. So the
//! curve prices tickets the way "ends above the level" is priced. `L` is the liquidity.
//! In the dynamic pm-AMM it shrinks like the square root of the time left, which spreads
//! the pool's expected loss to traders evenly over the market's life.
//!
//! Soroban contracts have no floating point, so every number here is an `i128` scaled by
//! [`ONE`] (1e15). Nothing in this crate touches the ledger: it is pure arithmetic, and
//! its tests run without the Soroban SDK.
#![no_std]

mod curve;
mod normal;

pub use curve::{
    cash_for_no, cash_for_yes, decay, g, h, liquidity_for, no_out, price, reserves, solve_g, yes_out, Pool,
    LIQ_SCALE, MAX_AMOUNT, MAX_U,
};
pub use normal::{chance_above, exp_neg, ln, pdf, phi, phi_inv, sqrt, SECS_PER_YEAR};

/// 1.0 in fixed point.
pub const ONE: i128 = 1_000_000_000_000_000;

/// `a * b` in fixed point, rounded towards zero.
#[inline(never)] // keeps the contract small
pub fn mul(a: i128, b: i128) -> i128 {
    a * b / ONE
}

/// `a / b` in fixed point, rounded towards zero.
#[inline(never)] // keeps the contract small
pub fn div(a: i128, b: i128) -> i128 {
    a * ONE / b
}

#[cfg(test)]
extern crate std;
#[cfg(test)]
mod reference;
#[cfg(test)]
mod test;
