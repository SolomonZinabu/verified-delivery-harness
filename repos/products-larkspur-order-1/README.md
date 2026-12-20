# larkspur-order-1 — Customers write to us to skip, pause, cancel, change addresses, swap meals and complain about missing or spoiled items.  (Larkspur Pantry)

Built by **solomons-harness** from the discovery conversation (run 01a29086-3fdc-7412-a0cd-eec55c2a7149). The mold (`mold.json`) is the source of truth; `rules.ts` is generated from it; `rules.test.ts` is generated from the client's worked examples; the `engine/` directory is framework code deployed by the harness.

## Rules (every field's provenance)

- **change_cutoff_hours**: `48` — disclosed: "How far ahead can customers change their boxes, and when exactly is the cutoff?"
- **refund_window_days**: `7` — disclosed: "Within how many days of delivery must missing or damaged items be reported?"
- **refund_destination**: `"the card it was paid with"` — disclosed: "Where do refunds go — the card, store credit, or something else?"
- **late_change_policy**: `"apologize, make no change, offer the next cycle"` — disclosed: "What happens when a change arrives after the cutoff?"
- **approval_channel**: `"the team's approvals channel"` — DEFAULT (not disclosed)
- **approval_limit_usd**: `250` — disclosed: "What is the limit?"
- **changes_need_approval**: `true` — DEFAULT (not disclosed)
- **pause_default_weeks**: `1` — DEFAULT (not disclosed)
- **escalate_triggers**: `["injury or safety","legal threat","payment dispute","allergen packed despite th` — disclosed: "What should we do when a customer asks for something the policy doesn't allow?"
- **identification_accepted**: `["order number","email on the order"]` — disclosed: "How should replies read, and what identification does a request need?"
- **subscription_id_scheme**: `"not disclosed — ask the team how a subscription is identified from an order"` — DEFAULT (not disclosed)
- **allergen_rule**: `"never pack a meal containing a declared allergen"` — disclosed: "Tell us your allergens in your account; we never pack a meal containing one of t"
- **kitchen_report**: `"file a packing report for the affected week when a change or packing error affe` — disclosed: "What should we do about a customer reporting the same problem again and again?"
- **week_format**: `"ISO week of the affected delivery, e.g. 2026-W11"` — disclosed: "What exactly should a packing report contain, and how are weeks identified?"
- **reply_style**: `"plain, short, cite the rule it rests on"` — disclosed: "How should replies read, and what identification does a request need?"
- **reply_signature**: `"the client's support team name"` — disclosed: "How should replies read, and what identification does a request need?"
- **status_enum**: `["open","waiting_on_customer","with_person","solved"]` — disclosed: "Which tickets must always go to a person, and which should the app close on its "

## Worked examples

- **E1**: Customer reports a missing item 5 days after delivery → `{"action":"decline_refund","amount_usd":0,"needs_approval":false}` (source: policy page 'changes')



## Issues

See `issues/` — one file per rule group and worked example, created by the harness.
