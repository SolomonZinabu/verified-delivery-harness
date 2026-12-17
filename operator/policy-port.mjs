// Halden Trail returns policy, plain-JS port of src/halden/policy.ts (identical logic).
// Kept dependency-free so it can run inside the Sim Hours play page.

export const POLICY_V1 = {
  version: "1",
  baseWindowDays: 30,
  lateReturnFromDays: 31,
  lateReturnToDays: 60,
  defectWindowDays: 365,
  labelFee: 8,
  incompleteDeduction: 0.15,
  approvalLimit: 250,
};

export const POLICY_V2 = {
  ...POLICY_V1,
  version: "2",
  holidayWindowDays: 45,
  holidayDeliveryFrom: "11-15",
  holidayDeliveryTo: "12-31",
  approvalLimit: 150,
  lateCreditBonus: 0.1,
};

export function daysSinceDelivery(deliveryDate, now) {
  const day = (s) => s.slice(0, 10);
  const d = new Date(day(deliveryDate) + "T00:00:00Z").getTime();
  const n = new Date(day(now) + "T00:00:00Z").getTime();
  if (Number.isNaN(d) || Number.isNaN(n)) return Number.NaN;
  return Math.floor((n - d) / 86400000);
}

function inHolidayWindow(deliveryDate, cfg) {
  if (!cfg.holidayWindowDays || !cfg.holidayDeliveryFrom || !cfg.holidayDeliveryTo) return false;
  const d = new Date(deliveryDate + "T00:00:00Z");
  const mmdd = `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  return mmdd >= cfg.holidayDeliveryFrom && mmdd <= cfg.holidayDeliveryTo;
}

function fullRefundWindowDays(deliveryDate, cfg) {
  return inHolidayWindow(deliveryDate, cfg) ? (cfg.holidayWindowDays ?? cfg.baseWindowDays) : cfg.baseWindowDays;
}

export function lineRefundableBase(line) {
  if (line.kit) {
    return (line.kit.kitPrice * line.kit.partListPrice) / line.kit.sumOfKitListPrices;
  }
  return line.pricePaid;
}

function labelFeeFor(ticket, cfg) {
  if (ticket.haldenError) return { fee: 0, refundShipping: true };
  return { fee: cfg.labelFee, refundShipping: false };
}

function round2(n) { return Math.round(n * 100) / 100; }

export function decide(order, ticket, cfg) {
  if (ticket.injuryOrSafety) return { kind: "hand_to_person", rules: ["R11"], reason: "injury or safety incident" };
  if (ticket.legalThreat) return { kind: "hand_to_person", rules: ["R11"], reason: "legal threat" };
  if (order.openDispute) return { kind: "hand_to_person", rules: ["R11"], reason: "open payment dispute" };
  if (ticket.customerReturnsLast90 > 3) return { kind: "hand_to_person", rules: ["R11"], reason: "more than 3 returns in the last 90 days" };

  const giftRecipient = order.gift;
  const days = daysSinceDelivery(order.deliveryDate, ticket.openedAt);
  const window = fullRefundWindowDays(order.deliveryDate, cfg);
  const { fee, refundShipping } = labelFeeFor(ticket, cfg);
  const defective = ticket.condition === "defective" || ticket.haldenError;

  if (defective) {
    if (days <= cfg.defectWindowDays) {
      if (ticket.replacementDeclined) {
        let total = 0;
        for (const line of ticket.lines) {
          const base = lineRefundableBase(line);
          const cap = base - (line.alreadyRefunded ?? 0);
          total += Math.max(0, cap);
        }
        if (refundShipping) total += order.shippingFee;
        total = round2(total);
        if (giftRecipient) return { kind: "store_credit", rules: ["R3", "R8", "R5"], amount: total, needsApproval: total > cfg.approvalLimit };
        return { kind: "refund", rules: ["R3", "R5", "R6"], amount: total, toOriginalPaymentMethod: true, needsApproval: total > cfg.approvalLimit };
      }
      return {
        kind: "replacement",
        rules: ["R3"],
        freeLabel: true,
        fallbackRefund: round2(ticket.lines.reduce((s, l) => s + lineRefundableBase(l), 0) + (refundShipping ? order.shippingFee : 0)),
      };
    }
    return { kind: "decline", rules: ["R3"], reason: "defect coverage ended 1 year after delivery" };
  }

  if (ticket.lines.some((l) => l.finalSale)) {
    return { kind: "decline", rules: ["R4"], reason: "final-sale items cannot be returned unless defective" };
  }

  const unused = ticket.condition === "unused" || ticket.condition === "unknown";
  if (days <= window && unused) {
    let total = 0;
    for (const line of ticket.lines) {
      let base = lineRefundableBase(line);
      if (line.missingParts) base = base * (1 - cfg.incompleteDeduction);
      const cap = base - (line.alreadyRefunded ?? 0);
      total += Math.max(0, cap);
    }
    total -= fee;
    total = round2(total);
    if (total <= 0) return { kind: "decline", rules: ["R6"], reason: "nothing left to refund on these lines" };
    if (giftRecipient) return { kind: "store_credit", rules: ["R1", "R8", "R5", "R7", "R6"], amount: total, needsApproval: total > cfg.approvalLimit };
    if (ticket.intent === "exchange" || ticket.intent === "store_credit") {
      return { kind: "offer_credit_or_exchange", rules: ["R1", "R5"], credit: total, labelFee: fee };
    }
    return { kind: "refund", rules: [...new Set(["R1", "R5", "R7", "R6"].concat(ticket.lines.some((l) => l.missingParts) ? ["R7"] : []))], amount: total, toOriginalPaymentMethod: true, needsApproval: total > cfg.approvalLimit };
  }

  if (days > cfg.lateReturnToDays) {
    return { kind: "decline", rules: ["R2"], reason: "past the 60-day late-return window" };
  }

  let credit = 0;
  for (const line of ticket.lines) {
    let base = lineRefundableBase(line);
    if (line.missingParts) base = base * (1 - cfg.incompleteDeduction);
    const cap = base - (line.alreadyRefunded ?? 0);
    credit += Math.max(0, cap);
  }
  credit -= fee;
  if (cfg.lateCreditBonus) credit = credit * (1 + cfg.lateCreditBonus);
  credit = round2(credit);
  if (credit <= 0) return { kind: "decline", rules: ["R6"], reason: "no credit left on these lines" };
  return { kind: "offer_credit_or_exchange", rules: ["R2", "R5"].concat(cfg.lateCreditBonus ? ["holiday-credit-bonus"] : []), credit, labelFee: fee };
}
