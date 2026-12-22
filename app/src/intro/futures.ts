// The threads on the opening screen: ways a price could go over the next day. They're simulated,
// but their ends are spread so that the share above any line matches the contract's own chance.
import { normal } from "../lib/model.ts";

export const THREADS = 84;
export const POINTS = 48;

export interface Thread {
  /** Distance from today's price at each step, in typical one-day moves. */
  path: Float32Array;
  end: number;
  /** 0 to 1, different for each thread, so they don't move in step. */
  phase: number;
}

/** The distance that a normal variable stays below with chance `p`. */
function quantile(p: number) {
  let [low, high] = [-5, 5];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (normal(middle) < p) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/** Seeded, so every visit draws the same threads. */
export function makeThreads(): Thread[] {
  let state = 20261222;
  const random = () => (state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const step = () => (random() + random() + random() + random() - 2) * Math.sqrt(3 / POINTS);
  return Array.from({ length: THREADS }, (_, i) => {
    const end = quantile((i + 0.5) / THREADS);
    const walk = new Float32Array(POINTS + 1);
    for (let k = 1; k <= POINTS; k++) walk[k] = walk[k - 1] + step();
    const drift = end - walk[POINTS];
    return { path: walk.map((w, k) => w + (drift * k) / POINTS), end, phase: random() };
  });
}
