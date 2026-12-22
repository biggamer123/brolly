import assert from "node:assert/strict";
import { test } from "node:test";
import { effectiveSecs, isAligned, levelFor, roundsAt, toUnits } from "../src/plan.js";

const at = (iso) => Date.parse(iso) / 1000;

test("every round fits the contract's schedule rules, at any time of day", () => {
  for (let t = at("2026-12-22T00:00:00Z"); t < at("2027-01-06T00:00:00Z"); t += 1_777) {
    const rounds = roundsAt(t);
    assert.ok(rounds.length >= 4);
    for (const { deadline, window } of rounds) {
      assert.ok(isAligned(deadline) && isAligned(window), "on the oracle's 5-minute grid");
      assert.ok(window >= 900 && window <= 3600);
      assert.ok(deadline - window - t >= 300, "at least 5 minutes of trading");
      assert.ok(deadline - t <= 8 * 86_400);
    }
    const keys = rounds.map((r) => `${r.asset}|${r.deadline}`);
    assert.equal(new Set(keys).size, keys.length, "one round per asset and deadline");
  }
});

test("currencies and gold are left out when their markets are shut", () => {
  const assets = (iso) => roundsAt(at(iso)).map((r) => r.asset);
  assert.ok(assets("2026-12-22T10:00:00Z").includes("EUR"));
  assert.ok(!assets("2026-12-26T10:00:00Z").includes("EUR"), "Saturday");
  assert.ok(!assets("2026-12-25T10:00:00Z").includes("GOLD"), "Christmas");
  assert.ok(!assets("2026-12-24T19:00:00Z").includes("GOLD"), "settles on Christmas");
  assert.ok(assets("2026-12-26T10:00:00Z").includes("BTC"));
});

test("cover for the coming Friday is always on offer", () => {
  const cover = roundsAt(at("2026-12-22T13:30:00Z")).filter((r) => r.deadline === at("2026-12-25T18:00:00Z"));
  assert.deepEqual(cover.map((r) => r.asset), ["BTC", "ETH", "XLM"]);
  assert.ok(roundsAt(at("2026-12-25T12:00:00Z")).some((r) => r.deadline === at("2027-01-01T18:00:00Z")), "a day ahead, move to the next");
});

test("levels sit near the chance asked for and are round numbers", () => {
  const day = 86_400;
  const mid = levelFor(45_182, 0.5, 0.45, day);
  assert.ok(Math.abs(mid / 45_182 - 1) < 0.005);
  assert.equal(mid % 50, 0);
  const [likely, unlikely] = [levelFor(45_182, 0.7, 0.45, day), levelFor(45_182, 0.3, 0.45, day)];
  assert.ok(likely < mid && mid < unlikely);
  const xlm = levelFor(0.11069, 0.5, 0.8, day);
  assert.ok(String(xlm).length <= 7, `${xlm} is short enough to read`);
});

test("prices become integers without floating-point dust", () => {
  assert.equal(toUnits(45_200, 14), 4_520_000_000_000_000_000n);
  assert.equal(toUnits(0.1106, 14), 11_060_000_000_000n);
  assert.equal(toUnits(1.083, 14), 108_300_000_000_000n);
});

test("an average over a window counts a third of the window", () => {
  assert.equal(effectiveSecs(0, 7_200, 3_600), 3_600 + 1_200);
  assert.equal(effectiveSecs(7_000, 7_200, 3_600), 1_200);
});
