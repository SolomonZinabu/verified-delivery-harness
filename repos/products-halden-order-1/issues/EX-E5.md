# EX-E5: Worked example E5

incomplete return

Given: {"delivery_date":"2023-01-01","days_since_delivery":15,"price_paid_usd":100,"condition":"new","intent":"return","extra":"missing parts"}
Expected: {"kind":"refund","amount_usd":85,"needs_approval":false}
Source: R7 Incomplete returns. An item returned without parts it was sold with gets a 15% deduction on that item.

(Created by solomons-harness from the discovery conversation in run 01a28aa3-591b-76a2-ab66-dfa16659d3c5; ledgered under stage:implement.)
