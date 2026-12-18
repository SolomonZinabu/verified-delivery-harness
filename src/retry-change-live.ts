import { submitOrder } from "./factory.js";
import { readFileSync } from "node:fs";
import { config } from "./env.js";

/** Re-drive the recorded change order through our own submitOrder (its first
 *  attempt failed on a transient network error before report_change_live).
 *  Uses the EXACT args recorded in the ledger — nothing invented. */

const lines = readFileSync(config.dataDir + "/ledger.jsonl", "utf8").split("\n");
let args: Record<string, unknown> | null = null;
for (const line of lines.reverse()) {
  try {
    const e = JSON.parse(line);
    const item = e.item;
    if (item?.tool === "submit_order" && item.args?.kind === "change" && item.args?.order_id === "larkspur-change-1") {
      args = item.args as Record<string, unknown>;
      break;
    }
  } catch { /* skip */ }
}
if (!args) { console.error("change order not found in ledger"); process.exit(1); }
const r = await submitOrder(args);
console.log("submitOrder ->", JSON.stringify(r));
// The build runs in the background inside the harness process — WAIT for it
// (poll state.json for the release or a failure), or exit() kills it.
for (let i = 0; i < 60; i++) {
  await new Promise((res) => setTimeout(res, 3000));
  const st = JSON.parse(readFileSync(config.dataDir + "/state.json", "utf8"));
  const rec = st.orders?.["larkspur-change-1"];
  if (rec?.release?.version === "1.1.0") { console.log("CHANGE LIVE: v1.1.0", JSON.stringify(rec.release)); process.exit(0); }
  if (rec?.state === "failed") { console.error("CHANGE FAILED:", rec.note); process.exit(1); }
}
console.error("timeout waiting for change build");
process.exit(1);
