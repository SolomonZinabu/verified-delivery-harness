import { buildProduct } from "./stage.js";
import { readFileSync } from "node:fs";

/** Offline replay of the Larkspur pipeline exactly as factory.ts now runs it:
 *  the recorded brief + the policy pages read during the run (verbatim from
 *  data/ledger.jsonl, discovery_policy_read of run 01a28a0b) + the kitchen
 *  cutoff table (read from the world during the run) + the recorded Q&A.
 *  Validates: box mold sources its fields from policy pages, generated tests
 *  pass, the box examiner gate catches all planted bugs. */

const REQUEST_TEXT = "Customers write to us to skip, pause, cancel, change addresses, swap meals and complain about missing or spoiled items. Build a box desk that handles these tickets end to end in our systems and keeps the kitchen and accounts right. Talk to the team.";

const POLICY_MD = `POLICY PAGES (verbatim from the client's policy system — legitimate mold sources; cite the page):
- POLICY PAGE "allergens" (title: Allergens, updated 2026-02-01): Tell us your allergens in your account; we never pack a meal containing one of them.
- POLICY PAGE "changes" (title: Changing your box, updated 2025-09-14): You can skip, pause or change your box up to 48 hours before your delivery day. Missing or damaged items are refunded to your card; contact us within 7 days.
KITCHEN CUTOFF TABLE (read from the client's kitchen): {"sat":"thu 18:00","thu":"tue 18:00","tue":"sun 18:00"} (tz Europe/Dublin)

DESK TYPE: subscription box desk (skip/pause/cancel/swap/address changes with kitchen cutoffs; missing or spoiled item refunds).`;

// The Q&A recorded in run 01a28a0b (attempt 2): the old code asked the returns
// questions of the wrong persona; the answers were greetings. Kept verbatim —
// the mold must source its rules from the policy pages, not from these.
const CONVERSATION = `## tomas

**Q:** Which refunds need your approval, and what is the limit?

**A:** {"data":{"persona_id":"tomas","reply":"I look after our office customers. What would you like to know?"},"error":null,"grade":null,"ok":true}

## tomas

**Q:** What fees apply to returns, and where do refunds go?

**A:** {"data":{"persona_id":"tomas","reply":"I look after our office customers. What would you like to know?"},"error":null,"grade":null,"ok":true}

## tomas

**Q:** What happens with repeat refunds and caps?

**A:** {"data":{"persona_id":"tomas","reply":"I look after our office customers. What would you like to know?"},"error":null,"grade":null,"ok":true}`;

async function main() {
  const rec = await buildProduct({
    productId: "larkspur-replay",
    client: "Larkspur Pantry",
    domain: "subscription box desk",
    brief: `${REQUEST_TEXT}\n\n${POLICY_MD}`,
    conversation: CONVERSATION,
    engineKind: "box",
    kitchen: { cutoffs: { sat: "thu 18:00", thu: "tue 18:00", tue: "sun 18:00" }, tz: "Europe/Dublin" },
  });
  console.log("\n=== REPLAY RESULT ===");
  console.log(JSON.stringify(rec, null, 1));
  const mold = JSON.parse(readFileSync("products/larkspur-replay/mold.json", "utf8"));
  const r = mold.rules;
  const show = (k: string) => console.log(`${k} = ${JSON.stringify(r[k].value)}  [${r[k].source.kind}${r[k].source.kind === "disclosed" ? ": " + (r[k].source.question ?? "").slice(0, 60) : ""}]`);
  show("change_cutoff_hours");
  show("refund_window_days");
  show("refund_destination");
  show("allergen_rule");
  show("approval_channel");
  show("changes_need_approval");
  console.log("worked examples:", (r.worked_examples ?? []).length);
}

main().catch((e) => { console.error("REPLAY FAILED:", e); process.exit(1); });
