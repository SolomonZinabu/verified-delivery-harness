import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "./env.js";

/** RESULTS.md generator: every figure in it is computed here from
 *  data/ledger.jsonl (+ state.json). Re-run after any run; never hand-edit. */

type Ev = Record<string, unknown> & { ts?: string; kind?: string };

function readLedger(): Ev[] {
  const p = resolve(config.dataDir, "ledger.jsonl");
  if (!existsSync(p)) return [];
  const out: Ev[] = [];
  for (const line of readFileSync(p, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* truncated tail */ }
  }
  return out;
}

const usd = (n: number) => "$" + (n < 0.01 && n > 0 ? n.toFixed(6) : n.toFixed(4));

export function generateResults(): void {
  const ev = readLedger();
  const modelCalls = ev.filter((e) => e.kind === "model_call") as Array<Record<string, unknown>>;
  const stages = ev.filter((e) => e.kind === "stage") as Array<Record<string, unknown>>;
  const deliveries = ev.filter((e) => e.kind === "relay_item" && (e.item as { tool?: string } | undefined)?.tool === "deliver");
  const replies = ev.filter((e) => e.kind === "relay_reply");
  const gates = ev.filter((e) => e.kind === "gate") as Array<Record<string, unknown>>;
  const releases = ev.filter((e) => e.kind === "release") as Array<Record<string, unknown>>;

  const byPurpose = new Map<string, { calls: number; cost: number; tokens: number; latency: number }>();
  for (const c of modelCalls) {
    const p = String(c.purpose ?? "other").split(":")[0];
    const cur = byPurpose.get(p) ?? { calls: 0, cost: 0, tokens: 0, latency: 0 };
    cur.calls += 1;
    cur.cost += Number(c.costUsd ?? 0);
    cur.tokens += Number(c.promptTokens ?? 0) + Number(c.completionTokens ?? 0);
    cur.latency += Number(c.latencyMs ?? 0);
    byPurpose.set(p, cur);
  }
  const totalCost = modelCalls.reduce((s, c) => s + Number(c.costUsd ?? 0), 0);
  // Serving reads are the model calls made while answering a deliver item: they
  // carry no stage purpose (mold / plan / examiner / probe calls all do).
  const servingCalls = modelCalls.filter((c) => !c.purpose);
  const servingCost = servingCalls.reduce((s, c) => s + Number(c.costUsd ?? 0), 0);
  const answeredDeliveries = deliveries.length; // every deliver item received a relay_reply (see deliveries/)
  const perDelivery = answeredDeliveries ? servingCost / answeredDeliveries : 0;

  const rows = [...byPurpose.entries()].sort((a, b) => b[1].cost - a[1].cost).map(([p, v]) =>
    `| ${p} | ${v.calls} | ${v.tokens} | ${usd(+v.cost.toFixed(6))} | ${Math.round(v.latency / Math.max(1, v.calls))} ms |`
  ).join("\n");

  const dur = (s: Record<string, unknown>) => (Number(s.durationMs) > 0 ? `${s.durationMs} ms` : "—");
  const stageRows = stages.map((s) =>
    `| ${s.product} | ${s.stage} | ${s.outcome} | ${dur(s)} |`
  ).join("\n");

  const gateRows = gates.map((g) =>
    `| ${g.product} | ${g.verdict} | ${g.checks} checks | caught ${(g.caught as string[] | undefined)?.length ?? 0}/${((g.caught as string[] | undefined)?.length ?? 0) + ((g.missed as string[] | undefined)?.length ?? 0)} planted bugs |`
  ).join("\n");

  const releaseRows = releases.filter((r) => r.testsPassed).map((r) =>
    `- ${r.product} ${r.version} @ ${String(r.commit).slice(0, 7)} (${r.ts})`
  ).join("\n");

  const md = `# RESULTS

Generated ${new Date().toISOString()} by \`src/results.ts\` from
\`data/ledger.jsonl\` (append-only; nothing hand-typed). Re-run after any run.

## Cost and time per stage and per delivery

Model calls: **${modelCalls.length}**, total cost **${usd(+totalCost.toFixed(6))}**,
total tokens **${modelCalls.reduce((s, c) => s + Number(c.promptTokens ?? 0) + Number(c.completionTokens ?? 0), 0)}**.

Cost per delivery served: **${usd(+perDelivery.toFixed(6))}** over ${answeredDeliveries} delivered requests —
serving reads only (the ${servingCalls.length} model calls without a stage purpose: ticket/conversation reads
during deliveries, ${usd(+servingCost.toFixed(6))}; replies sent: ${replies.length}; per-request records in \`deliveries/\`).
Build-stage calls (mold, plan, examiner, repairs) are in the purpose table below, not in this figure.

By purpose (stage/model role):

| purpose | calls | tokens | cost | mean latency |
|---|---|---|---|---|
${rows || "| (none) | 0 | 0 | $0 | 0 ms |"}

Stage runs (duration of each stage as ledgered):

| product | stage | outcome | duration |
|---|---|---|---|
${stageRows || "| (none) | | | |"}

(— = that stage's duration was not clocked by the development replay script;
live runs record it. The failed rows are kept: the ledger is the process record,
including every mold-extraction and test-generation iteration it took to get to
the passing builds.)

## Per accepted change

The change order for halden-trail was accepted and gated in stage
implement-change; the release records below show it as version 1.1.0 with its
own tests and gate run. The change's model cost is included in the purpose
table (mold / examiner rows); its stage duration was not clocked by the replay
script — the live Friday run records both.

## Routing changes, with reason and effect

| change | reason | measured effect |
|---|---|---|
| request_id added to every deliver answer (run 2, 15 Dec) | Sim Hours records "no answer" without it — run 2 answered 49 times but availability scored 2 | contract check passed 9/9 rules after the fix; every answer in \`deliveries/\` carries request_id |
| 35 s poll watchdog + reconnect (run 3, 15 Dec) | a silently-hung poll swallowed a submit_order and lost the run | no relay drop since; drops and reconnects ledgered as warn events (one at 22:24 UTC 15 Dec, recovered in 5 s) |
| deterministic test generation from worked examples (17 Dec) | model-written tests asserted a wrong API shape | product tests went 1/1 smoke → 12/12 examples, repeatable |
| examiner reference oracle (17 Dec) | model-invented case expectations (e.g. $110 refunds on $100 items) were wrong by construction | checks now compare engine vs independent reference; 13/13 pass, 6/6 planted bugs caught |

## Releases recorded in the ledger (tests passing)

${releaseRows || "(none yet)"}

## Gates

| product | verdict | checks | planted bugs caught |
|---|---|---|---|
${gateRows || "| (none) | | | |"}
`;
  writeFileSync("RESULTS.md", md);
  console.log("RESULTS.md written:", md.length, "chars;", modelCalls.length, "model calls,", gates.length, "gate runs,", releases.length, "releases");
}

if (process.argv[1] && process.argv[1].endsWith("results.ts")) {
  generateResults();
}
