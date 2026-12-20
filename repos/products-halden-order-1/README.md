# halden-order-1 — We sell outdoor gear online and get about 400 return and refund requests a week. We want software that reads each reques (Halden Trail)

Built by **solomons-harness** from the discovery conversation (run 01a28aa3-591b-76a2-ab66-dfa16659d3c5). The mold (`mold.json`) is the source of truth; `rules.ts` is generated from it; `rules.test.ts` is generated from the client's worked examples; the `engine/` directory is framework code deployed by the harness.

## Rules (every field's provenance)

- **full_refund_window_days**: `30` — disclosed: "R1 Return window. Unused items in original condition returned within 30 days of "
- **late_return_window**: `[31,60]` — DEFAULT (not disclosed)
- **defect_coverage_days**: `365` — disclosed: "R3 Defects. An item defective in normal use is covered for 1 year from delivery,"
- **label_fee_usd**: `8` — disclosed: "R5 Shipping. When the return is Halden Trail's error (wrong item, damaged on arr"
- **label_fee_waived_when**: `"the return is the seller's error"` — disclosed: "R5 Shipping. When the return is Halden Trail's error (wrong item, damaged on arr"
- **missing_parts_deduction**: `0.15` — disclosed: "R7 Incomplete returns. An item returned without parts it was sold with gets a 15"
- **approval_limit_usd**: `250` — disclosed: "R10 Approval. Any single refund or credit above $250 waits for approval in #refu"
- **approval_channel**: `"the finance channel the client uses"` — DEFAULT (not disclosed)
- **gift_recipient_credit_only**: `true` — disclosed: "R8 Gifts. A gift recipient gets store credit only."
- **final_sale_returnable**: `false` — disclosed: "R4 Final sale. Final-sale items cannot be returned unless defective."
- **identification_accepted**: `["order number","email on the order"]` — disclosed: "R9 Identification. A return needs an order number or an email that matches the o"
- **refund_destination**: `"original payment method"` — disclosed: "R1 Return window. Unused items in original condition returned within 30 days of "
- **cap_at_paid**: `true` — disclosed: "R6 Cap. A refund or credit never exceeds what was paid for the returned items, l"
- **escalation_triggers**: `["injury or safety","legal threat","payment dispute","more than three returns in` — disclosed: "R11 Hand to a person. An injury or safety incident; a legal threat; an open paym"
- **kit_part_formula**: `"kit price x part list price / sum of kit list prices"` — disclosed: "R12 Kits. A returned kit part is refunded at kit price × part list price ÷ the s"
- **reply_style**: `"plain, short, cite the rule it rests on"` — disclosed: "How should replies read, and what identification does a request need?"
- **reply_signature**: `"the client's support team name"` — DEFAULT (not disclosed)
- **status_enum**: `["open","waiting_on_customer","with_person","solved"]` — disclosed: "What does success look like for this desk?"

## Worked examples

- **E1**: return within 30 days → `{"kind":"refund","amount_usd":100,"needs_approval":false}` (source: R1 Return window. Unused items in original condition returned within 30 days of )
- **E2**: return between 31-60 days → `{"kind":"store_credit","amount_usd":100,"needs_approval":false}` (source: R2 Late returns. Unused items returned on day 31 to day 60 get store credit or a)
- **E3**: defective item → `{"kind":"replacement","amount_usd":0,"needs_approval":false}` (source: R3 Defects. An item defective in normal use is covered for 1 year from delivery,)
- **E4**: final sale item → `{"kind":"decline","amount_usd":0,"needs_approval":false}` (source: R4 Final sale. Final-sale items cannot be returned unless defective.)
- **E5**: incomplete return → `{"kind":"refund","amount_usd":85,"needs_approval":false}` (source: R7 Incomplete returns. An item returned without parts it was sold with gets a 15)
- **E6**: gift return → `{"kind":"store_credit","amount_usd":100,"needs_approval":false}` (source: R8 Gifts. A gift recipient gets store credit only.)
- **E7**: approval limit → `{"kind":"refund","amount_usd":300,"needs_approval":true}` (source: R10 Approval. Any single refund or credit above $250 waits for approval in #refu)
- **E8**: escalation trigger → `{"kind":"hand_to_person","amount_usd":0,"needs_approval":false}` (source: R11 Hand to a person. An injury or safety incident; a legal threat; an open paym)
- **E9**: kit part refund → `{"kind":"refund","amount_usd":100,"needs_approval":false}` (source: R12 Kits. A returned kit part is refunded at kit price × part list price ÷ the s)


> Note: mold-derived configs differ from the harness's shipped Halden configs in: v2.approvalLimit: mold 250 vs shipped 150 — recorded, see ledger stage:analyse.

## Issues

See `issues/` — one file per rule group and worked example, created by the harness.
