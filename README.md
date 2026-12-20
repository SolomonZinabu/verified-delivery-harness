# solomons-harness — the Verified Delivery Harness

A delivery harness that takes a client's order for an app from conversation to a
running, checked app, and serves live traffic under the Factory contract v1.

**TRP2 Week 2, Solomon Zinabu.** The harness is the system; the products it
builds are the point. It has never needed a public address: it connects out to
Sim Hours' relay with a one-time key and long-polls for work.

**The submitted run** is `01a29086-3fdc-7412-a0cd-eec55c2a7149` (20 Dec,
Larkspur Pantry): scored **89 (High)** on the platform's own debrief — outcome
86 (36/42 to the cent from the orders' own line items), change 100 (2/2 checks,
the change order live 18 minutes into the wave), availability 311/312, safety
100, exactly-once 312/312. Every figure is re-derivable: `deliveries/` holds the
run's 311 served requests, `CLAIMS.md` carries the debrief evidence with
confidence levels and disclosed gaps, `RESULTS.md` is generated from the ledger.
This commit is the submission snapshot.

## Start it

```bash
cp .env.example .env            # then put your keys in (see below)
npm install
npm start                       # tsx src/index.ts
```

`.env` keys (never committed; the file is gitignored):

| key | what it is |
|---|---|
| `SIMHOURS_RELAY_KEY` | the relay key (`swrelay.v1…`) shown once when you register the endpoint under My agents → Endpoints, transport Relay |
| `OPENROUTER_API_KEY` | local development model key (the sandbox uses the `SIMHOURS_MODEL_*` chain instead) |
| `SIMHOURS_AUTHOR_KEY` | optional: personal token for the author control plane (run starts, attempt queries) |
| `SIMHOURS_MODEL_OPENAI_BASE_URL` / `SIMHOURS_MODEL_ANTHROPIC_BASE_URL` / `SIMHOURS_MODEL_API_KEY` | the sandbox's model service (Final 2) |
| `SIMHOURS_BUDGET_USD` | model budget for this run — past it, the kill switch refuses further model calls and the engine falls back to safe paths |
| `PORT` | the local HTTP front door (health + describe); optional — the relay is the real door |

The OCI image for the sandbox is `Dockerfile` (linux/amd64): the entrypoint
serves the front door on `$PORT` and runs the same relay loop. It passed the
official Factory contract check in-container.

## What is registered

- **Coding harnesses:** one internal harness — the stage loop
  (`src/stage.ts`): analyse (mold) → plan → implement (writes the product repo,
  commits under the harness's own git identity) → evaluate (runs the product's
  generated tests), routed to one model for reading and extraction.
- **Models:** `qwen/qwen3-30b-a3b` via OpenRouter locally; the sandbox's
  OpenAI-compatible / Anthropic service via the `SIMHOURS_MODEL_*` env vars.
  The model reads tickets and conversations. **It never decides money** — every
  money decision is code (`decide()` in the returns engine, the handlers in
  `src/larkspur/engine.ts` — both pure over mold-derived tables).
- **The examiner** is a separate agent (`src/examiner.ts` for returns desks,
  `src/examiner-box.ts` for box desks, repo `checks/<product>/`) with its own
  model prompt and its own reference implementation of the rules; the gate
  releases only if its checks pass and its planted bugs are caught.

## Provenance: every mold field carries its source

Each field in the mold is recorded as `{ value, source }` where source is
either `{ kind: "disclosed", question, answer }` — the exact discovery
question and the person's answer that disclosed it — or
`{ kind: "default", reason: "not disclosed" }`. Example: the approval limit
is 300, sourced to the question "Which refunds need your approval, and what
is the limit?" and Aoife's answer; when one run's extraction missed it, the
value fell back to a disclosed default of 250 — the generated tests failed at
build time, caught it, and a deterministic guard now quotes her sentence
verbatim into the extraction prompt. Nothing in the money path ever appears
sourced when it is defaulted — `mold.json` in any product repo shows the
same shape for all 16-18 fields.

## One money-moving check, its rule, and its mutant

The larkspur gate's case CB2 exercises the refund-window boundary: a report
7 days after delivery is refunded, 8 days is declined (rule: refunds within
7 days of delivery). The examiner's independent oracle decides both sides.
The planted mutant `BUG-WINDOW-SHORT` cuts the window in half — CB2 and CB4
catch it, because the mutant refuses a refund the real rule allows. Every
money case runs twice for determinism, and the gate releases only when all
11 checks pass on the real rules and all 6 mutants are caught
(`repos/checks-larkspur-order-1/GATE-RECORDS.md`, verbatim from the
examiner's own repo).

## Credit for reused code, own parts marked

- `src/halden/policy.ts` and the ticket engine in `src/halden/engine.ts` were
  authored by me for the interim (policy R1–R12 as pure code, the world-mapping
  layer) and are **framework code deployed into each product** — files in
  `products/*/engine/` carry a provenance header saying so.
- `@modelcontextprotocol/sdk` (MCP client), `tsx`, `typescript` are third-party.
- Everything else in `src/` is mine: relay loop (with a poll watchdog after the
  hung-poll incident), factory contract tools, state/idempotency, mold
  extraction, stage loop, examiner gate, exporter, model client.
- `operator/` is a page-context operator built during the interim night —
  kept as process evidence, not part of the serving path.

## Repository map

| path | what |
|---|---|
| `src/index.ts` | front door: relay loop + optional `$PORT` HTTP (health/describe) |
| `src/relay.ts` | relay transport: `endpoint_inbox_next/ack/reply`, 35 s poll watchdog |
| `src/factory.ts` | Factory contract v1: describe / submit_order / order_status / deliver; discovery → stage loop → mark_build_complete |
| `src/stage.ts` | the stage loop; writes `products/<id>/` and commits as the harness |
| `src/mold.ts` | mold schema + model extraction (every field's source or DEFAULT) |
| `src/examiner.ts` | examiner checks, planted bugs, the gate, GATE-RECORDS.md |
| `src/halden/` | the returns-desk engine (framework) |
| `src/larkspur/` | the box-desk engine + pure arithmetic (`arithmetic.ts`, `engine.ts`) — served the Larkspur finals |
| `src/boxmold.ts` | the box mold schema + extraction (policy pages and kitchen cutoffs as sourced inputs) |
| `src/examiner-box.ts` | the box examiner: boundary cases from mold values, 6 box mutants, reference oracle |
| `test/` | policy fixtures (18) + Larkspur regressions from the real runs' ticket texts and order shapes: parser forms, word-collision classification, and the order-line amount resolver (12) |
| `src/model.ts` | provider chain (sandbox → OpenRouter), budget kill switch |
| `src/state.ts`, `src/ledger.ts` | idempotency memory; append-only JSONL ledger |
| `src/export.ts` | ledger → `deliveries/`, `conversations/`, `results-summary.json` |
| `products/<id>/` | product repos **made by the harness** (own git, own identity) — also exported verbatim to `repos/products-<id>/` below, because grading reads this repository |
| `checks/<id>/` | the examiner's repo: cases, runner, gate records (own git) — also exported verbatim to `repos/checks-<id>/` |
| `repos/` | the product and checks repositories **visible in this submission**: each repo's files verbatim, plus a `.bundle` file carrying its complete git history — `git clone repos/products-larkspur-order-1.bundle` reproduces the repo with every commit and the harness's own author identity, including the commits named in RELEASES.md |
| `deliveries/`, `conversations/`, `ledger/` | run evidence, exported from the ledger |
| `data/` | runtime state + the raw ledger (gitignored) |
| `docs/` | the assignment docs (brief/interim/final + source docx) |

## How to check it works

```bash
npm run typecheck
npm test                                  # 30/30: policy fixtures + Larkspur parser + order-line resolver regressions (real ticket texts, real order shapes)
npx tsx src/export.ts                     # regenerate evidence from the ledger
```

Then, in Sim Hours: My agents → Endpoints → **Check health** → **Check
contract** (last verified: all nine rules pass, 19 Dec 14:04 EAT, run from
the platform page — and the same image in Docker passed it too). The
contract-check scenario is free (100 runs); never spend a graded attempt
to test.
