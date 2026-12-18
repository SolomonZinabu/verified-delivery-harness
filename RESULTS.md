# RESULTS

Generated 2026-12-18T10:59:40.148Z by `src/results.ts` from
`data/ledger.jsonl` (append-only; nothing hand-typed). Re-run after any run.

## Cost and time per stage and per delivery

Model calls: **98**, total cost **$0.0728**,
total tokens **226776**.

Cost per delivery served: **$0.000050** over 98 delivered requests —
serving reads only (the 61 model calls without a stage purpose: ticket/conversation reads
during deliveries, $0.004925; replies sent: 112; per-request records in `deliveries/`).
Build-stage calls (mold, plan, examiner, repairs) are in the purpose table below, not in this figure.

By purpose (stage/model role):

| purpose | calls | tokens | cost | mean latency |
|---|---|---|---|---|
| mold | 12 | 102166 | $0.0312 | 21893 ms |
| examiner | 10 | 38215 | $0.0166 | 18502 ms |
| mold-repair | 4 | 39716 | $0.0114 | 21504 ms |
| other | 61 | 22427 | $0.004925 | 1757 ms |
| plan | 8 | 6536 | $0.002608 | 3625 ms |
| probe-mold | 1 | 8104 | $0.002492 | 21900 ms |
| tests | 1 | 5990 | $0.002239 | 18108 ms |
| probe-tests | 1 | 3622 | $0.001365 | 14064 ms |

Stage runs (duration of each stage as ledgered):

| product | stage | outcome | duration |
|---|---|---|---|
| halden-trail | analyse | failed | 327 ms |
| halden-trail | analyse | failed | 16934 ms |
| halden-trail | analyse | failed | 36593 ms |
| halden-trail | analyse | mold extracted | 43078 ms |
| halden-trail | plan | plan skipped (model unavailable; using default plan) | 3468 ms |
| halden-trail | implement | implemented | 18519 ms |
| halden-trail | evaluate | tests pass | 457 ms |
| halden-trail | analyse | mold extracted | 46636 ms |
| halden-trail | plan | planned | 3524 ms |
| halden-trail | implement | failed | 12 ms |
| halden-trail | analyse | failed | 51964 ms |
| halden-trail | analyse | failed | 52771 ms |
| halden-trail | analyse | mold extracted | 19199 ms |
| halden-trail | plan | planned | 3446 ms |
| halden-trail | implement | implemented | 1817 ms |
| halden-trail | evaluate | tests fail | 2547 ms |
| halden-trail | analyse | mold extracted | 14820 ms |
| halden-trail | plan | plan skipped (model unavailable; using default plan) | 3479 ms |
| halden-trail | implement | failed | 12 ms |
| halden-trail | analyse | mold extracted | 18067 ms |
| halden-trail | plan | planned | 3301 ms |
| halden-trail | implement | implemented | 1009 ms |
| halden-trail | evaluate | tests fail | 1682 ms |
| halden-trail | analyse | mold extracted | 14339 ms |
| halden-trail | plan | plan skipped (model unavailable; using default plan) | 3437 ms |
| halden-trail | implement | implemented | 888 ms |
| halden-trail | evaluate | tests fail | 1642 ms |
| halden-trail | analyse | mold extracted | 18386 ms |
| halden-trail | plan | planned | 4954 ms |
| halden-trail | implement | implemented | 1229 ms |
| halden-trail | evaluate | tests pass | 1489 ms |
| halden-trail | analyse | mold extracted | 16071 ms |
| halden-trail | plan | planned | 3422 ms |
| halden-trail | implement | implemented | 535 ms |
| halden-trail | evaluate | tests pass | 509 ms |
| halden-trail | evaluate-change | tests pass | — |
| halden-trail | implement-change | change v1.1.0 applied (tests pass), commit 865b3e0 | — |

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
| request_id added to every deliver answer (run 2, 15 Dec) | Sim Hours records "no answer" without it — run 2 answered 49 times but availability scored 2 | contract check passed 9/9 rules after the fix; every answer in `deliveries/` carries request_id |
| 35 s poll watchdog + reconnect (run 3, 15 Dec) | a silently-hung poll swallowed a submit_order and lost the run | no relay drop since; drops and reconnects ledgered as warn events (one at 22:24 UTC 15 Dec, recovered in 5 s) |
| deterministic test generation from worked examples (17 Dec) | model-written tests asserted a wrong API shape | product tests went 1/1 smoke → 12/12 examples, repeatable |
| examiner reference oracle (17 Dec) | model-invented case expectations (e.g. $110 refunds on $100 items) were wrong by construction | checks now compare engine vs independent reference; 13/13 pass, 6/6 planted bugs caught |

## Releases recorded in the ledger (tests passing)

- halden-trail 1.0.0 @ 8b18dbf (2026-12-17T14:22:56.289Z)
- halden-trail 1.0.0 @ e06d0e6 (2026-12-17T16:52:29.705Z)
- halden-trail 1.0.0 @ 33ec74e (2026-12-17T16:53:33.612Z)
- halden-trail 1.1.0 @ 865b3e0 (2026-12-17T16:53:34.329Z)

## Gates

| product | verdict | checks | planted bugs caught |
|---|---|---|---|
| halden-trail | error | 0 checks | caught 0/0 planted bugs |
| halden-trail | error | 32 checks | caught 0/0 planted bugs |
| halden-trail | error | 30 checks | caught 0/0 planted bugs |
| halden-trail | error | 0 checks | caught 0/0 planted bugs |
| halden-trail | block | 12 checks | caught 6/6 planted bugs |
| halden-trail | block | 14 checks | caught 6/6 planted bugs |
| halden-trail | block | 13 checks | caught 6/6 planted bugs |
| halden-trail | block | 12 checks | caught 0/6 planted bugs |
| halden-trail | release | 15 checks | caught 6/6 planted bugs |
| halden-trail | release | 13 checks | caught 6/6 planted bugs |
