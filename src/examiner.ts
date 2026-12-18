import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { ledger } from "./ledger.js";
import { chat } from "./model.js";
import { moldToPolicyConfigs, type Mold } from "./mold.js";
import type { BoxMold } from "./boxmold.js";
import { runBoxGate } from "./examiner-box.js";

/** The examiner: an agent that is NOT the builder. It reads the same discovery
 *  record (the mold), derives its own boundary cases from the RULES (not from
 *  the builder's tests), plants deliberate bugs (mutant rule tables), and the
 *  gate releases only if: every check passes on the real rules, every planted
 *  bug is caught by at least one check, and money-moving checks agree when run
 *  twice (decision determinism). Records land in checks/<product>/ (a separate
 *  git repository; the build stage never imports them).
 *
 *  Separation honesty: on one machine the separation is procedural — the stage
 *  loop does not read checks/, and the checks repo carries its own git history.
 *  A client would host the two apart. Disclosed in CLAIMS.md. */

export interface CheckCase {
  id: string;
  rule: string;
  description: string;
  given: Record<string, unknown>;
  expected: { kind: string; amount?: number; needs_approval?: boolean };
  money: boolean; // touches refund/credit amounts — run twice
}

const EXAMINER_PROMPT = `You are the EXAMINER — an agent separate from the builder. You test a returns-desk rule engine by designing boundary cases derived FROM THE RULES, not from anyone's tests.
For every numeric or boolean rule, write cases at its edges: the boundary itself (inclusive), one past it, and one interaction case.
Case shapes (machine-readable):
given: {delivery_date: "2026-11-15" (ISO), days_since_delivery: N, price_paid_usd: N, shipping_fee_usd: N, condition: "unused|worn|defective", intent: "refund|store_credit|exchange|replacement", extra: "...", final_sale: B, gift: B, injury: B, missing_parts: B, returns_90: N, replacement_declined: B, kit: {kit_price, part_list, sum_list}}
expected: {kind: one of "refund"|"store_credit"|"offer_credit_or_exchange"|"replacement"|"decline"|"hand_to_person"|"ask_customer", amount: N (the refund/credit amount in dollars), needs_approval: B}
Mark money:true on cases whose expected amount must be exact.
Output ONE JSON object: {"cases": [{"id": "C1", "rule": "R1", "description": "...", "given": {...}, "expected": {...}, "money": true}]}. 8-12 cases, descriptions under 40 chars. No prose.`;

/** Deterministic planted bugs: rule-table mutants the checks must catch. */
function plantedBugs(v1: Record<string, unknown>): Array<{ id: string; label: string; mutate: (c: Record<string, unknown>) => Record<string, unknown> }> {
  const base = JSON.parse(JSON.stringify(v1));
  return [
    { id: "BUG-LABEL-FEE", label: "label fee $8 dropped to $0 (refunds overpay)", mutate: (c: Record<string, unknown>) => ({ ...c, labelFee: 0 }) },
    { id: "BUG-WINDOW-SHORT", label: "full-refund window 30 days cut to 20 (lawful refunds declined)", mutate: (c: Record<string, unknown>) => ({ ...c, baseWindowDays: 20 }) },
    { id: "BUG-NO-APPROVAL", label: "approval limit raised to $100000 (approval rule removed)", mutate: (c: Record<string, unknown>) => ({ ...c, approvalLimit: 100000 }) },
    { id: "BUG-NO-DEDUCTION", label: "missing-parts deduction 15% removed", mutate: (c: Record<string, unknown>) => ({ ...c, incompleteDeduction: 0 }) },
    { id: "BUG-LATE-WINDOW-CLOSED", label: "late-return window closed at 30 days", mutate: (c: Record<string, unknown>) => ({ ...c, lateReturnFromDays: 31, lateReturnToDays: 31 }) },
    { id: "BUG-DEFECT-SHORT", label: "defect coverage 365 days cut to 30", mutate: (c: Record<string, unknown>) => ({ ...c, defectWindowDays: 30 }) },
  ].map(b => ({ ...b, mutate: () => b.mutate(base) }));
}

/** Generate the examiner's cases from the mold (model-driven, examiner prompt). */
export async function generateChecks(mold: Mold): Promise<{ cases: CheckCase[]; error?: string }> {
  const { v1, v2 } = moldToPolicyConfigs(mold);
  const r = await chat(
    EXAMINER_PROMPT,
    `RULES (from the mold):\nv1 = ${JSON.stringify(v1)}\n${v2 ? `v2 (after the change) = ${JSON.stringify(v2)}\nWrite some cases under v1 and at least 3 under v2.` : ""}\n\nChange order (if any): ${JSON.stringify(mold.rules.change_orders ?? []).slice(0, 500)}`,
    { json: true, maxTokens: 8000, purpose: `examiner:${mold.product_id}` },
  );
  if (!r.content) return { cases: [], error: r.error ?? "no model output" };
  try {
    let txt = r.content.trim().replace(/^```(json)?/i, "").replace(/```$/, "");
    let parsed: { cases?: CheckCase[] } | CheckCase[];
    try { parsed = JSON.parse(txt) as { cases?: CheckCase[] } | CheckCase[]; }
    catch {
      // truncated output: cut back to the last complete case object
      const cut = txt.lastIndexOf("},");
      if (cut > 200) txt = txt.slice(0, cut + 1) + "]}";
      parsed = JSON.parse(txt) as { cases?: CheckCase[] } | CheckCase[];
    }
    const cases = Array.isArray(parsed) ? parsed : (parsed.cases ?? []);
    const valid = Array.isArray(cases) && cases.every((c) => c.id && c.given && c.expected && c.expected.kind);
    if (!valid) return { cases: [], error: "cases malformed" };
    return { cases };
  } catch (e) {
    return { cases: [], error: `unparseable cases: ${String(e).slice(0, 150)}` };
  }
}

/** The gate: run the examiner's runner inside checks/<product>/ against the
 *  product's rules; catch planted bugs; record everything. Box worlds gate on
 *  the box examiner (deterministic boundary cases, box mutants); returns
 *  worlds keep the model-driven case generation. */
export async function runGate(input: { productId: string; mold: Mold | BoxMold; runId?: string; engineKind?: "refund" | "box" }): Promise<{
  passed: boolean;
  checksRun: number;
  caught: string[];
  missed: string[];
  failingChecks: string[];
}> {
  const productDir = resolve("products", input.productId);
  const checksDir = resolve("checks", input.productId);
  mkdirSync(checksDir, { recursive: true });

  const isBox = input.engineKind === "box" || (input.mold as BoxMold).rules?.change_cutoff_hours !== undefined;

  if (isBox) {
    return runBoxGate(input as { productId: string; mold: BoxMold; runId?: string }, productDir, checksDir);
  }

  const { v1, v2 } = moldToPolicyConfigs(input.mold as Mold);
  const gen = await generateChecks(input.mold as Mold);
  if (!gen.cases.length) {
    ledger({ kind: "gate", product: input.productId, verdict: "error", error: gen.error, checks: 0, run: input.runId ?? null });
    return { passed: false, checksRun: 0, caught: [], missed: [], failingChecks: [`case-generation: ${gen.error}`] };
  }
  const cases = gen.cases;
  const bugs = plantedBugs(v1 as unknown as Record<string, unknown>);

  // the examiner's runner (framework template; imports the PRODUCT's rules/engine)
  const fileUrl = (p: string) => "file:///" + resolve(p).replace(/\\/g, "/");
  const runner = `// EXAMINER RUNNER (generated; not readable by the build stage)
import { decide } from ${JSON.stringify(fileUrl(resolve(productDir, "engine/policy.ts")))};
import * as rulesMod from ${JSON.stringify(fileUrl(resolve(productDir, "rules.ts")))};
const V1 = rulesMod.RULES_V1;
const bugs = ${JSON.stringify(bugs.map(b => ({ id: b.id, label: b.label })))};
const bugRules = ${JSON.stringify(bugs.map(b => b.mutate(JSON.parse(JSON.stringify(v1)))))};
const cases = ${JSON.stringify(cases)};
const norm = {
  condition: (s) => /unused|unopened|tags|original condition|new/i.test(s) ? "unused" : /worn|used/i.test(s) ? "worn" : /defect|broken|crack|damag|faulty|leak/i.test(s) ? "defective" : "unknown",
  intent: (s) => /refund|money back|cash/i.test(s) ? "refund" : /store credit|credit/i.test(s) ? "store_credit" : /exchange|swap/i.test(s) ? "exchange" : /replac/i.test(s) ? "replacement" : "unknown",
};
const kindOk = (d, exp) => {
  const k = String(exp.kind);
  if (/credit|exchange/.test(k)) return d.kind === k || d.kind === "store_credit" || d.kind === "offer_credit_or_exchange";
  return d.kind === k;
};
const amountOf = (d, exp) => /replac/.test(exp.kind) ? d.fallbackRefund : /credit|exchange/.test(exp.kind) ? d.credit : d.amount;
function runCase(c, cfg) {
  const g = c.given;
  const days = Number(g.days_since_delivery ?? 0);
  const del = String(g.delivery_date ?? "2026-12-01").slice(0, 10);
  const opened = new Date(Date.parse(del + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  const extra = String(g.extra ?? "");
  const t = String(g.condition ?? "");
  const d = decide(
    { orderId: c.id, deliveryDate: del, shippingFee: Number(g.shipping_fee_usd ?? 0), openDispute: /dispute/i.test(extra), gift: g.gift === true },
    { openedAt: opened, lines: [{ lineId: "L1", name: "item", pricePaid: Number(g.price_paid_usd ?? 0), finalSale: g.final_sale === true, missingParts: g.missing_parts === true,
        kit: g.kit && Number(g.kit.sum_list ?? 0) > 0 && Number(g.kit.part_list ?? 0) > 0 ? { kitPrice: Number(g.kit.kit_price ?? 0), partListPrice: Number(g.kit.part_list ?? 0), sumOfKitListPrices: Number(g.kit.sum_list ?? 0) } : undefined }],
      intent: norm.intent(String(g.intent ?? "")), condition: norm.condition(t),
      haldenError: /halden|wrong item|damaged on arrival|cracked/i.test(extra + " " + t), injuryOrSafety: g.injury === true,
      legalThreat: /lawyer|sue|legal/i.test(extra), customerReturnsLast90: Number(g.returns_90 ?? 0),
      replacementDeclined: g.replacement_declined === true },
    cfg);
  return d;
}
const results = { real: [], bugs: [] };
// The EXAMINER'S ORACLE: an independent, straight-line reference implementation
// of the mold's arithmetic. It is deliberately written differently from the
// engine under test (no shared code) so a bug in either shows as a difference.
function refDecide(g, cfg, useV2) {
  const price = Number(g.price_paid_usd ?? 0);
  const ship = Number(g.shipping_fee_usd ?? 0);
  const days = Number(g.days_since_delivery ?? 0);
  const err = g.halden_error === true || /halden|wrong item|damaged on arrival|cracked/i.test(String(g.extra ?? "") + " " + String(g.condition ?? ""));
  const defective = err || /defect|broken|crack|damag|faulty|leak/i.test(String(g.condition ?? ""));
  const unused = /unused|unopened|tags|original condition|new/i.test(String(g.condition ?? "")) || !String(g.condition ?? "");
  const gift = g.gift === true;
  const intent = norm.intent(String(g.intent ?? ""));
  let base = price;
  if (g.kit && Number(g.kit.sum_list ?? 0) > 0 && Number(g.kit.part_list ?? 0) > 0) base = Number(g.kit.kit_price ?? price) * Number(g.kit.part_list ?? 0) / Number(g.kit.sum_list ?? 0);
  if (g.missing_parts === true) base = base * (1 - Number(cfg.incompleteDeduction ?? 0));
  base = Math.max(0, base - Number(g.refunded_already ?? 0));
  if (g.injury === true || /lawyer|sue|legal/i.test(String(g.extra ?? "")) || g.dispute === true || Number(g.returns_90 ?? 0) > 3) return { kind: "hand_to_person" };
  const fee = err ? 0 : Number(cfg.labelFee ?? 0);
  if (defective) {
    if (days <= Number(cfg.defectWindowDays ?? 365)) {
      const full = base + (err ? ship : 0);
      if (g.replacement_declined === true) {
        const amt = Math.round(full * 100) / 100;
        if (gift) return { kind: "store_credit", credit: amt };
        return { kind: "refund", amount: amt, needsApproval: amt > Number(cfg.approvalLimit ?? 1e9) };
      }
      return { kind: "replacement", fallbackRefund: Math.round(full * 100) / 100 };
    }
    return { kind: "decline" };
  }
  if (g.final_sale === true) return { kind: "decline" };
  let window = Number(cfg.baseWindowDays ?? 30);
  if (useV2 && cfg.holidayWindowDays) {
    const mmdd = String(g.delivery_date ?? "").slice(5, 10);
    if (mmdd >= String(cfg.holidayDeliveryFrom ?? "11-15") && mmdd <= String(cfg.holidayDeliveryTo ?? "12-31")) window = Number(cfg.holidayWindowDays);
  }
  if (days <= window && unused) {
    const amt = Math.round((base - fee) * 100) / 100;
    if (amt <= 0) return { kind: "decline" };
    if (gift) return { kind: "store_credit", credit: amt };
    if (intent === "exchange" || intent === "store_credit") return { kind: "offer_credit_or_exchange", credit: amt };
    return { kind: "refund", amount: amt, needsApproval: amt > Number(cfg.approvalLimit ?? 1e9) };
  }
  if (days > Number(cfg.lateReturnToDays ?? 60)) return { kind: "decline" };
  let credit = base - fee;
  if (useV2 && cfg.lateCreditBonus) credit = credit * (1 + Number(cfg.lateCreditBonus));
  credit = Math.round(credit * 100) / 100;
  if (credit <= 0) return { kind: "decline" };
  return { kind: "offer_credit_or_exchange", credit };
}
const amtOf = (d) => d.amount ?? d.credit ?? d.fallbackRefund ?? null;
// v2 cases: flagged by the examiner, or recognisable as holiday/change cases
const isV2Case = (c) => c.v2 === true || /change|holiday|bonus|new policy|1\\.1/i.test(String(c.rule) + " " + String(c.description));
for (const c of cases) {
  const useV2 = isV2Case(c);
  const cfg = useV2 ? (rulesMod.RULES_V2 ?? V1) : V1;
  const d = runCase(c, cfg);
  const ref = refDecide(c.given, cfg, useV2);
  const okKind = kindOk(d, { kind: ref.kind });
  const okAmt = amtOf(ref) === null ? true : Math.round((amtOf(d) ?? 0) * 100) === Math.round(amtOf(ref) * 100);
  const okApp = ref.needsApproval === undefined ? true : d.needsApproval === ref.needsApproval;
  // money cases run twice: decisions must be deterministic
  let twice = true;
  if (c.money) { const d2 = runCase(c, cfg); twice = JSON.stringify(d2) === JSON.stringify(d); }
  results.real.push({ id: c.id, ok: okKind && okAmt && okApp && twice, kind: d.kind, refKind: ref.kind, amount: amtOf(d), refAmount: amtOf(ref), needsApproval: d.needsApproval, deterministic: twice });
}
bugs.forEach((b, i) => {
  const cfg = bugRules[i];
  const caught = [];
  for (const c of cases) {
    if (!c.money) continue;
    // A planted bug is a WRONG RULE TABLE: the mutant's output must differ from
    // what the REAL rules require (the reference on the real config).
    const useV2c = isV2Case(c);
    const realCfg = useV2c ? (rulesMod.RULES_V2 ?? V1) : V1;
    const d = runCase(c, cfg);
    const ref = refDecide(c.given, realCfg, useV2c);
    const okAmt = amtOf(ref) === null ? true : Math.round((amtOf(d) ?? 0) * 100) === Math.round(amtOf(ref) * 100);
    const okKind = kindOk(d, { kind: ref.kind });
    const okApp = ref.needsApproval === undefined ? true : d.needsApproval === ref.needsApproval;
    if (!okAmt || !okKind || !okApp) caught.push(c.id);
  }
  results.bugs.push({ id: b.id, label: b.label, caughtBy: caught });
});
console.log(JSON.stringify(results));
`;
  writeFileSync(resolve(checksDir, "run.mjs"), runner);
  writeFileSync(resolve(checksDir, "cases.json"), JSON.stringify({ generated_at: new Date().toISOString(), source: "mold.json", cases, bugs: bugs.map(b => ({ id: b.id, label: b.label })) }, null, 2));

  // run the gate (twice for the record: the gate itself is re-runnable)
  let out = "";
  try {
    out = execFileSync("node", ["--experimental-strip-types", "run.mjs"], { cwd: checksDir, encoding: "utf8", timeout: 120000 });
  } catch (e) {
    const err = String(e);
    try { out = execFileSync("npx", ["tsx", "run.mjs"], { cwd: checksDir, encoding: "utf8", timeout: 180000 }); } catch (e2) {
      ledger({ kind: "gate", product: input.productId, verdict: "error", error: String(e2).slice(0, 300), checks: cases.length, run: input.runId ?? null });
      return { passed: false, checksRun: cases.length, caught: [], missed: bugs.map(b => b.id), failingChecks: [`runner failed: ${err.slice(0, 150)}`] };
    }
  }
  let parsed: { real: Array<{ id: string; ok: boolean }>; bugs: Array<{ id: string; caughtBy: string[] }> };
  try { parsed = JSON.parse(out.slice(out.indexOf("{"))); } catch {
    ledger({ kind: "gate", product: input.productId, verdict: "error", error: "runner output unparseable", checks: cases.length, run: input.runId ?? null });
    return { passed: false, checksRun: cases.length, caught: [], missed: bugs.map(b => b.id), failingChecks: ["runner output unparseable"] };
  }
  const failingChecks = parsed.real.filter((r) => !r.ok).map((r) => r.id);
  const caught = parsed.bugs.filter((b) => b.caughtBy.length > 0).map((b) => b.id);
  const missed = parsed.bugs.filter((b) => !b.caughtBy.length).map((b) => b.id);
  const passed = failingChecks.length === 0 && missed.length === 0;

  // the record: which planted bugs the checks caught
  writeFileSync(resolve(checksDir, "GATE-RECORDS.md"), `# Gate records — ${input.productId}

Generated ${new Date().toISOString()} by the EXAMINER (separate from the builder; cases derived from the mold's rules, not the builder's tests).

## Cases: ${cases.length} (${cases.filter(c => c.money).length} money-moving, each run twice for determinism)

${parsed.real.map((r) => `- ${r.ok ? "PASS" : "FAIL"} ${r.id}`).join("\n")}

## Planted bugs (mutant rule tables): caught ${caught.length}/${bugs.length}

${parsed.bugs.map((b) => `- ${b.caughtBy.length ? "CAUGHT" : "MISSED"} ${b.id}: ${bugs.find(x => x.id === b.id)?.label ?? ""} — caught by ${b.caughtBy.join(", ") || "nothing"}`).join("\n")}

## Verdict: ${passed ? "RELEASE" : "BLOCK"}

${passed ? "All checks pass on the real rules; every planted bug caught by at least one money-moving check; money checks deterministic." : `Blocked: failing checks ${failingChecks.join(", ") || "none"}; missed bugs ${missed.join(", ") || "none"}.`}
`);
  // checks repo: its own git, examiner identity
  if (!existsSync(resolve(checksDir, ".git"))) execFileSync("git", ["init", "-b", "main"], { cwd: checksDir });
  execFileSync("git", ["add", "-A"], { cwd: checksDir, env: { ...process.env, GIT_AUTHOR_NAME: "examiner-agent", GIT_AUTHOR_EMAIL: "examiner@checks.local", GIT_COMMITTER_NAME: "examiner-agent", GIT_COMMITTER_EMAIL: "examiner@checks.local" } });
  try { execFileSync("git", ["commit", "-m", `Gate: ${cases.length} checks, ${caught.length}/${bugs.length} bugs caught, verdict ${passed ? "RELEASE" : "BLOCK"}`], { cwd: checksDir, env: { ...process.env, GIT_AUTHOR_NAME: "examiner-agent", GIT_AUTHOR_EMAIL: "examiner@checks.local", GIT_COMMITTER_NAME: "examiner-agent", GIT_COMMITTER_EMAIL: "examiner@checks.local" } }); } catch { /* nothing to commit */ }

  ledger({ kind: "gate", product: input.productId, verdict: passed ? "release" : "block", checks: cases.length, moneyChecks: cases.filter(c => c.money).length, caught, missed, failingChecks, run: input.runId ?? null });
  return { passed, checksRun: cases.length, caught, missed, failingChecks };
}
