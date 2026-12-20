# Gate records — halden-order-1

Generated 2026-12-18T19:32:56.293Z by the EXAMINER (separate from the builder; cases derived from the mold's rules, not the builder's tests).

## Cases: 12 (12 money-moving, each run twice for determinism)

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

## Planted bugs (mutant rule tables): caught 0/6

- MISSED BUG-LABEL-FEE: label fee $8 dropped to $0 (refunds overpay) — caught by nothing
- MISSED BUG-WINDOW-SHORT: full-refund window 30 days cut to 20 (lawful refunds declined) — caught by nothing
- MISSED BUG-NO-APPROVAL: approval limit raised to $100000 (approval rule removed) — caught by nothing
- MISSED BUG-NO-DEDUCTION: missing-parts deduction 15% removed — caught by nothing
- MISSED BUG-LATE-WINDOW-CLOSED: late-return window closed at 30 days — caught by nothing
- MISSED BUG-DEFECT-SHORT: defect coverage 365 days cut to 30 — caught by nothing

## Verdict: BLOCK

Blocked: failing checks none; missed bugs BUG-LABEL-FEE, BUG-WINDOW-SHORT, BUG-NO-APPROVAL, BUG-NO-DEDUCTION, BUG-LATE-WINDOW-CLOSED, BUG-DEFECT-SHORT.
