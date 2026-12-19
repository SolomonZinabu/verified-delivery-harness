import { chat } from "./model.js";
import { ledger } from "./ledger.js";
import type { MoldField, WorkedExample } from "./mold.js";

/** The BOX mold: a subscription box desk (skip/pause/cancel/swap/address +
 *  missing/spoiled item refunds + kitchen cutoffs). Parallel to the returns
 *  mold in mold.ts — same provenance discipline: every field carries the
 *  question/policy page that disclosed it, or is marked DEFAULT.
 *
 *  Sources that count as disclosed here: discovery Q&A AND the client's
 *  policy pages and kitchen cutoff table (fed into the brief verbatim). */

export interface BoxMold {
  product_id: string;
  client: string;
  domain: string;
  mold_version: string;
  created_at: string;
  run_id?: string;
  rules: {
    change_cutoff_hours: MoldField<number>;
    refund_window_days: MoldField<number>;
    refund_destination: MoldField<string>;
    late_change_policy: MoldField<string>;
    approval_channel: MoldField<string>;
    approval_limit_usd: MoldField<number>;
    changes_need_approval: MoldField<boolean>;
    pause_default_weeks: MoldField<number>;
    escalate_triggers: MoldField<string[]>;
    identification_accepted: MoldField<string[]>;
    subscription_id_scheme: MoldField<string>;
    allergen_rule: MoldField<string>;
    kitchen_report: MoldField<string>;
    week_format: MoldField<string>;
    reply_style: MoldField<string>;
    reply_signature: MoldField<string>;
    status_enum: MoldField<string[]>;
    worked_examples: WorkedExample[];
  };
  harness_notes: string;
}

/** The executable rule tables generated from the mold. The kitchen cutoff
 *  table is world data (read at discovery), not moldable — it rides along
 *  so the engine and the product repo share one source of truth. */
export interface BoxConfig {
  version: string;
  cutoffHours: number;
  refundWindowDays: number;
  refundDestination: string;
  lateChangePolicy: string;
  approvalChannel: string;
  approvalLimitUsd: number;
  changesNeedApproval: boolean;
  pauseDefaultWeeks: number;
  escalateTriggers: string[];
  identificationAccepted: string[];
  replySignature: string;
  kitchenCutoffs?: Record<string, string>; // delivery day -> "cutoffday HH:MM"
  kitchenTz?: string;
  /** How the team says subscriptions are identified (e.g. "sub-{order}");
   *  empty when not disclosed — the engine then falls back to candidates. */
  subscriptionIdScheme?: string;
}

export const BOX_MOLD_PROMPT = `You distill a client's discovery conversation AND their policy pages into a product mold for a subscription BOX desk (customers skip, pause, cancel, swap meals, change addresses, and complain about missing or spoiled items).
Rules:
- Fill every field ONLY from what the client's people said or their policy pages state. Cite the source (a short quote of the question or the policy page title) under 80 chars; answer under 100 chars.
- If a field was never stated, use the FALLBACK value given below and mark source kind "default" with reason "not disclosed".
- Amounts are plain numbers in dollars (not cents). Windows are day counts; cutoffs are hours.
- Copy worked examples exactly as stated, with their exact numbers; if none were stated, use [].
- Be terse — the JSON must fit in 4000 tokens.
Output ONE JSON object EXACTLY matching this skeleton (same key names, no extras, no commentary):

{"rules": {
 "change_cutoff_hours": {"value": 0, "source": {"kind": "disclosed", "question": "", "answer": "", "reason": ""}},
 "refund_window_days": {"value": 0, "source": {"kind": "default", "question": "", "answer": "", "reason": "not disclosed"}},
 "refund_destination": {"value": "", "source": {}},
 "late_change_policy": {"value": "", "source": {}},
 "approval_channel": {"value": "", "source": {}},
 "approval_limit_usd": {"value": 0, "source": {}},
 "changes_need_approval": {"value": true, "source": {}},
 "pause_default_weeks": {"value": 1, "source": {}},
 "escalate_triggers": {"value": [], "source": {}},
 "identification_accepted": {"value": [], "source": {}},
 "subscription_id_scheme": {"value": "", "source": {}},
 "allergen_rule": {"value": "", "source": {}},
 "kitchen_report": {"value": "", "source": {}},
 "week_format": {"value": "", "source": {}},
 "reply_style": {"value": "", "source": {}},
 "reply_signature": {"value": "", "source": {}},
 "status_enum": {"value": [], "source": {}},
 "worked_examples": [{"id": "E1", "description": "", "given": {"ticket_kind": "", "text": "", "delivered_at": "", "virtual_now": "", "amount_usd": 0, "weeks": 0, "hours_before_cutoff": 0}, "expected": {"action": "", "amount_usd": 0, "needs_approval": false}, "source": ""}]
}}

worked_examples.given uses: ticket_kind (one of "missing_item","spoiled","skip","pause","cancel","swap","address"), text, delivered_at, virtual_now, amount_usd, weeks, hours_before_cutoff. expected.action is one of "refund","decline_refund","apply_change","refuse_late_change","ask_customer","hand_to_person"; amount_usd and needs_approval only where they apply.`;

/** The exact skeleton the model must copy — repeated in the schema-repair
 *  retry so a parsed-but-wrong-schema object can be fixed without a second
 *  full extraction. */
const BOX_SKELETON = `{"rules": {
 "change_cutoff_hours": {"value": 0, "source": {}},
 "refund_window_days": {"value": 0, "source": {}},
 "refund_destination": {"value": "", "source": {}},
 "late_change_policy": {"value": "", "source": {}},
 "approval_channel": {"value": "", "source": {}},
 "approval_limit_usd": {"value": 0, "source": {}},
 "changes_need_approval": {"value": true, "source": {}},
 "pause_default_weeks": {"value": 1, "source": {}},
 "escalate_triggers": {"value": [], "source": {}},
 "identification_accepted": {"value": [], "source": {}},
 "subscription_id_scheme": {"value": "", "source": {}},
 "allergen_rule": {"value": "", "source": {}},
 "kitchen_report": {"value": "", "source": {}},
 "week_format": {"value": "", "source": {}},
 "reply_style": {"value": "", "source": {}},
 "reply_signature": {"value": "", "source": {}},
 "status_enum": {"value": [], "source": {}},
 "worked_examples": []
}}`;

const BOX_FALLBACKS = `Fallback values when not disclosed: change_cutoff_hours 48; refund_window_days 7; refund_destination "the card it was paid with"; late_change_policy "apologize, make no change, offer the next cycle"; approval_channel "the team's approvals channel"; approval_limit_usd 250; changes_need_approval true (the desk's subscription tools are marked needs-review in the client's systems); pause_default_weeks 1; escalate_triggers ["injury or safety","legal threat","payment dispute","allergen packed despite the allergen profile"]; identification_accepted ["order number","email on the order"]; subscription_id_scheme "not disclosed — ask the team how a subscription is identified from an order"; allergen_rule "never pack a meal containing a declared allergen"; kitchen_report "file a packing report for the affected week when a change or packing error affects it"; week_format "ISO week of the affected delivery, e.g. 2026-W11"; reply_style "plain, short, cite the rule it rests on"; reply_signature "the client's support team name"; status_enum ["open","waiting_on_customer","with_person","solved"].`;

const BOX_REQUIRED = [
  "change_cutoff_hours", "refund_window_days", "refund_destination", "late_change_policy",
  "approval_channel", "approval_limit_usd", "changes_need_approval", "pause_default_weeks",
  "escalate_triggers", "identification_accepted", "subscription_id_scheme", "allergen_rule", "kitchen_report",
  "week_format", "reply_style", "reply_signature", "status_enum",
] as const;

/** Extract a box mold from discovery Q&A + policy pages + kitchen cutoffs. */
export async function extractBoxMold(input: {
  productId: string;
  client: string;
  domain: string;
  brief: string;
  conversation: string;
  runId?: string;
}): Promise<{ mold: BoxMold | null; error?: string }> {
  // Deterministic assist: the model has lost an approval limit stated plainly
  // in the conversation (19 Dec run: Aoife answered "Refunds of €300.00 or
  // more need my approval in #accounts"; the mold still wrote
  // approval_limit_usd 0, "not disclosed", and every refund became
  // approval-bound). Quote such sentences verbatim so the mold must face them.
  const limitHits = [...input.conversation.matchAll(/(?:refunds?|credits?)[^.]{0,40}?([€$e]?\s*\d+(?:\.\d+)?)\s*(?:or more|over|and above|and up)[^.]{0,80}?(?:approval|approve)/gi)]
    .map((m) => m[0].replace(/\s+/g, " ").slice(0, 170));
  const user = [
    `Client: ${input.client}`,
    `Product id: ${input.productId}`,
    `Domain: ${input.domain}`,
    BOX_FALLBACKS,
    ``,
    `CLIENT BRIEF, POLICY PAGES AND KITCHEN CUTOFFS (all read from the client's systems — policy page text is a legitimate source; cite the page title):`,
    input.brief.slice(0, 12000),
    ``,
    `DISCOVERY CONVERSATION (questions the harness asked, answers the client's people gave):`,
    input.conversation.slice(0, 12000),
    ...(limitHits.length
      ? [``, `DETERMINISTIC NOTE — the conversation states an approval limit verbatim (cite that answer as the source; approval_limit_usd must NOT be "not disclosed" when one of these says it): ${limitHits.map((h) => `"${h}"`).join("  ")}`]
      : []),
    ``,
    `Produce the mold JSON:`,
  ].join("\n");
  const r = await chat(BOX_MOLD_PROMPT, user, { json: true, maxTokens: 9000, purpose: `mold:${input.productId}` });
  if (r.content === null) return { mold: null, error: r.error ?? "no model output" };
  const parse = (txt: string): BoxMold | null => {
    try { return JSON.parse(txt) as BoxMold; } catch { }
    const repaired = txt
      .replace(/\\(?!["\\/bfnrtu])/g, "\\\\")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ");
    try { return JSON.parse(repaired) as BoxMold; } catch { }
    const lastBrace = repaired.lastIndexOf("}");
    if (lastBrace > 100) {
      try { return JSON.parse(repaired.slice(0, lastBrace + 1)) as BoxMold; } catch { }
    }
    return null;
  };
  let mold = parse(r.content);
  if (!mold) {
    const fix = await chat(
      `You repair JSON. Return the SAME data as ONE valid JSON object — no prose, no markdown fences. Fix invalid escapes, drop truncated trailing content, keep every key.`,
      r.content.slice(0, 20000),
      { json: true, maxTokens: 9000, purpose: `mold-repair:${input.productId}` },
    );
    if (fix.content) mold = parse(fix.content);
  }
  if (!mold) return { mold: null, error: "unparseable box mold JSON after repair" };
  // Schema repair: the JSON may parse while the model ignored parts of the
  // skeleton (observed live: 14 of 16 fields dropped). Send the validation
  // error back with the exact skeleton before giving up.
  const rulesNow = mold.rules ?? {};
  let missing = BOX_REQUIRED.filter((k) => !(k in rulesNow));
  if (missing.length) {
    const fix = await chat(
      `You repair a product mold. The object parsed but is MISSING these rule fields: ${missing.join(", ")}. Return the SAME data as ONE valid JSON object with EVERY skeleton field present — keep the fields it already had exactly as they are, and fill the missing ones from the brief/conversation or the fallbacks (mark those source kind "default", reason "not disclosed"). No prose, no markdown fences. This is the exact skeleton (key names must match EXACTLY, no extras):\n${BOX_SKELETON}`,
      r.content.slice(0, 20000),
      { json: true, maxTokens: 9000, purpose: `mold-schema-repair:${input.productId}` },
    );
    if (fix.content) {
      const m2 = parse(fix.content);
      if (m2) {
        if (BOX_REQUIRED.every((k) => k in (m2.rules ?? {}))) { mold = m2; missing = []; }
        else {
          const still = BOX_REQUIRED.filter((k) => !(k in (m2.rules ?? {})));
          if (still.length < missing.length) { mold = m2; missing = still; }
        }
      }
    }
  }
  if (!mold) return { mold: null, error: "unparseable box mold JSON after repair" };
  mold.product_id = input.productId;
  mold.client = input.client;
  mold.domain = input.domain;
  mold.mold_version = "1.0.0";
  mold.created_at = new Date().toISOString();
  if (input.runId) mold.run_id = input.runId;
  const rulesFinal = mold.rules ?? {};
  missing = BOX_REQUIRED.filter((k) => !(k in rulesFinal));
  if (missing.length) return { mold: null, error: `box mold missing fields after schema repair: ${missing.join(",")}` };
  const exs = mold.rules.worked_examples ?? [];
  const seenGiven = new Set<string>();
  for (const ex of exs) {
    const key = JSON.stringify(ex.given ?? {});
    if (seenGiven.has(key)) return { mold: null, error: `degenerate box mold: example ${ex.id} repeats an earlier example's input (truncated extraction?)` };
    seenGiven.add(key);
  }
  ledger({
    kind: "mold_extracted", productId: input.productId, fields: BOX_REQUIRED.length,
    examples: exs.length,
    defaults: Object.values(mold.rules).filter((f: unknown) => (f as MoldField<unknown>)?.source?.kind === "default").length,
    moldKind: "box",
  });
  return { mold };
}

/** Box mold -> executable config. Strict: a broken mold stops the build. */
export function moldToBoxConfigs(mold: BoxMold, kitchen?: { cutoffs?: Record<string, string>; tz?: string }): { v1: BoxConfig } {
  const r = mold.rules;
  const num = (v: unknown, field: string): number => {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`box mold field ${field} is not a number: ${String(v)}`);
    return n;
  };
  // A not-disclosed approval limit must be the declared fallback (250), never
  // the model's stray 0 (observed live 19 Dec: a 0 limit made every refund
  // approval-bound). Disclosed values pass through untouched.
  const rawLimit = num(r.approval_limit_usd.value, "approval_limit_usd");
  const limitIsDefault = (r.approval_limit_usd.source?.kind ?? "default") === "default";
  const approvalLimitUsd = limitIsDefault && rawLimit <= 0 ? 250 : rawLimit;
  if (approvalLimitUsd !== rawLimit) {
    ledger({ kind: "warn", msg: "mold approval_limit_usd not disclosed and nonsensical (<=0); applied the declared fallback 250", raw: rawLimit });
  }
  const v1: BoxConfig = {
    version: "1",
    cutoffHours: num(r.change_cutoff_hours.value, "change_cutoff_hours"),
    refundWindowDays: num(r.refund_window_days.value, "refund_window_days"),
    refundDestination: String(r.refund_destination.value),
    lateChangePolicy: String(r.late_change_policy.value),
    approvalChannel: String(r.approval_channel.value),
    approvalLimitUsd,
    changesNeedApproval: Boolean(r.changes_need_approval.value),
    pauseDefaultWeeks: num(r.pause_default_weeks.value, "pause_default_weeks"),
    escalateTriggers: Array.isArray(r.escalate_triggers.value) ? r.escalate_triggers.value.map(String) : [],
    subscriptionIdScheme: String(r.subscription_id_scheme?.value ?? ""),
    identificationAccepted: Array.isArray(r.identification_accepted.value) ? r.identification_accepted.value.map(String) : [],
    replySignature: String(r.reply_signature.value),
    kitchenCutoffs: kitchen?.cutoffs,
    kitchenTz: kitchen?.tz,
  };
  return { v1 };
}
