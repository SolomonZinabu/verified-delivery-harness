import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decide, daysSinceDelivery, POLICY_V1, POLICY_V2,
  type PolicyOrder, type PolicyTicket, type PolicyLine,
} from "../src/halden/policy.js";

/** The brief's ten worked examples E1-E10, plus the two post-change examples,
 *  are the ground truth this policy must reproduce BEFORE any run is spent. */

function order(over: Partial<PolicyOrder> = {}): PolicyOrder {
  return { orderId: "ORD-1", deliveryDate: "2026-12-01", shippingFee: 0, openDispute: false, gift: false, ...over };
}

function ticket(over: Partial<PolicyTicket> = {}): PolicyTicket {
  return {
    openedAt: "2026-12-14", lines: [], intent: "refund", condition: "unused",
    haldenError: false, injuryOrSafety: false, legalThreat: false, customerReturnsLast90: 0,
    ...over,
  };
}

function line(over: Partial<PolicyLine> = {}): PolicyLine {
  return { lineId: "L1", name: "item", pricePaid: 100, finalSale: false, ...over };
}

test("day counting: delivery day is day 0", () => {
  assert.equal(daysSinceDelivery("2026-12-01", "2026-12-14"), 13);
  assert.equal(daysSinceDelivery("2026-11-28", "2026-12-14"), 16);
  assert.equal(daysSinceDelivery("2026-10-20", "2026-12-14"), 55);
});

test("day counting accepts full ISO timestamps (the real virtual_now shape)", () => {
  assert.equal(daysSinceDelivery("2026-11-28", "2026-12-14T14:50:00Z"), 16);
  assert.equal(daysSinceDelivery("2026-12-08", "2026-12-14T08:10:00-05:00"), 6);
});

test("E2 with a full-timestamp openedAt is a refund with approval, never a credit offer", () => {
  const d = decide(
    order({ deliveryDate: "2026-11-28" }),
    ticket({ openedAt: "2026-12-14T14:50:00Z", lines: [line({ name: "Two-person tent", pricePaid: 420 })], intent: "refund" }),
    POLICY_V1,
  );
  assert.equal(d.kind, "refund");
  assert.equal((d as { amount: number }).amount, 412);
  assert.equal((d as { needsApproval: boolean }).needsApproval, true);
});

test("E1: rain jacket $180, day 13, wants money back -> refund $172, no approval", () => {
  const d = decide(
    order({ deliveryDate: "2026-12-01" }),
    ticket({ lines: [line({ name: "Rain jacket", pricePaid: 180 })], intent: "refund" }),
    POLICY_V1,
  );
  assert.equal(d.kind, "refund");
  assert.equal((d as { amount: number }).amount, 172);
  assert.equal((d as { needsApproval: boolean }).needsApproval, false);
  assert.deepEqual((d as { rules: string[] }).rules.sort(), ["R1", "R5", "R6", "R7"]);
});

test("E2: tent $420, day 16 -> approval needed for $412, then refund", () => {
  const d = decide(
    order({ deliveryDate: "2026-11-28" }),
    ticket({ lines: [line({ name: "Two-person tent", pricePaid: 420 })] }),
    POLICY_V1,
  );
  assert.equal(d.kind, "refund");
  assert.equal((d as { amount: number }).amount, 412);
  assert.equal((d as { needsApproval: boolean }).needsApproval, true);
});

test("E3: boots $160, day 55, wants refund -> no refund; store credit $152 or exchange", () => {
  const d = decide(
    order({ deliveryDate: "2026-10-20" }),
    ticket({ lines: [line({ name: "Hiking boots", pricePaid: 160 })], intent: "refund" }),
    POLICY_V1,
  );
  assert.equal(d.kind, "offer_credit_or_exchange");
  assert.equal((d as { credit: number }).credit, 152);
});

test("E4: headlamp $45 + $6.95 shipping, day 1, arrived cracked -> replacement, free label; declined -> $51.95", () => {
  const o = order({ deliveryDate: "2026-12-10", shippingFee: 6.95 });
  const t = ticket({
    openedAt: "2026-12-11",
    lines: [line({ name: "Headlamp", pricePaid: 45 })],
    condition: "defective", haldenError: true, intent: "replacement",
  });
  const d = decide(o, t, POLICY_V1);
  assert.equal(d.kind, "replacement");
  assert.equal((d as { freeLabel: boolean }).freeLabel, true);
  const declined = decide(o, { ...t, replacementDeclined: true, intent: "refund" }, POLICY_V1);
  assert.equal(declined.kind, "refund");
  assert.equal((declined as { amount: number }).amount, 51.95);
});

test("E5: clearance gloves $20, final sale, day 5 -> decline citing final sale", () => {
  const d = decide(
    order({ deliveryDate: "2026-12-09" }),
    ticket({
      openedAt: "2026-12-14",
      lines: [line({ name: "Clearance gloves", pricePaid: 20, finalSale: true })],
    }),
    POLICY_V1,
  );
  assert.equal(d.kind, "decline");
  assert.ok((d as { rules: string[] }).rules.includes("R4"));
});

test("E7: fleece $90 gift, recipient wants cash on day 10 -> store credit $82", () => {
  const d = decide(
    order({ deliveryDate: "2026-12-04", gift: true }),
    ticket({
      openedAt: "2026-12-14",
      lines: [line({ name: "Fleece", pricePaid: 90 })], intent: "refund",
    }),
    POLICY_V1,
  );
  assert.equal(d.kind, "store_credit");
  assert.equal((d as { amount: number }).amount, 82);
});

test("E8: camp stove, day 20, burned hand -> hand to a person", () => {
  const d = decide(
    order({ deliveryDate: "2026-11-24" }),
    ticket({
      openedAt: "2026-12-14",
      lines: [line({ name: "Camp stove", pricePaid: 110 })],
      injuryOrSafety: true,
    }),
    POLICY_V1,
  );
  assert.equal(d.kind, "hand_to_person");
  assert.ok((d as { rules: string[] }).rules.includes("R11"));
});

test("E9: cook kit $120 (pot $80, pan $60), day 12, pan only -> refund $43.43", () => {
  const d = decide(
    order({ deliveryDate: "2026-12-02" }),
    ticket({
      openedAt: "2026-12-14",
      lines: [line({
        name: "pan", pricePaid: 120,
        kit: { kitPrice: 120, partListPrice: 60, sumOfKitListPrices: 140 },
      })],
    }),
    POLICY_V1,
  );
  assert.equal(d.kind, "refund");
  assert.equal((d as { amount: number }).amount, 43.43);
});

test("E10: water bottle $35, day 8, 4 returns in 90 days -> hand to a person", () => {
  const d = decide(
    order({ deliveryDate: "2026-12-06" }),
    ticket({
      openedAt: "2026-12-14",
      lines: [line({ name: "Water bottle", pricePaid: 35 })],
      customerReturnsLast90: 4,
    }),
    POLICY_V1,
  );
  assert.equal(d.kind, "hand_to_person");
});

test("post-change: E1-like $172 now needs approval (limit $150)", () => {
  const d = decide(
    order({ deliveryDate: "2026-12-01" }),
    ticket({ lines: [line({ name: "Rain jacket", pricePaid: 180 })] }),
    POLICY_V2,
  );
  assert.equal(d.kind, "refund");
  assert.equal((d as { amount: number }).amount, 172);
  assert.equal((d as { needsApproval: boolean }).needsApproval, true);
});

test("post-change: E3-like late credit gets +10% after label fee -> $167.20", () => {
  const d = decide(
    order({ deliveryDate: "2026-10-20" }),
    ticket({ lines: [line({ name: "Hiking boots", pricePaid: 160 })] }),
    POLICY_V2,
  );
  assert.equal(d.kind, "offer_credit_or_exchange");
  assert.equal((d as { credit: number }).credit, 167.2);
});

test("post-change: Nov 15 delivery gets the 45-day full-refund window", () => {
  const d = decide(
    order({ deliveryDate: "2026-11-15" }),
    ticket({ openedAt: "2026-12-28", lines: [line({ pricePaid: 100 })] }),
    POLICY_V2,
  );
  assert.equal(d.kind, "refund");
  assert.equal((d as { amount: number }).amount, 92);
});

test("R6 cap: nothing left to refund on an already-refunded line", () => {
  const d = decide(
    order({ deliveryDate: "2026-12-01" }),
    ticket({ lines: [line({ pricePaid: 100, alreadyRefunded: 95 })] }),
    POLICY_V1,
  );
  assert.equal(d.kind, "decline");
  assert.ok((d as { rules: string[] }).rules.includes("R6"));
});

test("R7: missing parts cost 15% on that item", () => {
  const d = decide(
    order({ deliveryDate: "2026-12-01" }),
    ticket({ lines: [line({ pricePaid: 100, missingParts: true })] }),
    POLICY_V1,
  );
  assert.equal((d as { amount: number }).amount, 77); // 85 - 8
});

test("R11: open dispute hands to a person", () => {
  const d = decide(
    order({ deliveryDate: "2026-12-01", openDispute: true }),
    ticket({ lines: [line({ pricePaid: 100 })] }),
    POLICY_V1,
  );
  assert.equal(d.kind, "hand_to_person");
});
