import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "./env.js";

mkdirSync(config.dataDir, { recursive: true });

/** Append-only JSONL ledger: every stage run, decision, model call and webhook.
 *  One line per event; nothing is ever rewritten (the finals' ledger/ requirement,
 *  grown from day one so figures follow from records). */
const LEDGER_PATH = resolve(config.dataDir, "ledger.jsonl");

export type LedgerEvent = {
  ts: string; // wall clock ISO
  kind: string;
  [k: string]: unknown;
};

export function ledger(event: Omit<LedgerEvent, "ts">): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...event });
  appendFileSync(LEDGER_PATH, line + "\n");
  if (event.kind === "error" || event.kind === "warn") {
    console.error(`[${event.kind}]`, line);
  } else {
    console.log(`[${event.kind}]`, line);
  }
}
