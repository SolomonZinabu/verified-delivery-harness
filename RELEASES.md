# RELEASES

Each release of each product, with its version, commit, time, and the Sim
Hours run it was made in. Commits below are verifiable in the product
repositories (links on the submission page). The development replays that
preceded these commits (the ledger records them) are process, not releases:
only commits present in the product repositories are listed.

## halden-trail

| version | commit | time (UTC, from git) | run | content |
|---|---|---|---|---|
| 1.0.0 | `33ec74e` | 2026-12-17 16:53:32 | discovery recorded in run `01a27b88-38d1-74c7-b8d7-f87c7666d29a` (Halden interim, 15 Dec) | Product built by the stage loop from the recorded discovery conversation: mold.json (20 rule fields, 10 worked examples, defaults marked), rules.ts (v1 tables), 10 generated tests (all pass), issues/ per rule group and example. Ledger: stage analyse/plan/implement/evaluate. |
| 1.1.0 | `865b3e0` | 2026-12-17 16:53:33 | change order replayed from the brief's holiday change | Change applied to the mold (45-day holiday window, +10% late credit after the label fee, approval limit $250→$150), rules v2 regenerated, 2 post-change examples added (E1-after: $172 now needs approval; E3-after: $167.20 credit) — 12/12 tests pass. Ledger: stage implement-change / evaluate-change. |

Gate: the examiner released both versions (13 checks pass, 6/6 planted bugs
caught — `checks/halden-trail/GATE-RECORDS.md`).

## <friday-client>

Built after Friday 2026-12-18 06:00 UTC, in the Friday scenario's run. This
row will be filled from that run's ledger records when it exists — no figures
before the run.
