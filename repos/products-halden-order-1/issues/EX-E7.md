# EX-E7: Worked example E7

approval limit

Given: {"delivery_date":"2023-01-01","days_since_delivery":15,"price_paid_usd":300,"condition":"new","intent":"return","extra":""}
Expected: {"kind":"refund","amount_usd":300,"needs_approval":true}
Source: R10 Approval. Any single refund or credit above $250 waits for approval in #refund-approvals. $250 exactly does not.

(Created by solomons-harness from the discovery conversation in run 01a28aa3-591b-76a2-ab66-dfa16659d3c5; ledgered under stage:implement.)
