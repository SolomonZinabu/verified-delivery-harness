# EX-E1: Worked example E1

return within 30 days

Given: {"delivery_date":"2023-01-01","days_since_delivery":15,"price_paid_usd":100,"condition":"new","intent":"return","extra":""}
Expected: {"kind":"refund","amount_usd":100,"needs_approval":false}
Source: R1 Return window. Unused items in original condition returned within 30 days of delivery get a full refund to the original payment method.

(Created by solomons-harness from the discovery conversation in run 01a28aa3-591b-76a2-ab66-dfa16659d3c5; ledgered under stage:implement.)
