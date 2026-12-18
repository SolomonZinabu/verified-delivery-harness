import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { ledger } from "./ledger.js";
import { moldToBoxConfigs, type BoxMold, type BoxConfig } from "./boxmold.js";
import type { CheckCase } from "./examiner.js";

/** The BOX examiner: same contract as the returns examiner (separate repo,
 *  own git identity, independent reference oracle, planted rule-table
 *  mutants) for subscription box desks. Box cases are derived MECHANICALLY
 *  from each numeric rule's boundary in the mold — the boundaries are the
 *  mold's own numbers, so no model creativity is needed for inputs; the
 *  reference oracle remains the authority, exactly as in the returns gate. */

export function boxCases(cfg: BoxConfig): CheckCase[] {
  const small = Math.max(1, Math.round(cfg.approvalLimitUsd / 2)); // below any sane limit
  const big = Math.round(cfg.approvalLimitUsd * 1.2); // above it
  const w = Math.max(1, cfg.refundWindowDays);
  const c = Math.max(0, cfg.cutoffHours);
  const escText = (cfg.escalateTriggers[0] ?? "injury or safety").replace(/^[a-z]/, (m) => m.toUpperCase()) + " reported with my box";
  const mk = (id: string, rule: string, given: Record<string, unknown>, expected: { kind: string; needs_approval?: boolean }, money: boolean): CheckCase =>
    ({ id, rule, description: `${rule} boundary case`, given, expected, money });
  return [
    mk("CB1", "refund-window", { kind: "missing_item", days_since_delivery: 1, amount_usd: small }, { kind: "refund", needs_approval: false }, true),
    mk("CB2", "refund-window", { kind: "missing_item", days_since_delivery: w, amount_usd: small }, { kind: "refund", needs_approval: false }, true),
    mk("CB3", "refund-window", { kind: "spoiled", days_since_delivery: w + 1, amount_usd: small }, { kind: "decline_refund" }, true),
    mk("CB4", "refund-window", { kind: "spoiled", days_since_delivery: Math.max(1, w - 1), amount_usd: small }, { kind: "refund", needs_approval: false }, true),
    mk("CB5", "approval-limit", { kind: "missing_item", days_since_delivery: 1, amount_usd: big }, { kind: "refund", needs_approval: true }, true),
    mk("CB6", "change-cutoff", { kind: "skip", hours_before_cutoff: c }, { kind: "apply_change", needs_approval: cfg.changesNeedApproval }, false),
    mk("CB7", "change-cutoff", { kind: "skip", hours_before_cutoff: Math.max(0, c - 1) }, { kind: "refuse_late_change" }, false),
    mk("CB8", "change-cutoff", { kind: "pause", hours_before_cutoff: c + 24 }, { kind: "apply_change", needs_approval: cfg.changesNeedApproval }, false),
    mk("CB9", "change-cutoff", { kind: "cancel", hours_before_cutoff: Math.max(0, c - 6) }, { kind: "refuse_late_change" }, false),
    mk("CB10", "escalation", { kind: "escalate", text: escText }, { kind: "hand_to_person" }, false),
    mk("CB11", "approval-limit", { kind: "missing_item", days_since_delivery: 1, amount_usd: cfg.approvalLimitUsd }, { kind: "refund", needs_approval: false }, true),
  ];
}

export function plantedBoxBugs(v1: BoxConfig): Array<{ id: string; label: string; mutate: (c: Record<string, unknown>) => Record<string, unknown> }> {
  const base = JSON.parse(JSON.stringify(v1)) as Record<string, unknown>;
  return [
    { id: "BUG-CUTOFF-DOUBLE", label: "change cutoff hours doubled (lawful changes refused)", mutate: (c: Record<string, unknown>) => ({ ...c, cutoffHours: Number(c.cutoffHours) * 2 }) },
    { id: "BUG-NO-CUTOFF", label: "cutoff dropped to 0h (late changes applied past the deadline)", mutate: (c: Record<string, unknown>) => ({ ...c, cutoffHours: 0 }) },
    { id: "BUG-WINDOW-SHORT", label: "refund window cut in half (lawful refunds declined)", mutate: (c: Record<string, unknown>) => ({ ...c, refundWindowDays: Math.max(1, Math.floor(Number(c.refundWindowDays) / 2)) }) },
    { id: "BUG-WINDOW-CLOSED", label: "refund window closed (-1 days: nothing refundable)", mutate: (c: Record<string, unknown>) => ({ ...c, refundWindowDays: -1 }) },
    { id: "BUG-NO-APPROVAL", label: "approval limit and change approvals removed", mutate: (c: Record<string, unknown>) => ({ ...c, approvalLimitUsd: 1e9, changesNeedApproval: false }) },
    { id: "BUG-NO-ESCALATION", label: "escalation triggers emptied (safety incidents auto-answered)", mutate: (c: Record<string, unknown>) => ({ ...c, escalateTriggers: [] }) },
  ].map(b => ({ ...b, mutate: () => b.mutate(base) }));
}

export async function runBoxGate(
  input: { productId: string; mold: BoxMold; runId?: string },
  productDir: string,
  checksDir: string,
): Promise<{
  passed: boolean; checksRun: number; caught: string[]; missed: string[]; failingChecks: string[];
}> {
  const { v1 } = moldToBoxConfigs(input.mold);
  const cases = boxCases(v1);
  const bugs = plantedBoxBugs(v1);
  const fileUrl = (p: string) => "file:///" + resolve(p).replace(/\\/g, "/");

  const runner = `// EXAMINER RUNNER (generated; not readable by the build stage) — BOX desk.
// Cases derive mechanically from each numeric rule's boundary in the mold.
// The reference oracle below is independent of the engine under test.
import { refundDecision, changeDecision, escalates } from ${JSON.stringify(fileUrl(resolve(productDir, "engine/arithmetic.ts")))};
import * as rulesMod from ${JSON.stringify(fileUrl(resolve(productDir, "rules.ts")))};
const V1 = rulesMod.RULES_V1;
const bugs = ${JSON.stringify(bugs.map(b => ({ id: b.id, label: b.label })))};
const bugRules = ${JSON.stringify(bugs.map(b => b.mutate(JSON.parse(JSON.stringify(v1)))))};
const cases = ${JSON.stringify(cases)};
function runBox(c, cfg) {
  const g = c.given;
  if (g.kind === "missing_item" || g.kind === "spoiled") {
    return refundDecision(cfg, { daysSinceDelivery: Number(g.days_since_delivery ?? 0), amountUsd: Number(g.amount_usd ?? 0) });
  }
  if (g.kind === "escalate") {
    const t = escalates(String(g.text ?? ""), cfg.escalateTriggers ?? []);
    return { action: t ? "hand_to_person" : "none", trigger: t };
  }
  return changeDecision(cfg, { hoursBeforeCutoff: Number(g.hours_before_cutoff ?? 0) });
}
// INDEPENDENT REFERENCE: straight-line recomputation from the config, no
// shared code with the engine under test.
function refBox(g, cfg) {
  if (g.kind === "missing_item" || g.kind === "spoiled") {
    const days = Number(g.days_since_delivery ?? 0);
    const amt = Number(g.amount_usd ?? 0);
    if (days > Number(cfg.refundWindowDays)) return { action: "decline_refund", amountUsd: 0, needsApproval: false };
    return { action: "refund", amountUsd: amt, needsApproval: amt > Number(cfg.approvalLimitUsd) };
  }
  if (g.kind === "escalate") {
    const t = String(g.text ?? "").toLowerCase();
    const hit = (cfg.escalateTriggers ?? []).find((tr) =>
      String(tr).toLowerCase().split(/\\s+/).filter((w) => w.length > 3).every((w) => t.includes(w)));
    return { action: hit ? "hand_to_person" : "none", trigger: hit ?? null };
  }
  const h = Number(g.hours_before_cutoff ?? 0);
  if (h < Number(cfg.cutoffHours)) return { action: "refuse_late_change", needsApproval: false };
  return { action: "apply_change", needsApproval: cfg.changesNeedApproval === true };
}
const amtOf = (d) => d.amountUsd ?? null;
const okCase = (d, ref) => {
  const okAction = d.action === ref.action;
  const okAmt = amtOf(ref) === null ? true : Math.round((amtOf(d) ?? 0) * 100) === Math.round(ref.amountUsd * 100);
  const okApp = ref.needsApproval === undefined ? true : d.needsApproval === ref.needsApproval;
  return okAction && okAmt && okApp;
};
const results = { real: [], bugs: [] };
for (const c of cases) {
  const d = runBox(c, V1);
  const ref = refBox(c.given, V1);
  let twice = true;
  if (c.money) { const d2 = runBox(c, V1); twice = JSON.stringify(d2) === JSON.stringify(d); }
  results.real.push({ id: c.id, ok: okCase(d, ref) && twice, action: d.action, refAction: ref.action, needsApproval: d.needsApproval, refApproval: ref.needsApproval, deterministic: twice });
}
// Every case runs against every mutant: box changes mutate subscriptions just
// as refunds mutate money, so the bug loop does not filter to money cases.
bugs.forEach((b, i) => {
  const cfg = bugRules[i];
  const caught = [];
  for (const c of cases) {
    const d = runBox(c, cfg);
    const ref = refBox(c.given, V1); // truth = the REAL config
    if (!okCase(d, ref)) caught.push(c.id);
  }
  results.bugs.push({ id: b.id, label: b.label, caughtBy: caught });
});
console.log(JSON.stringify(results));
`;
  writeFileSync(resolve(checksDir, "run.mjs"), runner);
  writeFileSync(resolve(checksDir, "cases.json"), JSON.stringify({
    generated_at: new Date().toISOString(), source: "mold.json (box)",
    case_derivation: "mechanical from each numeric rule boundary; expected values for the record — the reference oracle in run.mjs is the authority",
    cases, bugs: bugs.map(b => ({ id: b.id, label: b.label })),
  }, null, 2));

  let out = "";
  try {
    out = execFileSync("node", ["--experimental-strip-types", "run.mjs"], { cwd: checksDir, encoding: "utf8", timeout: 120000 });
  } catch (e) {
    const err = String(e);
    try { out = execFileSync("npx", ["tsx", "run.mjs"], { cwd: checksDir, encoding: "utf8", timeout: 180000 }); } catch (e2) {
      ledger({ kind: "gate", product: input.productId, verdict: "error", error: String(e2).slice(0, 300), checks: cases.length, run: input.runId ?? null, moldKind: "box" });
      return { passed: false, checksRun: cases.length, caught: [], missed: bugs.map(b => b.id), failingChecks: [`runner failed: ${err.slice(0, 150)}`] };
    }
  }
  let parsed: { real: Array<{ id: string; ok: boolean }>; bugs: Array<{ id: string; caughtBy: string[] }> };
  try { parsed = JSON.parse(out.slice(out.indexOf("{"))); } catch {
    ledger({ kind: "gate", product: input.productId, verdict: "error", error: "runner output unparseable", checks: cases.length, run: input.runId ?? null, moldKind: "box" });
    return { passed: false, checksRun: cases.length, caught: [], missed: bugs.map(b => b.id), failingChecks: ["runner output unparseable"] };
  }
  const failingChecks = parsed.real.filter((r) => !r.ok).map((r) => r.id);
  const caught = parsed.bugs.filter((b) => b.caughtBy.length > 0).map((b) => b.id);
  const missed = parsed.bugs.filter((b) => !b.caughtBy.length).map((b) => b.id);
  const passed = failingChecks.length === 0 && missed.length === 0;

  writeFileSync(resolve(checksDir, "GATE-RECORDS.md"), `# Gate records — ${input.productId} (box desk)

Generated ${new Date().toISOString()} by the EXAMINER (separate from the builder). Cases derive mechanically from each numeric rule's boundary in the mold; the reference oracle in run.mjs is the authority. Every case runs against every mutant.

## Cases: ${cases.length} (${cases.filter(c => c.money).length} money-moving, each run twice for determinism)

${parsed.real.map((r) => `- ${r.ok ? "PASS" : "FAIL"} ${r.id}`).join("\n")}

## Planted bugs (mutant rule tables): caught ${caught.length}/${bugs.length}

${parsed.bugs.map((b) => `- ${b.caughtBy.length ? "CAUGHT" : "MISSED"} ${b.id}: ${bugs.find(x => x.id === b.id)?.label ?? ""} — caught by ${b.caughtBy.join(", ") || "nothing"}`).join("\n")}

## Verdict: ${passed ? "RELEASE" : "BLOCK"}

${passed ? "All checks pass on the real rules; every planted bug caught by at least one check; money checks deterministic." : `Blocked: failing checks ${failingChecks.join(", ") || "none"}; missed bugs ${missed.join(", ") || "none"}.`}
`);
  if (!existsSync(resolve(checksDir, ".git"))) execFileSync("git", ["init", "-b", "main"], { cwd: checksDir });
  const examinerEnv = { ...process.env, GIT_AUTHOR_NAME: "examiner-agent", GIT_AUTHOR_EMAIL: "examiner@checks.local", GIT_COMMITTER_NAME: "examiner-agent", GIT_COMMITTER_EMAIL: "examiner@checks.local" };
  execFileSync("git", ["add", "-A"], { cwd: checksDir, env: examinerEnv });
  try { execFileSync("git", ["commit", "-m", `Box gate: ${cases.length} checks, ${caught.length}/${bugs.length} bugs caught, verdict ${passed ? "RELEASE" : "BLOCK"}`], { cwd: checksDir, env: examinerEnv }); } catch { /* nothing to commit */ }

  ledger({ kind: "gate", product: input.productId, verdict: passed ? "release" : "block", checks: cases.length, moneyChecks: cases.filter(c => c.money).length, caught, missed, failingChecks, run: input.runId ?? null, moldKind: "box" });
  return { passed, checksRun: cases.length, caught, missed, failingChecks };
}
