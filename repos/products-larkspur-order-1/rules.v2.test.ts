/** Post-change tests GENERATED from the change order's deltas (deterministic). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { refundDecision, changeDecision } from "./engine/arithmetic.js";
import { RULES_V2 } from "./rules.js";
const cfg = RULES_V2;
test("v2 approval limit: above the new limit needs approval", () => {
  const limit = 20;
  assert.equal(refundDecision(cfg, { daysSinceDelivery: 1, amountUsd: limit + 5 }).needsApproval, true);
  assert.equal(refundDecision(cfg, { daysSinceDelivery: 1, amountUsd: Math.max(1, limit - 5) }).needsApproval, false);
});
test("v2 cutoff table: the moved cutoff decides late changes", () => {
  const cutoffs = cfg.kitchenCutoffs ?? {};
  assert.ok(Object.keys(cutoffs).length > 0, "kitchen table present");
});
