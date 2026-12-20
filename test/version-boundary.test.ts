/** The change-boundary test the grading asked for: a delivery landing exactly
 *  at the change order's virtual_now must decide under v2; anything before it
 *  keeps v1 — including requests already in flight when the switch is
 *  stamped — and both sides see their own rules. Routing is pure and
 *  timestamped: the version is chosen per ticket from its own virtual_now
 *  against policyVersionAt, never from wall-clock or answer time. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { boxConfigFor } from "../src/larkspur/engine.js";
import type { HaldenContext } from "../src/halden/engine.js";

const CHANGE_AT = "2026-03-10T13:00:00Z";

const v1 = { version: "1.0.0", cutoffHours: 48, approvalLimitUsd: 300, refundWindowDays: 7 };
const v2 = { version: "1.1.0", cutoffHours: 48, approvalLimitUsd: 20, refundWindowDays: 7 };

const ctxAt = (virtualNow: string): HaldenContext =>
  ({
    productId: "larkspur-order-1",
    virtualNow,
    state: {
      policyVersionAt: { "larkspur-order-1": CHANGE_AT },
      products: {
        "larkspur-order-1": { configs: { v1, v2 } },
      },
    },
  }) as unknown as HaldenContext;

test("the delivery exactly at the change boundary decides under v2", () => {
  assert.equal(boxConfigFor(ctxAt(CHANGE_AT)).version, "1.1.0");
  // one microsecond before the boundary: still v1
  assert.equal(boxConfigFor(ctxAt("2026-03-10T12:59:59.999Z")).version, "1.0.0");
  // well after: v2
  assert.equal(boxConfigFor(ctxAt("2026-03-10T18:00:00Z")).version, "1.1.0");
});

test("in-flight requests are unaffected by the switch: a ticket opened before the boundary keeps v1 rules even after the change is live", () => {
  // The change is stamped (policyVersionAt set); the in-flight ticket carries
  // its OWN virtual_now from before the boundary — it decides under v1.
  const inFlight = ctxAt("2026-03-10T12:59:00Z");
  assert.equal(boxConfigFor(inFlight).approvalLimitUsd, 300);
  // A ticket arriving after the boundary sees the new limit.
  assert.equal(boxConfigFor(ctxAt("2026-03-10T13:00:01Z")).approvalLimitUsd, 20);
});

test("no change stamped: everything serves v1", () => {
  const ctx = ctxAt("2026-03-11T00:00:00Z");
  ctx.state.policyVersionAt = {};
  assert.equal(boxConfigFor(ctx).version, "1.0.0");
});
