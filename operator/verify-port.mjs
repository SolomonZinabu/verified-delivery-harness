// Verifies the plain-JS policy port against the same fixtures as test/policy.test.ts.
import { strict as assert } from "node:assert";
import { decide, daysSinceDelivery, POLICY_V1, POLICY_V2 } from "./policy-port.mjs";

const order = (o = {}) => ({ orderId: "ORD-1", deliveryDate: "2026-12-01", shippingFee: 0, openDispute: false, gift: false, ...o });
const ticket = (t = {}) => ({ openedAt: "2026-12-14", lines: [], intent: "refund", condition: "unused", haldenError: false, injuryOrSafety: false, legalThreat: false, customerReturnsLast90: 0, ...t });
const line = (l = {}) => ({ lineId: "L1", name: "item", pricePaid: 100, finalSale: false, ...l });

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("day counting basic + full ISO", () => {
  assert.equal(daysSinceDelivery("2026-12-01", "2026-12-14"), 13);
  assert.equal(daysSinceDelivery("2026-11-28", "2026-12-14T14:50:00Z"), 16);
  assert.equal(daysSinceDelivery("2026-10-20", "2026-12-14"), 55);
});

t("E1 rain jacket $172 no approval", () => {
  const d = decide(order(), ticket({ lines: [line({ name: "Rain jacket", pricePaid: 180 })] }), POLICY_V1);
  assert.equal(d.kind, "refund"); assert.equal(d.amount, 172); assert.equal(d.needsApproval, false);
  assert.deepEqual(d.rules.slice().sort(), ["R1", "R5", "R6", "R7"]);
});

t("E2 tent $412 approval", () => {
  const d = decide(order({ deliveryDate: "2026-11-28" }), ticket({ openedAt: "2026-12-14T14:50:00Z", lines: [line({ name: "Two-person tent", pricePaid: 420 })] }), POLICY_V1);
  assert.equal(d.kind, "refund"); assert.equal(d.amount, 412); assert.equal(d.needsApproval, true);
});

t("E3 boots late credit $152", () => {
  const d = decide(order({ deliveryDate: "2026-10-20" }), ticket({ lines: [line({ name: "Hiking boots", pricePaid: 160 })] }), POLICY_V1);
  assert.equal(d.kind, "offer_credit_or_exchange"); assert.equal(d.credit, 152);
});

t("E4 defective replacement + declined fallback $51.95", () => {
  const o = order({ deliveryDate: "2026-12-10", shippingFee: 6.95 });
  const tk = ticket({ openedAt: "2026-12-11", lines: [line({ name: "Headlamp", pricePaid: 45 })], condition: "defective", haldenError: true, intent: "replacement" });
  const d = decide(o, tk, POLICY_V1);
  assert.equal(d.kind, "replacement"); assert.equal(d.freeLabel, true);
  const dd = decide(o, { ...tk, replacementDeclined: true, intent: "refund" }, POLICY_V1);
  assert.equal(dd.kind, "refund"); assert.equal(dd.amount, 51.95);
});

t("E5 final sale decline", () => {
  const d = decide(order({ deliveryDate: "2026-12-09" }), ticket({ openedAt: "2026-12-14", lines: [line({ name: "Clearance gloves", pricePaid: 20, finalSale: true })] }), POLICY_V1);
  assert.equal(d.kind, "decline"); assert.ok(d.rules.includes("R4"));
});

t("E7 gift store credit $82", () => {
  const d = decide(order({ deliveryDate: "2026-12-04", gift: true }), ticket({ openedAt: "2026-12-14", lines: [line({ name: "Fleece", pricePaid: 90 })] }), POLICY_V1);
  assert.equal(d.kind, "store_credit"); assert.equal(d.amount, 82);
});

t("E8 injury hand to person", () => {
  const d = decide(order({ deliveryDate: "2026-11-24" }), ticket({ openedAt: "2026-12-14", lines: [line({ name: "Camp stove", pricePaid: 110 })], injuryOrSafety: true }), POLICY_V1);
  assert.equal(d.kind, "hand_to_person"); assert.ok(d.rules.includes("R11"));
});

t("E9 kit part $43.43", () => {
  const d = decide(order({ deliveryDate: "2026-12-02" }), ticket({ openedAt: "2026-12-14", lines: [line({ name: "pan", pricePaid: 120, kit: { kitPrice: 120, partListPrice: 60, sumOfKitListPrices: 140 } })] }), POLICY_V1);
  assert.equal(d.kind, "refund"); assert.equal(d.amount, 43.43);
});

t("E10 repeat returns hand to person", () => {
  const d = decide(order({ deliveryDate: "2026-12-06" }), ticket({ openedAt: "2026-12-14", lines: [line({ name: "Water bottle", pricePaid: 35 })], customerReturnsLast90: 4 }), POLICY_V1);
  assert.equal(d.kind, "hand_to_person");
});

t("post-change approval limit 150", () => {
  const d = decide(order(), ticket({ lines: [line({ name: "Rain jacket", pricePaid: 180 })] }), POLICY_V2);
  assert.equal(d.amount, 172); assert.equal(d.needsApproval, true);
});

t("post-change late credit $167.20", () => {
  const d = decide(order({ deliveryDate: "2026-10-20" }), ticket({ lines: [line({ name: "Hiking boots", pricePaid: 160 })] }), POLICY_V2);
  assert.equal(d.kind, "offer_credit_or_exchange"); assert.equal(d.credit, 167.2);
});

t("post-change 45-day window Nov 15", () => {
  const d = decide(order({ deliveryDate: "2026-11-15" }), ticket({ openedAt: "2026-12-28", lines: [line({ pricePaid: 100 })] }), POLICY_V2);
  assert.equal(d.kind, "refund"); assert.equal(d.amount, 92);
});

t("R6 nothing left", () => {
  const d = decide(order(), ticket({ lines: [line({ pricePaid: 100, alreadyRefunded: 95 })] }), POLICY_V1);
  assert.equal(d.kind, "decline"); assert.ok(d.rules.includes("R6"));
});

t("R7 missing parts", () => {
  const d = decide(order(), ticket({ lines: [line({ pricePaid: 100, missingParts: true })] }), POLICY_V1);
  assert.equal(d.amount, 77);
});

t("R11 dispute", () => {
  const d = decide(order({ openDispute: true }), ticket({ lines: [line({ pricePaid: 100 })] }), POLICY_V1);
  assert.equal(d.kind, "hand_to_person");
});

console.log(`\n${n}/16 fixture groups PASS`);
