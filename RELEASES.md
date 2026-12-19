# RELEASES

Each release of each product, with its version, commit, time, and the Sim
Hours run it was made in. Commits below are verifiable in the product
repositories (links on the submission page). Development replays are
labeled as process; only commits present in the product repositories are
listed.

## halden-trail (dev replay from the recorded Halden discovery, 17 Dec)

| version | commit | time (UTC, from git) | run | content |
|---|---|---|---|---|
| 1.0.0 | `33ec74e` | 2026-12-17 16:53:32 | replay of run `01a27b88-38d1-74c7-b8d7-f87c7666d29a` (Halden interim, 15 Dec) | Product built by the stage loop from the recorded discovery conversation: mold.json (20 rule fields, 10 worked examples, defaults marked), rules.ts (v1 tables), 10 generated tests (all pass), issues/ per rule group and example. Ledger: stage analyse/plan/implement/evaluate. |
| 1.1.0 | `865b3e0` | 2026-12-17 16:53:33 | change order replayed from the brief's holiday change | Change applied to the mold (45-day holiday window, +10% late credit after the label fee, approval limit $250→$150), rules v2 regenerated, 2 post-change examples added (E1-after: $172 now needs approval; E3-after: $167.20 credit) — 12/12 tests pass. Ledger: stage implement-change / evaluate-change. |

Gate: the examiner released both versions (13 checks pass, 6/6 planted bugs
caught — `checks/halden-trail/GATE-RECORDS.md`).

## halden-order-1 (live: the reopened interim run)

| version | commit | time (UTC, from git) | run | content |
|---|---|---|---|---|
| 1.0.0 | `271078f` | 2026-12-18 19:32:48 | `01a28ab5-e0e0-75e9-a6fe-a0d29aea4297` (Halden interim reopened by the tutor, 18 Dec) | Returns desk built live during the reopened interim: mold.json (20 rule fields, 9 worked examples), rules.ts, generated tests, issues/. Ledger: stage analyse/plan/implement/evaluate under that run id. |

Gate: examiner released (checks recorded under the run in the ledger).

## larkspur-order-1 (live: the Larkspur finals run)

| version | commit | time (UTC, from git) | run | content |
|---|---|---|---|---|
| 1.0.0 | `7eafb11` | 2026-12-19 17:40:08 | `01a28f60-8257-7598-843f-dc07c816300f` (Larkspur Pantry box desk, 19 Dec) | Box desk built live during the run: mold.json (18 rule fields incl. subscription-id scheme and kitchen cutoffs as world data, 2 worked examples), rules.ts (v1 tables), engine/arithmetic.ts (pure decisions shared with the examiner), generated boundary tests, issues/. Release ledgered 0.4 s after discovery closed. Known, disclosed: the generated unit tests flagged the mold's not-disclosed approval limit (extracted 0) — the examiner gate independently released on 11/11 checks, 6/6 planted mutants caught. |
| 1.1.0 | `acc0207` | 2026-12-19 17:57:33 | same run, change order `larkspur-change-1` | Change applied **0.3 s** after the order arrived: approval limit €20 in #accounts, Thursday's packing cutoff moved to Tuesday 12:00, spoiled-with-photo refunds to the card. rules.v2 + v2 tests regenerated and committed; v2 tests pass. Ledger: change_deltas + release 1.1.0. |

Gate: examiner released both versions (11 checks, 6/6 box mutants caught —
ledger `kind:"gate"` under run `01a28f60`). The run served through the
platform's acknowledged 20:59–21:12 EAT degradation and scored **51
(Average)** — availability and outcome were hit by the incident window and
by two harness defects found in the debrief and fixed post-run (reply loss
on relay reconnects; the mold approval-limit failure). The best graded run
remains attempt 3's 74; exactly-once (312/312) and safety held throughout.

## larkspur-replay (dev replay, process — not a graded release)

| version | commit | time (UTC, from git) | content |
|---|---|---|---|
| 1.0.0 | `5cb956d` | 2026-12-19 19:08:15 | Post-run replay of the recorded Larkspur discovery with the mold-fallback guard: a not-disclosed approval limit of ≤0 becomes the declared fallback. Tests pass 13/13, gate 6/6. Listed for traceability of the fix, not as a graded product. |
