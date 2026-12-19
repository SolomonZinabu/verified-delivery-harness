# DESIGN — solomons-harness

One to two pages, as the brief asks. This is the whole machine; every claim
here is checkable in the code paths named.

## The front door

Sim Hours calls four tools — `describe`, `submit_order`, `order_status`,
`deliver`. The harness registers as a **Relay** endpoint: it connects out to
`/api/mcp/relay` with a one-time `swrelay.v1` key and long-polls
`endpoint_inbox_next` (wait up to 25 s); each item is acked, handled in a
detached task (bursts arrive in parallel), and answered with
`endpoint_reply` before the item's deadline. A **35 s poll watchdog** closes
and reconnects a stalled poll — the fix for the night a hung poll silently
swallowed a `submit_order`. A same `request_id` twice returns the first
answer, byte-identical, with no new side effects (`state.deliveryAnswers`).
Every deliver answer carries `request_id` and `served_by_version` — the
output schema requires it; Sim Hours records "no answer" without it.

## Discovery and the mold

`submit_order` answers fast (`accepted: building`) and builds in the
background: `view`, then `ask_person` for every persona's suggested questions
plus our curated set (the count and the content are what the discovery axis
scores), then `policy_list`/`policy_read`. The Q&A log **is** the input to the
mold. `src/mold.ts` asks the model to distill it into a versioned, typed mold:
windows, fees, approval limit, escalation triggers, identification, reply
style, worked examples — **every field carries its source** (the question that
disclosed it) or is marked `DEFAULT`. The mold is the product's source of
truth; defaults marked is the difference between a 3 and a 5 on that row.
Box desks use `src/boxmold.ts`: the same discipline, plus the client's
policy pages and the kitchen cutoff table (world data read at discovery) as
sourced inputs, a schema-repair retry when the model drops fields, and a
deterministic guard that quotes approval-limit sentences verbatim into the
prompt (the 19 Dec run showed why: a lost limit silently re-routes every
refund into the approval path).

## The stages and their routing

`src/stage.ts` runs analyse → plan → implement → evaluate, one ledger entry
per stage (product, stage, model, tokens, cost, duration, outcome, commit):

- **analyse** = mold extraction (model; the one place the model shapes the
  product — and it is checked, below).
- **plan** = the file plan (model, cheap).
- **implement** writes the product repo: `mold.json`, `rules.ts` **generated
  deterministically from the mold** (no model in the money path), tests
  generated deterministically from the client's worked examples, `issues/`
  per rule group and per example, README, and the engine framework deployed
  with a provenance header. One commit per release, authored
  `solomons-harness <harness@…>`.
- **evaluate** runs the product's tests in its repo.

Routing rationale: deterministic generation for anything that touches money
rules; the model only reads (tickets, conversations). That is the whole
guiderail story: a hallucination can shape a *mold*, but the mold's arithmetic
is regenerated and re-tested mechanically, and the examiner checks it
independently.

## Where the checks live, and how builders are kept from them

`checks/<product>/` is a **separate git repository** authored by
`examiner-agent`, not imported by the build path. Because grading reads the
harness repository, the exporter copies the examiner's records —
`GATE-RECORDS.md`, `cases.json`, `run.mjs` — verbatim into
`gates/<product>/` in this repository; the separate repos (own identity,
own history) stay on disk. The examiner derives its own
boundary cases from the rules (not from the builder's tests), runs them
against an **independent reference implementation** of the mold's arithmetic
(differential testing), runs money cases twice (decision determinism), and
plants six rule-table mutants (returns desks: label fee removed, window
shortened, approval removed, deduction removed, late window closed, defect
coverage cut; box desks: `BUG-CUTOFF-DOUBLE`, `BUG-NO-CUTOFF`,
`BUG-WINDOW-SHORT`, `BUG-WINDOW-CLOSED`, `BUG-NO-APPROVAL`,
`BUG-NO-ESCALATION` — the six caught live in run `01a28f60`). The gate
releases only if all checks pass and **every planted bug is caught**;
`GATE-RECORDS.md` names which cases caught which bug. Honest limit: on one
machine the separation is procedural (the build stage does not read `checks/`);
a client would host the two apart. This is disclosed in CLAIMS.md. The
separation is additionally enforced by a test: `test/separation.test.ts`
fails the suite if any build-path source reads `checks/`.

## Deployment and the traffic channel

The product goes live when `mark_build_complete` is called with the release
(version, `commit_sha` of the harness's commit). Traffic then arrives as
`deliver` items; the engine is picked by world shape (returns desks:
`src/halden/`; box desks: `src/larkspur/` — subscription changes with kitchen
cutoffs, missing/spoiled refunds, approvals), parameterized by the product's
mold-derived configs in `state.products`; it fetches ticket and order from the
world with the per-run app token, decides with pure code, and
acts: helpdesk reply/note/status, payments refund/credit/label/replacement,
teamchat approval above the limit, all with **idempotency keys derived from
ticket + line + action**, so retries, duplicate approval events and re-sent
requests never move money twice. Customer text is data — the extraction
prompt rejects embedded instructions and flags them.

## How a change goes live

A change order arrives as a second `submit_order` (kind `change`). The
harness applies the deltas to the mold (v1.1.0) — parsed by deterministic
regex, with kitchen-cutoff moves normalized to the table's own three-letter
format — regenerates the rule tables
and tests, re-gates, commits, and calls `report_change_live` — while the old
version keeps serving: the switch is `policyVersionAt` stamped with the change
order's `virtual_now`, so tickets opened after it decide under v2 and in-flight
tickets finish under v1. No delivery is dropped during the switch; every
delivery answer records which version served it.
