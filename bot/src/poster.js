// Copies tokenized stock prices from Kraken to the price log contract, every 5 minutes.
//
//   node bot/src/poster.js   post whatever is missing now, once
//
// It runs beside the rest of the bot with its own wallet, so a slow pass there can't hold up a price.
import { fileURLToPath } from "node:url";
import { connect, deployment, posterKeypair, read, send } from "./chain.js";
import { STEP, fetchCloses, missingMarks, pricesAt } from "./stocks.js";

const CHECK_MS = 15_000;

/** Posts what's missing. Then, unless `once`, keeps checking in the background. */
export async function startPosting(log, once = false) {
  const priceLog = await connect(deployment.priceLog, posterKeypair());
  let newest = Number(await read(priceLog.last_timestamp()));

  const check = async () => {
    const now = Date.now() / 1000;
    const marks = missingMarks(now, newest);
    if (!marks.length) return;
    const closes = await fetchCloses(marks[0] - 2 * STEP, log);
    for (const mark of marks) {
      const prices = pricesAt(mark, closes);
      if (!prices.length) continue; // Kraken hasn't closed that candle yet. The next check tries again.
      const { feeXlm } = await send(priceLog.post({ timestamp: BigInt(mark), prices: new Map(prices) }));
      newest = mark;
      log(`posted ${new Date(mark * 1000).toISOString().slice(11, 16)}: ${prices.map(([s, p]) => `${s} ${Number(p) / 1e14}`).join(", ")} (${feeXlm?.toFixed(3)} XLM)`);
    }
  };
  const safely = async () => {
    try {
      await check();
    } catch (error) {
      log(`posting failed: ${String(error?.message ?? error).split("\n")[0].slice(0, 200)}`);
      // Someone else may have posted it, such as this bot before a restart.
      newest = Number(await read(priceLog.last_timestamp()).catch(() => newest));
    }
    if (!once) setTimeout(safely, CHECK_MS);
  };
  log(`price log ${deployment.priceLog}, newest ${new Date(newest * 1000).toISOString().slice(0, 16)}`);
  await safely();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await startPosting((...words) => console.log(new Date().toISOString().slice(0, 19), ...words), true);
}
