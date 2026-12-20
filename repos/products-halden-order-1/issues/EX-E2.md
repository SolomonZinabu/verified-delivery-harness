# EX-E2: Worked example E2

return between 31-60 days

Given: {"delivery_date":"2023-01-01","days_since_delivery":45,"price_paid_usd":100,"condition":"new","intent":"return","extra":""}
Expected: {"kind":"store_credit","amount_usd":100,"needs_approval":false}
Source: R2 Late returns. Unused items returned on day 31 to day 60 get store credit or an exchange, not a refund.

(Created by solomons-harness from the discovery conversation in run 01a28aa3-591b-76a2-ab66-dfa16659d3c5; ledgered under stage:implement.)
