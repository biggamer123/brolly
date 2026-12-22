//! exp, ln, square root and the normal distribution, in fixed point.

use crate::{div, mul, ONE};

/// ln 2.
const LN_2: i128 = 693_147_180_559_945;
/// sqrt(2*pi).
const SQRT_2PI: i128 = 2_506_628_274_631_000;
/// Beyond this the normal tail is below 1e-15, the smallest number we can hold.
const TAIL: i128 = 8 * ONE;

/// 365.25 days.
pub const SECS_PER_YEAR: i128 = 31_557_600;

/// `e^-v` for `v >= 0`.
pub fn exp_neg(v: i128) -> i128 {
    if v <= 0 {
        return ONE;
    }
    if v > 36 * ONE {
        return 0; // e^-36 < 1e-15
    }
    // e^-v = 2^-k * e^-r with 0 <= r < ln 2, and a Taylor series for e^-r.
    let k = v / LN_2;
    let r = v - k * LN_2;
    let mut sum = ONE;
    let mut n = 17;
    while n > 0 {
        sum = ONE - mul(r, sum) / n;
        n -= 1;
    }
    sum >> (k as u32)
}

/// Natural logarithm of `x > 0`.
pub fn ln(x: i128) -> i128 {
    assert!(x > 0, "ln needs x > 0");
    // x = 2^k * m with m in [0.7, 1.42), then ln m = 2*atanh((m-1)/(m+1)).
    let mut m = x;
    let mut k: i128 = 0;
    while m >= 1_420_000_000_000_000 {
        m /= 2;
        k += 1;
    }
    while m < 700_000_000_000_000 {
        m *= 2;
        k -= 1;
    }
    let z = div(m - ONE, m + ONE);
    let z2 = mul(z, z);
    let mut sum = 0;
    let mut n = 21;
    while n > 0 {
        sum = ONE / n + mul(z2, sum);
        n -= 2;
    }
    2 * mul(z, sum) + k * LN_2
}

/// Square root of a plain integer, rounded down.
pub fn isqrt(n: i128) -> i128 {
    assert!(n >= 0, "isqrt needs n >= 0");
    if n < 2 {
        return n;
    }
    // Newton's method from a power of two that is at least the root, so it only decreases.
    let bits = 128 - n.leading_zeros();
    let mut a = 1i128 << bits.div_ceil(2);
    loop {
        let b = (a + n / a) / 2;
        if b >= a {
            return a;
        }
        a = b;
    }
}

/// Square root of a fixed-point number (up to about 1e8).
pub fn sqrt(x: i128) -> i128 {
    isqrt(x * ONE)
}

/// Standard normal density.
pub fn pdf(z: i128) -> i128 {
    if z.abs() > TAIL {
        return 0;
    }
    div(exp_neg(mul(z, z) / 2), SQRT_2PI)
}

/// Standard normal distribution, by Hart's rational approximation as given in G. West,
/// "Better approximations to cumulative normal functions" (2005).
pub fn phi(z: i128) -> i128 {
    let a = z.abs();
    if a > TAIL {
        return if z > 0 { ONE } else { 0 };
    }
    let e = exp_neg(mul(a, a) / 2);
    let tail = if a < 7_071_067_811_865_470 {
        const N: [i128; 7] = [
            35_262_496_599_891,
            700_383_064_443_688,
            6_373_962_203_531_650,
            33_912_866_078_383_000,
            112_079_291_497_871_000,
            221_213_596_169_931_000,
            220_206_867_912_376_000,
        ];
        const D: [i128; 8] = [
            88_388_347_648_318,
            1_755_667_163_182_640,
            16_064_177_579_207_000,
            86_780_732_202_946_100,
            296_564_248_779_674_000,
            637_333_633_378_831_000,
            793_826_512_519_948_000,
            440_413_735_824_752_000,
        ];
        div(mul(e, horner(&N, a)), horner(&D, a))
    } else {
        // A continued fraction for the far tail.
        let mut b = a + 650_000_000_000_000;
        let mut n = 4;
        while n > 0 {
            b = a + div(n * ONE, b);
            n -= 1;
        }
        div(div(e, b), SQRT_2PI)
    };
    if z > 0 {
        ONE - tail
    } else {
        tail
    }
}

fn horner(coefficients: &[i128], x: i128) -> i128 {
    let mut sum = 0;
    for c in coefficients {
        sum = mul(sum, x) + c;
    }
    sum
}

/// Inverse of [`phi`], for `0.0001 <= p <= 0.9999`.
pub fn phi_inv(p: i128) -> i128 {
    assert!(
        (ONE / 10_000..=ONE - ONE / 10_000).contains(&p),
        "phi_inv needs a chance between 0.01% and 99.99%"
    );
    let (mut lo, mut hi) = (-4 * ONE, 4 * ONE);
    let mut u = 0;
    for _ in 0..80 {
        let f = phi(u) - p;
        if f == 0 {
            return u;
        }
        if f > 0 {
            hi = u;
        } else {
            lo = u;
        }
        // Newton's step, or a bisection step when Newton would leave the bracket.
        let slope = pdf(u);
        let mut next = u - div(f, slope);
        if next <= lo || next >= hi {
            next = (lo + hi) / 2;
        }
        if (next - u).abs() <= 1 {
            return next;
        }
        u = next;
    }
    u
}

/// The lognormal chance that a price now at `price` ends at or above `level` after `secs`
/// seconds, with yearly volatility `sigma` (fixed point): `N(d2)` with no interest rate.
/// `price` and `level` only need to share a scale.
pub fn chance_above(price: i128, level: i128, sigma: i128, secs: u64) -> i128 {
    assert!(price > 0 && level > 0, "prices must be positive");
    if secs == 0 || sigma <= 0 {
        return if price >= level { ONE } else { 0 };
    }
    let years = secs as i128 * ONE / SECS_PER_YEAR;
    let v = mul(sigma, sqrt(years));
    if v == 0 {
        return if price >= level { ONE } else { 0 };
    }
    // Clamp far-out ratios: past 1e6 either way the answer is 0 or 1 at any sane volatility.
    if price / level > 1_000_000 {
        return ONE;
    }
    if level / price > 1_000_000 {
        return 0;
    }
    let ratio = ratio(price, level);
    phi(div(ln(ratio) - mul(v, v) / 2, v))
}

/// `price / level` in fixed point without overflowing for 14-decimal oracle prices.
fn ratio(mut price: i128, mut level: i128) -> i128 {
    const LIMIT: i128 = i128::MAX / ONE;
    while price >= LIMIT {
        price /= 10;
        level /= 10;
    }
    price * ONE / level.max(1)
}
