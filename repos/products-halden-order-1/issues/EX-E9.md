# EX-E9: Worked example E9

kit part refund

Given: {"delivery_date":"2023-01-01","days_since_delivery":15,"price_paid_usd":100,"condition":"new","intent":"return","extra":"kit part"}
Expected: {"kind":"refund","amount_usd":100,"needs_approval":false}
Source: R12 Kits. A returned kit part is refunded at kit price × part list price ÷ the sum of the kit's list prices.

(Created by solomons-harness from the discovery conversation in run 01a28aa3-591b-76a2-ab66-dfa16659d3c5; ledgered under stage:implement.)
