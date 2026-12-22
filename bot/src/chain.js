// Talking to the Closeline contract from Node.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Keypair, contract, rpc } from "@stellar/stellar-sdk";

const root = fileURLToPath(new URL("../../", import.meta.url));

export const deployment = JSON.parse(readFileSync(`${root}deployments/testnet.json`, "utf8"));
export const DOLLAR = 10_000_000n;
export const Side = { Yes: 0, No: 1 };
export const OUTCOME = ["open", "YES", "NO", "VOID"];

/**
 * Simulation reports the exact instructions a call used, but the pricing maths takes slightly
 * different steps as the clock and the oracle move, so by the time the transaction runs it can need
 * a few more and fail. This asks for a little headroom. Unused instructions cost almost nothing.
 */
class RoomyServer extends rpc.Server {
  simulateTransaction(tx, room, ...rest) {
    return super.simulateTransaction(tx, room ?? { cpuInstructions: 2_000_000 }, ...rest);
  }
}
export const server = new RoomyServer(deployment.rpcUrl);

/** The house wallet opens markets and settles. The poster wallet can only post stock prices. */
export const houseKeypair = () => keypair("house", process.env.HOUSE_SECRET);
export const posterKeypair = () => keypair("poster", process.env.POSTER_SECRET);

/** A secret key from the environment on a server, or the one the deploy scripts made in keys/. */
function keypair(name, secret) {
  secret ||= execFileSync("stellar", ["keys", "secret", name, "--config-dir", `${root}keys/stellar`], { encoding: "utf8" });
  return Keypair.fromSecret(secret.trim());
}

/** A client for a contract, with its methods read from the contract's own on-chain spec. */
export async function connect(contractId, keypair) {
  const signer = contract.basicNodeSigner(keypair, deployment.networkPassphrase);
  return contract.Client.from({
    contractId,
    server,
    rpcUrl: deployment.rpcUrl,
    networkPassphrase: deployment.networkPassphrase,
    publicKey: keypair.publicKey(),
    ...signer,
  });
}

/** The value of a read-only call. Contract methods that can fail return a Result. */
export async function read(pending) {
  const { result } = await pending;
  return unwrap(result);
}

/** Sign and send a transaction. Returns its value, its hash and the fee paid in XLM. */
export async function send(pending) {
  const tx = await pending;
  unwrap(tx.result); // a failed simulation should stop here, with the contract's reason
  const sent = await tx.signAndSend();
  const done = sent.getTransactionResponse;
  if (done?.status === "FAILED") throw new Error(`the transaction failed on chain: ${sent.sendTransactionResponse.hash}`);
  return {
    value: unwrap(sent.result),
    hash: sent.sendTransactionResponse.hash,
    feeXlm: done?.resultXdr ? Number(done.resultXdr.feeCharged ?? 0n) / 1e7 : null,
  };
}

function unwrap(result) {
  if (result && typeof result.isErr === "function") {
    if (result.isErr()) throw new Error(result.unwrapErr().message);
    return result.unwrap();
  }
  return result;
}
