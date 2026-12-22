import assert from "node:assert/strict";
import { test } from "node:test";
import { cents, countdown, parsePrice, parseUnits, priceText } from "../src/lib/format.ts";
import { average, completeWindow, fairChance, normal } from "../src/lib/model.ts";

test("typed amounts become exact token units", () => {
  assert.equal(parseUnits("5"), 50_000_000n);
  assert.equal(parseUnits("0.1"), 1_000_000n);
  assert.equal(parseUnits(".5"), 5_000_000n);
  for (const bad of ["", ".", "0", "1.2.3", "abc", "-5", "0.00000001"]) assert.equal(parseUnits(bad), null, bad);
  assert.equal(parsePrice("45,200", 14), 4_520_000_000_000_000_000n);
  assert.equal(parsePrice("0.1106", 14), 11_060_000_000_000n);
  assert.equal(parsePrice("0", 14), null);
});

test("prices and times read well", () => {
  assert.equal(priceText(45_200), "45,200");
  assert.equal(priceText(0.1106), "0.1106");
  assert.equal(priceText(57.2), "57.2");
  assert.deepEqual([cents(0.583), cents(0.001), cents(0.999), cents(1)], ["58¢", "<1¢", ">99¢", "100¢"]);
  assert.deepEqual([countdown(90_000), countdown(3_700), countdown(65), countdown(-5)], ["1d 1h", "1h 1m", "1:05", "0:00"]);
});

test("the fair chance agrees with what the contract opened at", () => {
  assert.ok(Math.abs(normal(1) - 0.8413447) < 1e-6);
  // Market #1 on testnet: BTC at 45,182.018 against 45,200 opened with about 42% shown by the contract.
  const at = 1_797_945_900;
  const chance = fairChance(45_182.018, 45_200, 0.45, at, at + 1_800, 900);
  assert.ok(chance > 0.38 && chance < 0.46, String(chance));
  assert.ok(fairChance(100, 90, 0.5, 0, 86_400, 3_600) > 0.95);
});

test("the settlement rule matches the contract's", () => {
  const step = 300;
  const window = (skip: number[], odd: Record<number, bigint> = {}) => {
    const prices = new Map<number, bigint>();
    for (let i = 1; i <= 12; i++) if (!skip.includes(i)) prices.set(i * step, odd[i] ?? 1_000n);
    return completeWindow(prices, 0, 12 * step, step);
  };
  assert.equal(window([])?.length, 12);
  assert.equal(window([1, 5, 12])?.length, 9);
  assert.equal(window([6, 7]), null, "two in a row");
  assert.equal(window([2, 4, 6, 8]), null, "under three quarters");
  assert.equal(window([], { 4: 1n })?.length, 11, "a wild price doesn't count");
  assert.equal(completeWindow(new Map(), 0, 3_600, step), null);
  assert.equal(average([{ price: 10n, timestamp: 1 }, { price: 13n, timestamp: 2 }]), 11n);
});
