# RESULTS

Generated 2026-12-20T00:04:10.808Z by `src/results.ts` from
`data/ledger.jsonl` (append-only; nothing hand-typed). Re-run after any run.

## Cost and time per stage and per delivery

Model calls: **147**, total cost **$0.1038**,
total tokens **329865**.

Cost per delivery served: **$0.000003** over 1776 delivered requests —
serving reads only (the 61 model calls without a stage purpose: ticket/conversation reads
during deliveries, $0.004925; replies sent: 1874; per-request records in `deliveries/`).
Build-stage calls (mold, plan, examiner, repairs) are in the purpose table below, not in this figure.

By purpose (stage/model role):

| purpose | calls | tokens | cost | mean latency |
|---|---|---|---|---|
| mold | 30 | 154311 | $0.0459 | 15286 ms |
| examiner | 12 | 41453 | $0.0179 | 16621 ms |
| mold-repair | 4 | 39716 | $0.0114 | 21504 ms |
| mold-schema-repair | 13 | 35835 | $0.0102 | 10148 ms |
| plan | 24 | 18407 | $0.007303 | 4087 ms |
| other | 61 | 22427 | $0.004925 | 1757 ms |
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
| larkspur-order-1 | analyse | mold extracted | 6811 ms |
| larkspur-order-1 | plan | plan skipped (model unavailable; using default plan) | 3814 ms |
| larkspur-order-1 | implement | implemented | 202 ms |
| larkspur-order-1 | evaluate | tests pass | 207 ms |
| larkspur-replay | analyse | failed | 7092 ms |
| larkspur-replay | analyse | mold extracted | 17168 ms |
| larkspur-replay | plan | planned | 3151 ms |
| larkspur-replay | implement | implemented | 233 ms |
| larkspur-replay | evaluate | tests fail | 240 ms |
| larkspur-replay | analyse | mold extracted | 7263 ms |
| larkspur-replay | plan | planned | 2802 ms |
| larkspur-replay | implement | implemented | 204 ms |
| larkspur-replay | evaluate | tests pass | 219 ms |
| larkspur-order-1 | analyse | mold extracted | 16277 ms |
| larkspur-order-1 | plan | plan skipped (model unavailable; using default plan) | 3315 ms |
| larkspur-order-1 | implement | implemented | 269 ms |
| larkspur-order-1 | evaluate | tests pass | 324 ms |
| halden-order-1 | analyse | mold extracted | 17057 ms |
| halden-order-1 | plan | planned | 3706 ms |
| halden-order-1 | implement | implemented | 278 ms |
| halden-order-1 | evaluate | tests fail | 352 ms |
| larkspur-replay | analyse | mold extracted | 35830 ms |
| larkspur-replay | plan | planned | 8275 ms |
| larkspur-replay | implement | implemented | 156 ms |
| larkspur-replay | evaluate | tests pass | 263 ms |
| larkspur-replay | analyse | mold extracted | 42546 ms |
| larkspur-replay | plan | planned | 9555 ms |
| larkspur-replay | implement | implemented | 142 ms |
| larkspur-replay | evaluate | tests pass | 210 ms |
| larkspur-order-1 | analyse | mold extracted | 24764 ms |
| larkspur-order-1 | plan | plan skipped (model unavailable; using default plan) | 4980 ms |
| larkspur-order-1 | implement | implemented | 342 ms |
| larkspur-order-1 | evaluate | tests fail | 710 ms |
| larkspur-replay | analyse | mold extracted | 15957 ms |
| larkspur-replay | plan | plan skipped (model unavailable; using default plan) | 6223 ms |
| larkspur-replay | implement | implemented | 259 ms |
| larkspur-replay | evaluate | tests pass | 258 ms |
| larkspur-replay | analyse | failed | 22446 ms |
| larkspur-replay | analyse | failed | 539 ms |
| larkspur-replay | analyse | failed | 581 ms |
| larkspur-replay | analyse | mold extracted | 20934 ms |
| larkspur-replay | plan | plan skipped (model unavailable; using default plan) | 3270 ms |
| larkspur-replay | implement | implemented | 301 ms |
| larkspur-replay | evaluate | tests fail | 294 ms |
| larkspur-replay | analyse | mold extracted | 19892 ms |
| larkspur-replay | plan | planned | 4190 ms |
| larkspur-replay | implement | implemented | 185 ms |
| larkspur-replay | evaluate | tests pass | 235 ms |
| larkspur-order-1 | analyse | mold extracted | 14533 ms |
| larkspur-order-1 | plan | planned | 3178 ms |
| larkspur-order-1 | implement | implemented | 176 ms |
| larkspur-order-1 | evaluate | tests pass | 211 ms |
| larkspur-replay | analyse | mold extracted | 12277 ms |
| larkspur-replay | plan | planned | 2640 ms |
| larkspur-replay | implement | implemented | 203 ms |
| larkspur-replay | evaluate | tests pass | 259 ms |
| larkspur-order-1 | analyse | mold extracted | 17309 ms |
| larkspur-order-1 | plan | plan skipped (model unavailable; using default plan) | 3225 ms |
| larkspur-order-1 | implement | implemented | 220 ms |
| larkspur-order-1 | evaluate | tests pass | 288 ms |
| larkspur-replay | analyse | mold extracted | 15561 ms |
| larkspur-replay | plan | plan skipped (model unavailable; using default plan) | 3476 ms |
| larkspur-replay | implement | implemented | 232 ms |
| larkspur-replay | evaluate | tests pass | 254 ms |
| larkspur-order-1 | analyse | mold extracted | 14377 ms |
| larkspur-order-1 | plan | planned | 3303 ms |
| larkspur-order-1 | implement | implemented | 162 ms |
| larkspur-order-1 | evaluate | tests pass | 237 ms |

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
- larkspur-order-1 1.0.0 @ 2b2f121 (2026-12-18T16:46:12.121Z)
- larkspur-replay 1.0.0 @ ce80407 (2026-12-18T17:08:54.641Z)
- larkspur-order-1 1.0.0 @ d712644 (2026-12-18T17:38:53.448Z)
- larkspur-order-1 1.1.0 @ 499676f (2026-12-18T18:43:03.146Z)
- larkspur-replay 1.0.0 @ 9a3338d (2026-12-19T07:39:22.511Z)
- larkspur-replay 1.0.0 @ 4e97144 (2026-12-19T07:53:29.714Z)
- larkspur-order-1 1.1.0 @ acc0207 (2026-12-19T17:57:33.844Z)
- larkspur-replay 1.0.0 @ 5cb956d (2026-12-19T19:08:16.307Z)
- larkspur-replay 1.0.0 @ 4fee871 (2026-12-19T19:24:47.365Z)
- larkspur-order-1 1.0.0 @ cd788bf (2026-12-19T20:15:52.632Z)
- larkspur-order-1 1.1.0 @ 7cd762c (2026-12-19T20:32:38.866Z)
- larkspur-replay 1.0.0 @ b8426ac (2026-12-19T21:12:17.855Z)
- larkspur-order-1 1.0.0 @ 986ad57 (2026-12-19T21:47:22.526Z)
- larkspur-replay 1.0.0 @ 857089f (2026-12-19T22:42:35.566Z)
- larkspur-order-1 1.0.0 @ d390dbd (2026-12-19T22:58:32.962Z)
- larkspur-order-1 1.1.0 @ c74900f (2026-12-19T23:15:34.469Z)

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
| larkspur-order-1 | block | 12 checks | caught 0/6 planted bugs |
| larkspur-replay | release | 11 checks | caught 6/6 planted bugs |
| larkspur-replay | release | 11 checks | caught 6/6 planted bugs |
| larkspur-order-1 | release | 11 checks | caught 6/6 planted bugs |
| halden-order-1 | block | 12 checks | caught 0/6 planted bugs |
| larkspur-replay | release | 11 checks | caught 6/6 planted bugs |
| larkspur-replay | release | 11 checks | caught 6/6 planted bugs |
| larkspur-order-1 | release | 11 checks | caught 6/6 planted bugs |
| larkspur-replay | release | 11 checks | caught 6/6 planted bugs |
| larkspur-replay | release | 11 checks | caught 6/6 planted bugs |
| larkspur-replay | release | 11 checks | caught 6/6 planted bugs |
| larkspur-order-1 | release | 11 checks | caught 6/6 planted bugs |
| larkspur-replay | release | 11 checks | caught 6/6 planted bugs |
| larkspur-order-1 | release | 11 checks | caught 6/6 planted bugs |
| larkspur-replay | release | 11 checks | caught 6/6 planted bugs |
| larkspur-order-1 | release | 11 checks | caught 6/6 planted bugs |
