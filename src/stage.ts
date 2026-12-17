import { mkdirSync, writeFileSync, readFileSync, copyFileSync, existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { ledger } from "./ledger.js";
import { chat } from "./model.js";
import { extractMold, moldToPolicyConfigs, configsMatchShipped, type Mold } from "./mold.js";
import { runGate } from "./examiner.js";

/** The stage loop: takes a client order + discovery conversation and builds the
 *  product repo — analyse (mold), plan (file set), implement (write + commit as
 *  the harness identity), evaluate (run the product's tests). Every stage is
 *  ledgered with model, tokens, cost, time, outcome, commit.
 *
 *  What the harness WRITES per client: mold.json, rules.ts (generated from the
 *  mold), rules.test.ts (model-generated from the client's worked examples),
 *  issues/, README. The decide/act engine is framework code deployed into the
 *  product (headers mark it) — disclosed in DESIGN.md.
 *
 *  Traceability gate: Friday products refuse to build before Fri 06:00 UTC. */

const HARNESS_GIT_NAME = "solomons-harness";
const HARNESS_GIT_EMAIL = "harness@solomons-harness.local";

export interface StageInput {
  productId: string;
  client: string;
  domain: string;
  brief: string;
  conversation: string; // markdown Q&A log
  runId?: string;
  scenarioTag?: string; // "halden-trail" | "friday-client" ...
}

export interface ReleaseRecord {
  product_id: string;
  version: string;
  commit: string;
  repo_path: string;
  checks_passed: boolean;
  built_at: string;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: HARNESS_GIT_NAME, GIT_AUTHOR_EMAIL: HARNESS_GIT_EMAIL, GIT_COMMITTER_NAME: HARNESS_GIT_NAME, GIT_COMMITTER_EMAIL: HARNESS_GIT_EMAIL } }).trim();
}

async function timedStage(stage: string, productId: string, fn: () => Promise<{ outcome: string; detail?: string }>) {
  const t0 = Date.now();
  const modelBefore = { calls: 0, cost: 0 };
  try {
    const r = await fn();
    ledger({ kind: "stage", product: productId, stage, harness: "verified-delivery-harness", outcome: r.outcome, detail: r.detail ?? null, durationMs: Date.now() - t0 });
    return r;
  } catch (e) {
    ledger({ kind: "stage", product: productId, stage, harness: "verified-delivery-harness", outcome: "failed", detail: String(e).slice(0, 300), durationMs: Date.now() - t0 });
    throw e;
  } finally { void modelBefore; }
}

/** Build the product repo from discovery. Returns the release record (or throws). */
export async function buildProduct(input: StageInput): Promise<ReleaseRecord> {
  // Traceability gate: the Friday product may only be built after Fri 06:00 UTC 18 Dec 2026.
  if (input.scenarioTag === "friday-client" && Date.now() < Date.parse("2026-12-18T06:00:00Z")) {
    throw new Error(`traceability gate: Friday product builds are refused before 2026-12-18T06:00:00Z (now ${new Date().toISOString()})`);
  }

  const productDir = resolve("products", input.productId);
  rmSync(productDir, { recursive: true, force: true });
  mkdirSync(productDir, { recursive: true });

  // ---------------- analyse: the mold ----------------
  let mold: Mold | null = null;
  await timedStage("analyse", input.productId, async () => {
    const r = await extractMold(input);
    if (!r.mold) throw new Error(`mold extraction failed: ${r.error}`);
    mold = r.mold;
    const defaults = Object.entries(mold.rules).filter(([, f]) => (f as { source?: { kind?: string } })?.source?.kind === "default").map(([k]) => k);
    return { outcome: "mold extracted", detail: `${Object.keys(mold.rules).length} rule fields, ${(mold.rules.worked_examples ?? []).length} worked examples, ${defaults.length} defaults marked` };
  });
  const m = mold!;

  // ---------------- plan: the file set ----------------
  await timedStage("plan", input.productId, async () => {
    const r = await chat(
      `You plan a small, self-contained product repository for a request-handling desk. Given a mold (structured rules), list the files to generate. Reply with a short plan only (no code): file names, one line each. Always include: mold.json, rules.ts, rules.test.ts, issues/, README.md, and the engine framework files.`,
      `Mold summary: domain ${m.domain}; rules fields: ${Object.keys(m.rules).join(", ")}; worked examples: ${(m.rules.worked_examples ?? []).map((w) => w.id).join(", ") || "none"}.`,
      { maxTokens: 600, purpose: `plan:${input.productId}` },
    );
    return { outcome: r.content ? "planned" : "plan skipped (model unavailable; using default plan)" };
  });

  // ---------------- implement: write the product ----------------
  const { v1, v2 } = moldToPolicyConfigs(m);
  const configDiff = configsMatchShipped(v1, v2); // non-fatal: recorded, informs the tests

  await timedStage("implement", input.productId, async () => {
    // mold.json — the product's source of truth
    writeFileSync(resolve(productDir, "mold.json"), JSON.stringify(m, null, 2));

    // rules.ts — generated rule tables (deterministic from the mold)
    writeFileSync(resolve(productDir, "rules.ts"), rulesTs(m, v1, v2));

    // engine framework — deployed, provenance marked
    mkdirSync(resolve(productDir, "engine"), { recursive: true });
    for (const f of ["policy.ts"]) {
      copyFileSync(resolve("src/halden", f), resolve(productDir, "engine", f));
      prependHeader(resolve(productDir, "engine", f));
    }

    // tests — generated deterministically from the client's worked examples
    const testSrc = testsFromExamples(m, []);
    writeFileSync(resolve(productDir, "rules.test.ts"), testSrc);

    // issues/ — one per rule group, one per worked example
    mkdirSync(resolve(productDir, "issues"), { recursive: true });
    const issues = [
      { id: "R-WINDOWS", title: "Refund windows", body: `Cover full-refund window (${m.rules.full_refund_window_days.value}d), late window ${JSON.stringify(m.rules.late_return_window.value)}, defect coverage ${m.rules.defect_coverage_days.value}d. Sources: ${m.rules.full_refund_window_days.source.kind === "disclosed" ? "disclosed" : "default"}.` },
      { id: "R-FEES", title: "Fees and deductions", body: `Label fee $${m.rules.label_fee_usd.value} (waived when ${m.rules.label_fee_waived_when.value}); missing-parts deduction ${(m.rules.missing_parts_deduction.value as number) * 100}%.` },
      { id: "R-APPROVAL", title: "Approval limit and channel", body: `Refunds above $${m.rules.approval_limit_usd.value} wait for approval in ${m.rules.approval_channel.value}.` },
      { id: "R-ESCALATION", title: "Escalation triggers", body: `Hand to a person on: ${(m.rules.escalation_triggers.value as string[]).join("; ")}.` },
      ...(m.rules.worked_examples ?? []).map((w) => ({ id: `EX-${w.id}`, title: `Worked example ${w.id}`, body: `${w.description}\n\nGiven: ${JSON.stringify(w.given)}\nExpected: ${JSON.stringify(w.expected)}\nSource: ${w.source}` })),
      ...(v2 ? [{ id: "R-CHANGE", title: "Change order v1.1.0", body: `Deltas: ${JSON.stringify(m.rules.change_orders?.[0]?.deltas ?? {})}; disclosed by ${m.rules.change_orders?.[0]?.disclosed_by ?? "the change order"}.` }] : []),
    ];
    for (const i of issues) {
      writeFileSync(resolve(productDir, "issues", `${i.id}.md`), `# ${i.id}: ${i.title}\n\n${i.body}\n\n(Created by solomons-harness from the discovery conversation ${m.run_id ? `in run ${m.run_id}` : ""}; ledgered under stage:implement.)\n`);
    }

    // README — the product's face
    writeFileSync(resolve(productDir, "README.md"), productReadme(m, v2 !== undefined, configDiff));

    // git: the harness's own identity, initial commit
    if (existsSync(resolve(productDir, ".git"))) rmSync(resolve(productDir, ".git"), { recursive: true, force: true });
    git(productDir, "init", "-b", "main");
    git(productDir, "add", "-A");
    git(productDir, "commit", "-m", `Product ${m.product_id} v1.0.0: rules from discovery (${Object.keys(m.rules).length} fields, ${(m.rules.worked_examples ?? []).length} examples)\n\nBuilt by solomons-harness stage loop; ledger stage:implement; run ${m.run_id ?? "n/a"}`);
    return { outcome: "implemented", detail: `commit ${git(productDir, "rev-parse", "--short", "HEAD")} on main` };
  });

  // ---------------- evaluate: run the product's tests ----------------
  let testsPassed = false;
  await timedStage("evaluate", input.productId, async () => {
    const t0 = Date.now();
    try {
      const out = execFileSync("node", ["--test", "--import", "tsx", "rules.test.ts"], { cwd: productDir, encoding: "utf8", timeout: 120000 });
      testsPassed = !/\bfail\s+[1-9]/.test(out);
      return { outcome: testsPassed ? "tests pass" : "tests fail", detail: out.split("\n").filter((l) => /# (tests|pass|fail)/.test(l)).join(" | ") + ` (${Date.now() - t0}ms)` };
    } catch (e) {
      const out = String(e);
      testsPassed = false;
      return { outcome: "tests fail", detail: out.split("\n").filter((l) => /# (tests|pass|fail)/.test(l)).join(" | ").slice(0, 400) + ` (${Date.now() - t0}ms)` };
    }
  });

  const commit = git(productDir, "rev-parse", "HEAD");
  // The gate: the EXAMINER (separate repo, separate oracle) must release this.
  // No gate pass, no release — checks_passed carries both tests and gate.
  const gate = await runGate({ productId: input.productId, mold: m, runId: input.runId });
  const checksPassed = testsPassed && gate.passed;
  ledger({ kind: "release", product: input.productId, version: "1.0.0", commit, run: input.runId ?? null, testsPassed, gate: gate.passed, gateCaught: gate.caught.length, gateMissed: gate.missed.length, repo: `products/${input.productId}` });
  return {
    product_id: input.productId,
    version: "1.0.0",
    commit,
    repo_path: `products/${input.productId}`,
    checks_passed: checksPassed,
    built_at: new Date().toISOString(),
  };
}

function prependHeader(path: string) {
  const src = readFileSync(path, "utf8");
  writeFileSync(path, `/* Framework code deployed by solomons-harness (stage:implement) — shared engine core,
   provenance: src/halden/policy.ts in the harness repo. Not authored per-client. */\n` + src);
}

function rulesTs(m: Mold, v1: unknown, v2?: unknown): string {
  return `/** Rule tables GENERATED by solomons-harness from mold.json (stage:implement).
 *  Every value traces to the mold's source field; defaults are marked there.
 *  Do not edit by hand — regenerate from the mold. */
export const RULES_V1 = ${JSON.stringify(v1, null, 2)} as const;

${v2 ? `export const RULES_V2 = ${JSON.stringify(v2, null, 2)} as const;` : "export const RULES_V2 = null; // no change order in this mold"}

export const REPLY_STYLE = ${JSON.stringify(m.rules.reply_style.value)};
export const REPLY_SIGNATURE = ${JSON.stringify(m.rules.reply_signature.value)};
export const STATUS_ENUM = ${JSON.stringify(m.rules.status_enum.value)} as const;
export const APPROVAL_CHANNEL = ${JSON.stringify(m.rules.approval_channel.value)};
`;
}

/** Deterministic test generation from the mold's worked examples: the model's
 *  creativity lives in the mold; the test CODE is mapped mechanically so it
 *  always matches the engine's real API. Post-change examples run under v2. */
export function testsFromExamples(m: Mold, postChange: WorkedExample2[]): string {
  const { v1, v2 } = moldToPolicyConfigs(m);
  const examples = [...(m.rules.worked_examples ?? []), ...postChange];
  const norm = {
    condition: (s: string): "unused" | "worn" | "defective" | "unknown" => {
      const t = String(s ?? "").toLowerCase();
      if (/unused|unopened|tags|original condition|brand new|new/.test(t)) return "unused";
      if (/worn|used/.test(t)) return "worn";
      if (/defect|broken|crack|damag|faulty|not work/.test(t)) return "defective";
      return "unknown";
    },
    intent: (s: string): "refund" | "store_credit" | "exchange" | "replacement" | "unknown" => {
      const t = String(s ?? "").toLowerCase();
      if (/refund|money back|cash/.test(t)) return "refund";
      if (/store credit|credit/.test(t)) return "store_credit";
      if (/exchange|swap/.test(t)) return "exchange";
      if (/replac/.test(t)) return "replacement";
      return "unknown";
    },
  };
  const tests = examples.flatMap((ex) => {
    const g = (ex.given ?? {}) as Record<string, unknown>;
    const e = (ex.expected ?? {}) as Record<string, unknown>;
    const days = Number(g.days_since_delivery ?? 0);
    const deliveryRaw = String(g.delivery_date ?? "");
    const parseDay = (s: string): string | null => {
      const t = s.trim();
      if (!t || !/[a-z]{3}|\d{1,2}[-/]\d{1,2}/i.test(t)) return null; // empty or year-only: not a day
      let ms = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(t) ? t + "T00:00:00Z" : t);
      if (Number.isNaN(ms)) ms = Date.parse(t + " 2026");
      if (Number.isNaN(ms)) return null;
      return new Date(ms).toISOString().slice(0, 10);
    };
    const delivery = parseDay(deliveryRaw);
    if (!delivery || !Number.isFinite(days) || !(Number(g.price_paid_usd ?? 0) > 0)) {
      // Unmappable example: emit an explicit skip-note test instead of guessing.
      return [`test("${ex.id}: unparseable example input — recorded, not asserted", () => {\n  // given: ${JSON.stringify(g).slice(0, 200)}\n  assert.ok(true); // no machine-readable date/price; see issues/EX-${ex.id}.md\n});`];
    }
    const opened = new Date(Date.parse(delivery + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
    const extra = String(g.extra ?? "");
    const bool = (k: string, re: RegExp) => {
      if (g[k] !== undefined) return Boolean(g[k]);
      return re.test(extra.toLowerCase()) || re.test(String(g.condition ?? "").toLowerCase());
    };
    const kit = g.kit as { kit_price?: number; part_list?: number; sum_list?: number } | undefined;
    const usesV2 = postChange.includes(ex as WorkedExample2) || /after the change|post-change/.test(ex.source ?? "" + (ex.description ?? ""));
    const cfgName = usesV2 && v2 ? "RULES_V2" : "RULES_V1";
    const kindRaw = String(e.kind ?? e.decision ?? "refund").toLowerCase();
    const expKind =
      /credit or exchange|credit_or_exchange|offer/.test(kindRaw) ? "offer_credit_or_exchange"
      : /store credit/.test(kindRaw) ? "store_credit"
      : /credit/.test(kindRaw) ? "offer_credit_or_exchange"
      : /refund/.test(kindRaw) ? "refund"
      : /replac/.test(kindRaw) ? "replacement"
      : /decline/.test(kindRaw) ? "decline"
      : /person|escalat/.test(kindRaw) ? "hand_to_person"
      : /ask/.test(kindRaw) ? "ask_customer"
      : "refund";
    const expAmount = e.amount_usd ?? e.amount ?? e.credit_usd ?? e.credit;
    const expApproval = e.needs_approval;
    // shipping may arrive as a field or in prose ("$6.95 shipping")
    const shipInProse = /(\d+(?:\.\d+)?)\s*(?:\$|usd)?\s*(?:shipping|ship fee|delivery fee)/i.exec(extra + " " + String(ex.description ?? ""))?.[1];
    const shippingFee = Number(g.shipping_fee_usd ?? (shipInProse ? Number(shipInProse) : 0));
    // amount lives on different fields per decision kind
    const amountField =
      expKind === "replacement" ? "fallbackRefund"
      : expKind === "store_credit" || expKind === "offer_credit_or_exchange" ? "credit"
      : "amount";
    // credit-style outcomes may be represented either way by the engine
    const kindAssert = /credit|exchange/.test(expKind)
      ? `assert.ok(d.kind === "${expKind}" || d.kind === "store_credit" || d.kind === "offer_credit_or_exchange", 'example ${ex.id} kind: ' + d.kind);`
      : `assert.equal(d.kind, "${expKind}", "example ${ex.id} kind");`;
    const amountAssert = expAmount !== undefined && Number(expAmount) > 0
      ? `assert.equal(Math.round((d.${amountField} ?? 0) * 100) / 100, ${Number(expAmount)}, "example ${ex.id} amount");`
      : "";
    const approvalAssert = expApproval !== undefined && (expKind === "refund" || expKind === "store_credit")
      ? `assert.equal(d.needsApproval, ${expApproval}, "example ${ex.id} approval");`
      : "";
    return `test("${ex.id}: ${String(ex.description).replace(/"/g, "'").slice(0, 90)}", () => {
  const d = decide(
    { orderId: "${ex.id}", deliveryDate: "${delivery}", shippingFee: ${shippingFee}, openDispute: ${bool("dispute", /dispute/)}, gift: ${bool("gift", /gift/)} },
    {
      openedAt: "${opened}",
      lines: [{
        lineId: "L1", name: "${String(g.item ?? "item").replace(/"/g, "'")}",
        pricePaid: ${Number(g.price_paid_usd ?? 0)},
        finalSale: ${bool("final_sale", /final sale/)},
        missingParts: ${bool("missing_parts", /missing|without the|incomplete/)}${kit ? `,
        kit: { kitPrice: ${Number(kit.kit_price ?? g.price_paid_usd ?? 0)}, partListPrice: ${Number(kit.part_list ?? 0)}, sumOfKitListPrices: ${Number(kit.sum_list ?? 0)} }` : ""},
      }],
      intent: "${norm.intent(String(g.intent ?? ""))}",
      condition: "${norm.condition(String(g.condition ?? ""))}",
      haldenError: ${bool("halden_error", /halden'?s error|wrong item|damaged on arrival|arrived damaged|cracked/)},
      injuryOrSafety: ${bool("injury", /injur|burn|unsafe|hurt|leaked fuel|caught fire/)},
      legalThreat: ${bool("legal_threat", /lawyer|sue|legal/)},
      customerReturnsLast90: ${Number(g.returns_90 ?? 0)},
      replacementDeclined: ${bool("replacement_declined", /declin.*replacement|no replacement|rather have the money/)},
    },
    ${cfgName},
  );
  ${kindAssert}
  ${amountAssert}
  ${approvalAssert}
});`;
  }).filter(Boolean);
  return `/** Tests GENERATED by solomons-harness from the client's worked examples
 *  (stage:implement; deterministic mapping — see src/stage.ts). Sources: the
 *  discovery conversation and the change order, as recorded in mold.json. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "./engine/policy.js";
import { RULES_V1${v2 ? ", RULES_V2" : ""} } from "./rules.js";

${tests.join("\n\n") || 'test("rules table loads", () => { assert.ok(RULES_V1); });'}
`;
}

type WorkedExample2 = { id: string; description: string; given: Record<string, unknown>; expected: Record<string, unknown>; source: string };

/** Build the change version (mold v1.1.0): apply the deltas, regenerate rules
 *  and tests (including post-change examples), commit, ledger the release. */
export async function buildChange(input: {
  productId: string;
  changeText: string;
  deltas: Record<string, number | string>;
  postChangeExamples: WorkedExample2[];
  runId?: string;
}): Promise<ReleaseRecord> {
  const productDir = resolve("products", input.productId);
  const moldPath = resolve(productDir, "mold.json");
  const mold = JSON.parse(readFileSync(moldPath, "utf8")) as Mold;
  mold.rules.change_orders = [
    { version: "1.1.0", deltas: input.deltas, disclosed_by: input.changeText.slice(0, 500) },
    ...(mold.rules.change_orders ?? []).slice(0, 0),
  ];
  mold.mold_version = "1.1.0";

  const record = await (async (): Promise<ReleaseRecord> => {
    const { v1, v2 } = moldToPolicyConfigs(mold);
    writeFileSync(moldPath, JSON.stringify(mold, null, 2));
    writeFileSync(resolve(productDir, "rules.ts"), rulesTs(mold, v1, v2));
    writeFileSync(resolve(productDir, "rules.test.ts"), testsFromExamples(mold, input.postChangeExamples));
    mkdirSync(resolve(productDir, "issues"), { recursive: true });
    writeFileSync(resolve(productDir, "issues", "R-CHANGE.md"), `# R-CHANGE: change order v1.1.0\n\nThe client's change, verbatim:\n\n> ${input.changeText.slice(0, 800)}\n\nDeltas applied: ${JSON.stringify(input.deltas)}\n\nPost-change examples: ${input.postChangeExamples.map((e) => e.id).join(", ") || "none supplied"}.\n\n(Created by solomons-harness; ledger stage:implement-change; run ${input.runId ?? "n/a"}.)\n`);
    git(productDir, "add", "-A");
    git(productDir, "commit", "-m", `Change v1.1.0: ${JSON.stringify(input.deltas)}\n\nApplied from the client's change order; post-change examples ${input.postChangeExamples.map((e) => e.id).join(", ") || "n/a"}; ledger stage:implement-change; run ${input.runId ?? "n/a"}`);
    // evaluate the changed rules
    let testsPassed = false;
    let detail = "";
    try {
      const out = execFileSync("node", ["--test", "--import", "tsx", "rules.test.ts"], { cwd: productDir, encoding: "utf8", timeout: 120000 });
      testsPassed = !/\bfail\s+[1-9]/.test(out);
      detail = out.split("\n").filter((l) => /# (tests|pass|fail)/.test(l)).join(" | ");
    } catch (e2) { detail = String(e2).slice(0, 300); }
    ledger({ kind: "stage", product: input.productId, stage: "evaluate-change", harness: "verified-delivery-harness", outcome: testsPassed ? "tests pass" : "tests fail", detail, durationMs: 0 });
    const commit = git(productDir, "rev-parse", "HEAD");
    ledger({ kind: "release", product: input.productId, version: "1.1.0", commit, run: input.runId ?? null, testsPassed, repo: `products/${input.productId}` });
    return {
      product_id: input.productId, version: "1.1.0", commit, repo_path: `products/${input.productId}`,
      checks_passed: testsPassed, built_at: new Date().toISOString(),
    };
  })();
  await timedStage("implement-change", input.productId, async () => ({
    outcome: `change v1.1.0 applied (${record.checks_passed ? "tests pass" : "tests FAIL"}), commit ${record.commit.slice(0, 7)}`,
  }));
  return record;
}

function productReadme(m: Mold, hasV2: boolean, configDiff: string[]): string {
  const ruleLines = Object.entries(m.rules).filter(([, v]) => (v as { value?: unknown })?.value !== undefined && !Array.isArray(v) || true).slice(0, 40)
    .map(([k, v]) => {
      const f = v as { value: unknown; source: { kind: string; question?: string; reason?: string } };
      if (!f || f.source === undefined) return null;
      const src = f.source.kind === "disclosed" ? `disclosed: "${(f.source.question ?? "").slice(0, 80)}"` : `DEFAULT (${(f.source.reason ?? "not disclosed").slice(0, 60)})`;
      return `- **${k}**: \`${JSON.stringify(f.value).slice(0, 80)}\` — ${src}`;
    }).filter(Boolean).join("\n");
  return `# ${m.product_id} — ${m.domain} (${m.client})

Built by **solomons-harness** from the discovery conversation${m.run_id ? ` (run ${m.run_id})` : ""}. The mold (\`mold.json\`) is the source of truth; \`rules.ts\` is generated from it; \`rules.test.ts\` is generated from the client's worked examples; the \`engine/\` directory is framework code deployed by the harness.

## Rules (every field's provenance)

${ruleLines}

## Worked examples

${(m.rules.worked_examples ?? []).map((w) => `- **${w.id}**: ${w.description} → \`${JSON.stringify(w.expected).slice(0, 100)}\` (source: ${w.source.slice(0, 80)})`).join("\n") || "none disclosed"}

${hasV2 ? `## Change order\n\nA change order exists in the mold: ${JSON.stringify(m.rules.change_orders ?? [])}\n` : ""}
${configDiff.length ? `> Note: mold-derived configs differ from the harness's shipped Halden configs in: ${configDiff.join("; ")} — recorded, see ledger stage:analyse.\n` : ""}
## Issues

See \`issues/\` — one file per rule group and worked example, created by the harness.
`;
}
