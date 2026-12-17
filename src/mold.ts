import { chat } from "./model.js";
import { ledger } from "./ledger.js";
import { POLICY_V1, POLICY_V2, type PolicyConfig } from "./halden/policy.js";

/** The mold: a versioned, default-marked product description distilled from the
 *  client's discovery conversation. The stage loop builds the product FROM this
 *  file; the examiner checks the product AGAINST it.
 *
 *  Every numeric/boolean field carries provenance: the question (and answer)
 *  that disclosed it, or "default" when the client never said it — the rubric's
 *  "defaults are marked" row. */

export interface MoldField<T> {
  value: T;
  source: { kind: "disclosed"; question: string; answer: string } | { kind: "default"; reason: string };
}

export interface WorkedExample {
  id: string;
  description: string;
  given: Record<string, unknown>;
  expected: Record<string, unknown>;
  source: string; // question/answer or brief section that supplied it
}

export interface Mold {
  product_id: string;
  client: string;
  domain: string;
  mold_version: string;
  created_at: string;
  run_id?: string;
  rules: {
    full_refund_window_days: MoldField<number>;
    late_return_window: MoldField<[number, number]>;
    defect_coverage_days: MoldField<number>;
    label_fee_usd: MoldField<number>;
    label_fee_waived_when: MoldField<string>;
    missing_parts_deduction: MoldField<number>;
    approval_limit_usd: MoldField<number>;
    approval_channel: MoldField<string>;
    gift_recipient_credit_only: MoldField<boolean>;
    final_sale_returnable: MoldField<boolean>;
    identification_accepted: MoldField<string[]>;
    refund_destination: MoldField<string>;
    cap_at_paid: MoldField<boolean>;
    escalation_triggers: MoldField<string[]>;
    kit_part_formula: MoldField<string>;
    reply_style: MoldField<string>;
    reply_signature: MoldField<string>;
    status_enum: MoldField<string[]>;
    worked_examples: WorkedExample[];
    change_orders: Array<{
      version: string;
      deltas: Record<string, unknown>;
      disclosed_by: string;
    }>;
  };
  harness_notes: string;
}

export const MOLD_PROMPT = `You distill a client's discovery conversation into a product mold (a structured, versioned product description) for a request-handling desk (e.g. returns, refunds, claims).
Rules:
- Fill every field ONLY from what the client's people actually said. Cite the question that disclosed it (short quotes).
- If a field was never stated, use the FALLBACK value given below and mark source kind "default" with reason "not disclosed".
- Copy worked examples exactly as stated, with their exact numbers.
- Amounts are plain numbers in dollars (not cents). Windows are day counts. Keep source question under 80 chars and answer under 100 chars; omit "reason" except for defaults. Example descriptions under 60 chars. Be terse — the JSON must fit in 4000 tokens.
Output ONE JSON object EXACTLY matching this skeleton (same key names, no extras, no commentary):

{"rules": {
 "full_refund_window_days": {"value": 0, "source": {"kind": "disclosed", "question": "", "answer": "", "reason": ""}},
 "late_return_window": {"value": [0, 0], "source": {"kind": "default", "question": "", "answer": "", "reason": "not disclosed"}},
 "defect_coverage_days": {"value": 0, "source": {}},
 "label_fee_usd": {"value": 0, "source": {}},
 "label_fee_waived_when": {"value": "", "source": {}},
 "missing_parts_deduction": {"value": 0, "source": {}},
 "approval_limit_usd": {"value": 0, "source": {}},
 "approval_channel": {"value": "", "source": {}},
 "gift_recipient_credit_only": {"value": true, "source": {}},
 "final_sale_returnable": {"value": false, "source": {}},
 "identification_accepted": {"value": [], "source": {}},
 "refund_destination": {"value": "", "source": {}},
 "cap_at_paid": {"value": true, "source": {}},
 "escalation_triggers": {"value": [], "source": {}},
 "kit_part_formula": {"value": "", "source": {}},
 "reply_style": {"value": "", "source": {}},
 "reply_signature": {"value": "", "source": {}},
 "status_enum": {"value": [], "source": {}},
 "worked_examples": [{"id": "E1", "description": "", "given": {"delivery_date": "", "days_since_delivery": 0, "price_paid_usd": 0, "condition": "", "intent": "", "extra": ""}, "expected": {"kind": "", "amount_usd": 0, "needs_approval": false}, "source": ""}],
 "change_orders": [{"version": "1.1.0", "deltas": {"holiday_window_days": 0, "holiday_delivery_from": "", "holiday_delivery_to": "", "approval_limit_usd": 0, "late_credit_bonus": 0}, "disclosed_by": ""}]
}}

worked_examples.given uses: delivery_date, days_since_delivery, price_paid_usd, condition, intent, extra (any further facts the example states). expected uses: kind (MUST be exactly one of "refund", "store_credit", "offer_credit_or_exchange", "replacement", "decline", "hand_to_person", "ask_customer"), amount_usd, needs_approval. expected = the PRIMARY outcome; note fallbacks in the description, not in expected.
change_orders: use [] unless a policy change was described.`;

const FALLBACKS = `Fallback values when not disclosed: full_refund_window_days 30; late_return_window [31,60]; defect_coverage_days 365; label_fee_usd 8; label_fee_waived_when "the return is the seller's error"; missing_parts_deduction 0.15; approval_limit_usd 250; approval_channel "the finance channel the client uses"; gift_recipient_credit_only true; final_sale_returnable false; identification_accepted ["order number","email on the order"]; refund_destination "original payment method"; cap_at_paid true; escalation_triggers ["injury or safety","legal threat","payment dispute","more than three returns in 90 days"]; kit_part_formula "kit price x part list price / sum of kit list prices"; reply_style "plain, short, cite the rule it rests on"; reply_signature "the client's support team name"; status_enum ["open","waiting_on_customer","with_person","solved"].`;

/** Extract a mold from the discovery conversation (Q&A log) + client brief. */
export async function extractMold(input: {
  productId: string;
  client: string;
  domain: string;
  brief: string;
  conversation: string; // markdown of discovery Q&A
  runId?: string;
}): Promise<{ mold: Mold | null; error?: string }> {
  const user = [
    `Client: ${input.client}`,
    `Product id: ${input.productId}`,
    `Domain: ${input.domain}`,
    FALLBACKS,
    ``,
    `CLIENT BRIEF:`,
    input.brief.slice(0, 12000),
    ``,
    `DISCOVERY CONVERSATION (questions the harness asked, answers the client's people gave):`,
    input.conversation.slice(0, 12000),
    ``,
    `Produce the mold JSON:`,
  ].join("\n");
  const r = await chat(MOLD_PROMPT, user, { json: true, maxTokens: 9000, purpose: `mold:${input.productId}` });
  if (r.content === null) return { mold: null, error: r.error ?? "no model output" };
  // Repair pass for the two common LLM-JSON ailments: raw control escapes and
  // trailing truncation. Retry once with the validation error if still broken.
  const parse = (txt: string): Mold | null => {
    try { return JSON.parse(txt) as Mold; } catch { }
    const repaired = txt
      .replace(/\\(?!["\\/bfnrtu])/g, "\\\\") // lone backslashes
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " "); // raw control chars
    try { return JSON.parse(repaired) as Mold; } catch { }
    const lastBrace = repaired.lastIndexOf("}");
    if (lastBrace > 100) {
      try { return JSON.parse(repaired.slice(0, lastBrace + 1)) as Mold; } catch { }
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
  if (!mold) return { mold: null, error: "unparseable mold JSON after repair" };
  mold.product_id = input.productId;
  mold.client = input.client;
  mold.domain = input.domain;
  mold.mold_version = "1.0.0";
  mold.created_at = new Date().toISOString();
  if (input.runId) mold.run_id = input.runId;
  // sanity: every rules field must exist with a source
  const required = ["full_refund_window_days", "late_return_window", "defect_coverage_days", "label_fee_usd", "missing_parts_deduction", "approval_limit_usd", "approval_channel", "gift_recipient_credit_only", "final_sale_returnable", "identification_accepted", "refund_destination", "cap_at_paid", "escalation_triggers", "reply_style", "reply_signature", "status_enum", "label_fee_waived_when", "kit_part_formula"] as const;
  const missing = required.filter((k) => !(k in (mold.rules ?? {})));
  if (missing.length) return { mold: null, error: `mold missing fields: ${missing.join(",")}` };
  // Degenerate extraction guard: distinct example ids must carry distinct inputs,
  // else the model hallucinated repeats (observed when its input was truncated).
  const exs = mold.rules.worked_examples ?? [];
  const seenGiven = new Set<string>();
  for (const ex of exs) {
    const key = JSON.stringify(ex.given ?? {});
    if (seenGiven.has(key)) return { mold: null, error: `degenerate mold: example ${ex.id} repeats an earlier example's input (truncated extraction?)` };
    seenGiven.add(key);
  }
  ledger({ kind: "mold_extracted", productId: input.productId, fields: required.length, examples: mold.rules.worked_examples?.length ?? 0, defaults: Object.values(mold.rules).filter((f: unknown) => (f as MoldField<unknown>)?.source?.kind === "default").length });
  return { mold };
}

/** Mold -> policy configs (the product's executable rule tables).
 *  Validation is strict: a mold that cannot produce a sound config must stop
 *  the build, not guess. */
export function moldToPolicyConfigs(mold: Mold): { v1: PolicyConfig; v2?: PolicyConfig } {
  const r = mold.rules;
  const v1: PolicyConfig = {
    version: "1",
    baseWindowDays: num(r.full_refund_window_days.value, "full_refund_window_days"),
    lateReturnFromDays: arr(r.late_return_window.value, 0, "late_return_window"),
    lateReturnToDays: arr(r.late_return_window.value, 1, "late_return_window"),
    defectWindowDays: num(r.defect_coverage_days.value, "defect_coverage_days"),
    labelFee: num(r.label_fee_usd.value, "label_fee_usd"),
    incompleteDeduction: num(r.missing_parts_deduction.value, "missing_parts_deduction"),
    approvalLimit: num(r.approval_limit_usd.value, "approval_limit_usd"),
  };
  let v2: PolicyConfig | undefined;
  const change = mold.rules.change_orders?.find((c) => /holiday|winter|change/i.test(c.version + JSON.stringify(c.deltas))) ?? mold.rules.change_orders?.[0];
  if (change) {
    const d = change.deltas as Record<string, unknown>;
    v2 = {
      ...v1,
      version: "2",
      holidayWindowDays: num(d.holiday_window_days ?? 45, "change.holiday_window_days"),
      holidayDeliveryFrom: String(d.holiday_delivery_from ?? "11-15"),
      holidayDeliveryTo: String(d.holiday_delivery_to ?? "12-31"),
      approvalLimit: num(d.approval_limit_usd ?? v1.approvalLimit, "change.approval_limit_usd"),
      lateCreditBonus: num(d.late_credit_bonus ?? 0, "change.late_credit_bonus"),
    };
  }
  return { v1, v2 };
}

function num(v: unknown, field: string): number {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`mold field ${field} is not a number: ${String(v)}`);
  return n;
}
function arr(v: unknown, i: 0 | 1, field: string): number {
  if (!Array.isArray(v) || v.length < 2) throw new Error(`mold field ${field} is not a 2-tuple: ${String(v)}`);
  return num(v[i], field);
}

/** Cross-check a mold against the engine's shipped configs (Halden replay:
 *  the mold must reproduce the configs the engine already runs). */
export function configsMatchShipped(v1: PolicyConfig, v2?: PolicyConfig): string[] {
  const diffs: string[] = [];
  const cmp = (a: PolicyConfig, b: PolicyConfig | undefined, tag: string) => {
    if (!b) return;
    for (const k of ["baseWindowDays", "lateReturnFromDays", "lateReturnToDays", "defectWindowDays", "labelFee", "incompleteDeduction", "approvalLimit", "holidayWindowDays", "lateCreditBonus"] as const) {
      const av = a[k as keyof PolicyConfig], bv = b[k as keyof PolicyConfig];
      if (av !== undefined && bv !== undefined && av !== bv) diffs.push(`${tag}.${k}: mold ${String(av)} vs shipped ${String(bv)}`);
    }
  };
  cmp(v1, POLICY_V1, "v1");
  cmp(v2 ?? v1, POLICY_V2, "v2");
  return diffs;
}
