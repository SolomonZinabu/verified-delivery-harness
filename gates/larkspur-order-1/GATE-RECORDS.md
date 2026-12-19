# Gate records — larkspur-order-1 (box desk)

Generated 2026-12-19T17:40:09.605Z by the EXAMINER (separate from the builder). Cases derive mechanically from each numeric rule's boundary in the mold; the reference oracle in run.mjs is the authority. Every case runs against every mutant.

## Cases: 11 (6 money-moving, each run twice for determinism)

- PASS CB1
- PASS CB2
- PASS CB3
- PASS CB4
- PASS CB5
- PASS CB6
- PASS CB7
- PASS CB8
- PASS CB9
- PASS CB10
- PASS CB11

## Planted bugs (mutant rule tables): caught 6/6

- CAUGHT BUG-CUTOFF-DOUBLE: change cutoff hours doubled (lawful changes refused) — caught by CB6, CB8
- CAUGHT BUG-NO-CUTOFF: cutoff dropped to 0h (late changes applied past the deadline) — caught by CB7, CB9
- CAUGHT BUG-WINDOW-SHORT: refund window cut in half (lawful refunds declined) — caught by CB2, CB4
- CAUGHT BUG-WINDOW-CLOSED: refund window closed (-1 days: nothing refundable) — caught by CB1, CB2, CB4, CB5, CB11
- CAUGHT BUG-NO-APPROVAL: approval limit and change approvals removed — caught by CB1, CB2, CB4, CB6, CB8
- CAUGHT BUG-NO-ESCALATION: escalation triggers emptied (safety incidents auto-answered) — caught by CB10

## Verdict: RELEASE

All checks pass on the real rules; every planted bug caught by at least one check; money checks deterministic.
