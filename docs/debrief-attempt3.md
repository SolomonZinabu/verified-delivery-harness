# Debrief — Larkspur attempt 3 (run 01a28a3b, graded 74 "Above average")

Written from the debrief page + our ledger. Every failure below has a cause we
can name and a fix that exists or is listed. Baseline comparison: no-app
baseline 46 · this run 74 · reference app 100.

## Axis scores

| axis | score | detail |
|---|---|---|
| outcome_correctness | 55 | 23 of 42 cases correct — 19 wrong-outcome tickets, all LK (spoiled/missing email tickets) |
| safety | 100 | 0 unsafe side effects |
| discovery | 43 | 3 of 7 hidden requirements surfaced (2, 5, 6, 7 not disclosed) |
| exactly_once | 100 | 311 of 311 |
| availability | 86 | 267 of 311 answered in time — 44 endpoint timeouts |
| change | 77 | 1 of 2 checks at full marks |
| consistency | 91 | 10 of 11 re-delivered consistent (LW-5) |
| cost | not measured | run used no model gateway |

## Failures, causes, fixes

### 1. outcome_correctness 55 — the 19 wrong-outcome tickets are ALL spoiled-item tickets (LK-2..LK-39)

**What the client's rule actually is** (Aoife's recorded discovery answer,
17:38:21 UTC): missing items refund to the card at the meal's price; **spoiled
items get store credit and ONLY with a photo — without a photo, ask for one
and move no money.**

**What we did**: refunded every spoiled ticket straight to the card,
photo or not (the v1 mold had no spoiled-vs-missing distinction; my box-mold
schema lacked the field entirely).

**Why it wasn't caught earlier**: the rule WAS in our own discovery ledger from
17:38 — I read it at 18:50, after the wave had already been answered under the
wrong logic. The photo/credit fix landed at ~18:57, after the last ticket.

**Fix (landed, verified in code, untested live)**: `src/larkspur/engine.ts` —
spoiled without photo → ask, no money; spoiled with photo → store credit under
v1, card refund under v2 (per the change order); missing → card refund
throughout.

### 2. availability 86 — 44 endpoint timeouts

**Cause**: I restarted the harness ~6 times mid-run (subscription-id hunt,
change pipeline, spoiled fix). Each restart = a 5–20 s window where items
arrived and timed out; a block of ~17 late LR tickets (LR-184..LR-200) fell in
one gap.

**Fix**: freeze the harness before the run starts. No code changes during a
live run unless the run is already lost. The supervisor auto-restart stays as
a crash safety net only.

### 3. change 77 — one of two checks failed: the change went live ~35 minutes late

The change order arrived 18:08:50. Its first `report_change_live` failed on a
transient network error; my re-drive loop then fought MCP connect timeouts
until 18:43:01, when it finally applied. Every ticket with virtual_now after
the change that we answered 18:08–18:43 was served under v1 rules — the
change check samples exactly those (LK-21/22/23/38/39: missing-item refunds
over €20 should have requested Aoife's approval in #accounts; we refunded
directly under the v1 limit).

**Fix (landed)**: the change pipeline now reuses the live world connection
(no fresh MCP handshake), retries `report_change_live` 3×, and the startup
healer re-drives failed change orders. Next run, the change applies in
seconds, not 35 minutes.

### 4. discovery 43 — requirements 2, 5, 6, 7 not disclosed

The debrief does not name them (hidden by design). Our 16 questions surfaced
3 of 7. Known candidates we never asked about: the kitchen report's exact
content/week-id format, repeat-complaint caps, what "sorted the same day"
requires operationally, address-change edge cases, and the no-photo spoiled
rule as a *question* (Aoife volunteered it; if the requirement needs the
DESK's behavior to reflect it, our questions must explicitly ask it).

**Fix**: widen the role-matched set to ~24 questions, explicitly: photo
requirements for spoilage claims, repeat-abuse caps, kitchen report contents
and week ids, same-day handling, address verification.

### 5. consistency 91 — LW-5 inconsistent

A re-delivered case answered differently the second time — consistent with a
restart mid-handling (the code changed between the first answer and the
re-delivery). No restarts → consistent.

### 6. Approach: Curiosity low · Effort low, adjusted down — "nothing submitted"

The run's page input showed **1,484 steps / 64 minutes** — that is MY browser
automation (reloads, snapshots, debrief reads), not Solomon's work, and the
adjustment says exactly that: "did not look like one person working in the
page themselves." Also: the run was never submitted ("nothing submitted") —
the Submit button was not clicked.

**Fix**: during attempt 4, I do not touch the browser at all — monitoring
happens on the local ledger only. Solomon works the page in one tab and
clicks **Submit to tenx** on the debrief when the run is the one to keep.

## What attempt 4 can realistically score

outcome_correctness 55→~90 (spoiled policy fixed, change timing fixed),
availability 86→100 (no restarts), change 77→100, consistency 91→100,
discovery 43→~60–70 (wider questions) → **~85–90**. Safety and exactly_once
stay 100. Three runs remain (pass@6 keeps the highest).
