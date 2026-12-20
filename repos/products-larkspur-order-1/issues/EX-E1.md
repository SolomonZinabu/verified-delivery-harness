# EX-E1: Worked example E1

Customer reports a missing item 5 days after delivery

Given: {"ticket_kind":"missing_item","text":"Missing my meal","delivered_at":"2026-03-10","virtual_now":"2026-03-15","amount_usd":0,"weeks":0,"hours_before_cutoff":0}
Expected: {"action":"decline_refund","amount_usd":0,"needs_approval":false}
Source: policy page 'changes'

(Created by solomons-harness from the discovery conversation in run 01a29086-3fdc-7412-a0cd-eec55c2a7149; ledgered under stage:implement.)
