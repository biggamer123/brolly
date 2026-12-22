import assert from "node:assert/strict";
import { test } from "node:test";
import { closesByMark, missingMarks, pricesAt, toLogUnits } from "../src/stocks.js";

const T = 1_798_000_200;

test("posts each 5-minute mark once, and gives up on ones the contract would refuse", () => {
  assert.deepEqual(missingMarks(T + 20, T - 300), [T]);
  assert.deepEqual(missingMarks(T + 20, T), []);
  assert.deepEqual(missingMarks(T + 20, 0), [T - 300, T]);
  // Nine minutes after T, there isn't time to post it.
  assert.deepEqual(missingMarks(T + 540, 0), [T + 300]);
});

test("a price belongs to the moment its candle ends", () => {
  const closes = closesByMark({ error: [], result: { NVDAxUSD: [[T - 300, "1", "1", "1", "135.35", "1", "2", 9]], last: T } });
  assert.deepEqual([...closes], [[T, "135.35"]]);
  assert.throws(() => closesByMark({ error: ["EQuery:Unknown asset pair"] }), /Unknown asset pair/);
});

test("prices keep every digit", () => {
  assert.equal(toLogUnits("135.35"), 13_535_000_000_000_000n);
  assert.equal(toLogUnits("727"), 72_700_000_000_000_000n);
  assert.throws(() => toLogUnits("1e3"));
  assert.throws(() => toLogUnits("-5"));
});

test("a stock with no price at a mark is left out", () => {
  const closes = new Map([["TSLAx", new Map([[T, "391.84"]])], ["NVDAx", new Map([[T, "135.35"], [T + 300, "135.4"]])]]);
  assert.deepEqual(pricesAt(T, closes).map(([s]) => s), ["NVDAx", "TSLAx"]);
  assert.deepEqual(pricesAt(T + 300, closes), [["NVDAx", 13_540_000_000_000_000n]]);
  assert.deepEqual(pricesAt(T + 600, closes), []);
});
