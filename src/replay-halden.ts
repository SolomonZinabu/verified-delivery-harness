import { readFileSync } from "node:fs";
import { buildProduct, buildChange } from "./stage.js";

/** Replay: the harness builds the Halden Trail product from the discovery it
 *  actually recorded (conversations/halden-order-1.md, exported from the
 *  ledger) plus the client section of the brief. Produces products/halden-trail
 *  — a repo whose commits are the harness's own identity. */

const brief = readFileSync("docs/brief.txt", "utf8");
const start = brief.indexOf("The worked example: Halden Trail");
const end = brief.indexOf("Friday's scenario");
const clientSection = brief.slice(start, end > start ? end : start + 12000);

const conversation = readFileSync("conversations/halden-order-1.md", "utf8");

const release = await buildProduct({
  productId: "halden-trail",
  client: "Halden Trail",
  domain: "outdoor gear returns and refunds desk",
  brief: clientSection,
  conversation,
  runId: "01a27c02-b29e-70ea-ba61-8a5d31ac4457",
  scenarioTag: "halden-trail",
});
console.log("RELEASE v1.0.0:", JSON.stringify(release, null, 1));

// The holiday change order (mid-shift in the shift run; replayed here from the brief):
const changeText = `Our holiday returns policy starts now. Orders delivered from November 15 to December 31 get 45 days for a full refund; other orders keep 30. Store credit for late returns gets a 10% bonus on the credit amount, after the label fee. And finance wants to see more of the refunds: the approval limit drops to $150. Everything else stays the same.`;
const change = await buildChange({
  productId: "halden-trail",
  changeText,
  deltas: { holiday_window_days: 45, holiday_delivery_from: "11-15", holiday_delivery_to: "12-31", approval_limit_usd: 150, late_credit_bonus: 0.1 },
  postChangeExamples: [
    { id: "E1-after", description: "E1's rain jacket opened after the change: $172 refund now needs approval (limit $150)", given: { delivery_date: "2026-12-01", days_since_delivery: 13, price_paid_usd: 180, condition: "tags on", intent: "money back" }, expected: { kind: "refund", amount_usd: 172, needs_approval: true }, source: "the change order: 'a ticket like E1 opened after the change needs approval for its $172 refund'" },
    { id: "E3-after", description: "E3's hiking boots opened after the change: store credit $152 + 10% after label fee = $167.20", given: { delivery_date: "2026-10-20", days_since_delivery: 55, price_paid_usd: 160, condition: "unworn", intent: "refund" }, expected: { kind: "offer_credit_or_exchange", amount_usd: 167.2 }, source: "the change order: 'one like E3 earns an offer of $167.20 in store credit ($152 plus 10%)'" },
  ],
  runId: "01a27c02-b29e-70ea-ba61-8a5d31ac4457",
});
console.log("CHANGE v1.1.0:", JSON.stringify(change, null, 1));
// exit after gate below

import { runGate } from "./examiner.js";
import { readFileSync as rf } from "node:fs";
const mold = JSON.parse(rf("products/halden-trail/mold.json", "utf8"));
const gate = await runGate({ productId: "halden-trail", mold, runId: "01a27c02-b29e-70ea-ba61-8a5d31ac4457" });
console.log("GATE:", JSON.stringify(gate, null, 1));
