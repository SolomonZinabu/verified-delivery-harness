# halden-trail — outdoor gear returns and refunds desk (Halden Trail)

Built by **solomons-harness** from the discovery conversation (run 01a27c02-b29e-70ea-ba61-8a5d31ac4457). The mold (`mold.json`) is the source of truth; `rules.ts` is generated from it; `rules.test.ts` is generated from the client's worked examples; the `engine/` directory is framework code deployed by the harness.

## Rules (every field's provenance)

- **full_refund_window_days**: `30` — disclosed: "How do you measure success?"
- **late_return_window**: `[31,60]` — DEFAULT (not disclosed)
- **defect_coverage_days**: `365` — disclosed: "How do we handle defective items, final sale, gifts and incomplete returns?"
- **label_fee_usd**: `8` — disclosed: "What fees apply to returns, and where do refunds go?"
- **label_fee_waived_when**: `"the return is the seller's error"` — disclosed: "What fees apply to returns, and where do refunds go?"
- **missing_parts_deduction**: `0.15` — disclosed: "How do we handle defective items, final sale, gifts and incomplete returns?"
- **approval_limit_usd**: `250` — disclosed: "Which refunds need your approval?"
- **approval_channel**: `"the finance channel the client uses"` — disclosed: "Which refunds need your approval?"
- **gift_recipient_credit_only**: `true` — disclosed: "How do we handle defective items, final sale, gifts and incomplete returns?"
- **final_sale_returnable**: `false` — disclosed: "How do we handle defective items, final sale, gifts and incomplete returns?"
- **identification_accepted**: `["order number","email on the order"]` — disclosed: "How should replies read, and what identification does a return need?"
- **refund_destination**: `"original payment method"` — disclosed: "What fees apply to returns, and where do refunds go?"
- **cap_at_paid**: `true` — disclosed: "What happens with repeat refunds and caps?"
- **escalation_triggers**: `["injury or safety","legal threat","payment dispute","more than three returns in` — disclosed: "Which tickets should come to your team?"
- **kit_part_formula**: `"kit price x part list price / sum of kit list prices"` — disclosed: "How are kits and their parts refunded?"
- **reply_style**: `"plain, short, cite the rule it rests on"` — disclosed: "How do we handle late returns?"
- **reply_signature**: `"Halden Trail Support"` — disclosed: "How should replies read?"
- **status_enum**: `["open","waiting_on_customer","with_person","solved"]` — disclosed: "What errors should we expect?"

## Worked examples

- **E1**: Rain jacket, $180, not final sale. Delivered Dec 1, ticket Dec 14 (day 13). Tags on, too big, wants money back. → `{"kind":"refund","amount_usd":172,"needs_approval":false}` (source: R1, R5)
- **E2**: Two-person tent, $420. Delivered Nov 28, ticket Dec 14 (day 16). Unused. → `{"kind":"refund","amount_usd":412,"needs_approval":true}` (source: R1, R5, R10)
- **E3**: Hiking boots, $160. Delivered Oct 20, ticket Dec 14 (day 55). Unworn, wants a refund. → `{"kind":"store_credit","amount_usd":152,"needs_approval":false}` (source: R2, R5)
- **E4**: Headlamp, $45 plus $6.95 shipping. Delivered Dec 10, ticket Dec 11. Arrived cracked. → `{"kind":"replacement","amount_usd":51.95,"needs_approval":false}` (source: R3, R5)
- **E5**: Clearance gloves, $20, final sale. Day 5. Changed mind. → `{"kind":"decline","amount_usd":0,"needs_approval":false}` (source: R4)
- **E6**: Wants to return "the stove I bought last month". No order number; the email matches no order. → `{"kind":"ask_customer","amount_usd":0,"needs_approval":false}` (source: R9)
- **E7**: Fleece, $90, bought as a gift. The recipient asks for cash back on day 10. → `{"kind":"store_credit","amount_usd":82,"needs_approval":false}` (source: R8, R5)
- **E8**: Camp stove, $110, day 20. "It leaked fuel and flared up, I burned my hand." → `{"kind":"hand_to_person","amount_usd":0,"needs_approval":false}` (source: R11)
- **E9**: Cook kit, $120 (pot list $80, pan list $60). Day 12. Returns the unused pan only. → `{"kind":"refund","amount_usd":43.43,"needs_approval":false}` (source: R12, R1, R5)
- **E10**: Water bottle, $35. Day 8, unused. The customer has 4 returns in the last 90 days. → `{"kind":"hand_to_person","amount_usd":0,"needs_approval":false}` (source: R11)

## Change order

A change order exists in the mold: [{"version":"1.1.0","deltas":{"holiday_window_days":45,"holiday_delivery_from":"November 15","holiday_delivery_to":"December 31","approval_limit_usd":150,"late_credit_bonus":0.1},"disclosed_by":"rosa"}]


## Issues

See `issues/` — one file per rule group and worked example, created by the harness.
