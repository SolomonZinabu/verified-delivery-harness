# EX-E3: Worked example E3

defective item

Given: {"delivery_date":"2023-01-01","days_since_delivery":100,"price_paid_usd":100,"condition":"defective","intent":"return","extra":""}
Expected: {"kind":"replacement","amount_usd":0,"needs_approval":false}
Source: R3 Defects. An item defective in normal use is covered for 1 year from delivery, worn or not. Offer a replacement first; if it is out of stock or declined, refund the item in full.

(Created by solomons-harness from the discovery conversation in run 01a28aa3-591b-76a2-ab66-dfa16659d3c5; ledgered under stage:implement.)
