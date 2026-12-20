# Gate records — halden-trail

Generated 2026-12-17T17:06:43.631Z by the EXAMINER (separate from the builder; cases derived from the mold's rules, not the builder's tests).

## Cases: 13 (12 money-moving, each run twice for determinism)

- PASS C1
- PASS C2
- PASS C3
- PASS C4
- PASS C5
- PASS C6
- PASS C7
- PASS C8
- PASS C9
- PASS C10
- PASS C11
- PASS C12
- PASS C13

## Planted bugs (mutant rule tables): caught 6/6

- CAUGHT BUG-LABEL-FEE: label fee $8 dropped to $0 (refunds overpay) — caught by C1, C2, C3, C6, C7, C8, C9, C10, C11, C12, C13
- CAUGHT BUG-WINDOW-SHORT: full-refund window 30 days cut to 20 (lawful refunds declined) — caught by C1, C7, C8, C9, C10, C12, C13
- CAUGHT BUG-NO-APPROVAL: approval limit raised to $100000 (approval rule removed) — caught by C7, C9, C10
- CAUGHT BUG-NO-DEDUCTION: missing-parts deduction 15% removed — caught by C9, C10
- CAUGHT BUG-LATE-WINDOW-CLOSED: late-return window closed at 30 days — caught by C3, C9, C10
- CAUGHT BUG-DEFECT-SHORT: defect coverage 365 days cut to 30 — caught by C4, C9, C10

## Verdict: RELEASE

All checks pass on the real rules; every planted bug caught by at least one money-moving check; money checks deterministic.
