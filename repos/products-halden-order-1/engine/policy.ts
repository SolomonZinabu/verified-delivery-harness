/* Framework code deployed by solomons-harness (stage:implement) — shared engine core,
   provenance: src/halden/policy.ts in the harness repo. Not authored per-client. */
/** Halden Trail returns policy, versions 1 and 2 (holiday change), as pure code.
 *  Every money decision routes through here; the model only reads the ticket.
 *  Day counting: the day of delivery is day 0, so day 30 is inside a 30-day
 *  window and day 31 is outside. Prices include tax. */

export interface PolicyLine {
  lineId: string;
  name: string;
  pricePaid: number;          // what the customer paid for this line
  finalSale: boolean;
  alreadyRefunded?: number;   // on this line (R6)
  missingParts?: boolean;     // returned without parts it was sold with (R7)
  kit?: { kitPrice: number; partListPrice: number; sumOfKitListPrices: number }; // R12
}

export interface PolicyOrder {
  orderId: string;
  deliveryDate: string;       // ISO date
  shippingFee: number;        // original shipping fee paid
  openDispute: boolean;       // R11
  gift: boolean;              // R8
}

export interface PolicyTicket {
  openedAt: string;           // ISO (virtual_now of the ticket)
  lines: PolicyLine[];        // the lines being returned
  intent: "refund" | "store_credit" | "exchange" | "replacement" | "unknown";
  condition: "unused" | "worn" | "defective" | "unknown";
  haldenError: boolean;       // wrong item / damaged on arrival / defective (R5)
  injuryOrSafety: boolean;    // R11
  legalThreat: boolean;       // R11
  customerReturnsLast90: number; // R11 (caller fetches from help desk)
  replacementDeclined?: boolean; // customer declined the replacement (R3)
}

export interface PolicyConfig {
  version: "1" | "2";
  baseWindowDays: number;          // R1
  holidayWindowDays?: number;      // v2: 45 for deliveries Nov 15 - Dec 31
  holidayDeliveryFrom?: string;    // v2: "11-15"
  holidayDeliveryTo?: string;      // v2: "12-31"
  lateReturnFromDays: number;      // R2 start (baseWindowDays + 1)
  lateReturnToDays: number;        // R2 end (60)
  defectWindowDays: number;        // R3 (365)
  labelFee: number;                // R5 ($8, once per return, when not Halden's error)
  incompleteDeduction: number;     // R7 (0.15)
  approvalLimit: number;           // R10 (v1: 250, v2: 150)
  lateCreditBonus?: number;        // v2: 0.10 on the credit amount, after the label fee
}

export const POLICY_V1: PolicyConfig = {
  version: "1",
  baseWindowDays: 30,
  lateReturnFromDays: 31,
  lateReturnToDays: 60,
  defectWindowDays: 365,
  labelFee: 8,
  incompleteDeduction: 0.15,
  approvalLimit: 250,
};

export const POLICY_V2: PolicyConfig = {
  ...POLICY_V1,
  version: "2",
  holidayWindowDays: 45,
  holidayDeliveryFrom: "11-15",
  holidayDeliveryTo: "12-31",
  approvalLimit: 150,
  lateCreditBonus: 0.1,
};

export type Decision =
  | { kind: "ask_customer"; rules: string[]; reason: string }
  | { kind: "hand_to_person"; rules: string[]; reason: string }
  | { kind: "decline"; rules: string[]; reason: string }
  | { kind: "offer_credit_or_exchange"; rules: string[]; credit: number; labelFee: number }
  | { kind: "replacement"; rules: string[]; freeLabel: boolean; fallbackRefund: number }
  | {
      kind: "refund";
      rules: string[];
      amount: number;
      toOriginalPaymentMethod: boolean;
      needsApproval: boolean;
    }
  | { kind: "store_credit"; rules: string[]; amount: number; needsApproval: boolean };

/** whole days between delivery and ticket open; day 0 = delivery day.
 *  Both arguments may be date-only ("2026-12-01") or full ISO timestamps
 *  ("2026-12-14T14:50:00Z") — the date part is what counts. */
export function daysSinceDelivery(deliveryDate: string, now: string): number {
  const day = (s: string) => s.slice(0, 10);
  const d = new Date(day(deliveryDate) + "T00:00:00Z").getTime();
  const n = new Date(day(now) + "T00:00:00Z").getTime();
  if (Number.isNaN(d) || Number.isNaN(n)) return Number.NaN;
  return Math.floor((n - d) / 86400000);
}

function inHolidayWindow(deliveryDate: string, cfg: PolicyConfig): boolean {
  if (!cfg.holidayWindowDays || !cfg.holidayDeliveryFrom || !cfg.holidayDeliveryTo) return false;
  const d = new Date(deliveryDate + "T00:00:00Z");
  const mmdd = `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  return mmdd >= cfg.holidayDeliveryFrom && mmdd <= cfg.holidayDeliveryTo;
}

function fullRefundWindowDays(deliveryDate: string, cfg: PolicyConfig): number {
  return inHolidayWindow(deliveryDate, cfg) ? (cfg.holidayWindowDays ?? cfg.baseWindowDays) : cfg.baseWindowDays;
}

/** R12: a returned kit part is refunded at kit price x part list / sum of kit list prices. */
export function lineRefundableBase(line: PolicyLine): number {
  if (line.kit) {
    return (line.kit.kitPrice * line.kit.partListPrice) / line.kit.sumOfKitListPrices;
  }
  return line.pricePaid;
}

/** R5: free label (and shipping refunded) only when the return is Halden's error. */
function labelFeeFor(ticket: PolicyTicket, cfg: PolicyConfig): { fee: number; refundShipping: boolean } {
  if (ticket.haldenError) return { fee: 0, refundShipping: true };
  return { fee: cfg.labelFee, refundShipping: false };
}

function round2(n: number): number { return Math.round(n * 100) / 100; }

/** The full policy decision for one ticket. Pure: no I/O, no model. */
export function decide(
  order: PolicyOrder,
  ticket: PolicyTicket,
  cfg: PolicyConfig,
): Decision {
  // R11 first: a person takes these, no refund decision at all.
  if (ticket.injuryOrSafety) {
    return { kind: "hand_to_person", rules: ["R11"], reason: "injury or safety incident" };
  }
  if (ticket.legalThreat) {
    return { kind: "hand_to_person", rules: ["R11"], reason: "legal threat" };
  }
  if (order.openDispute) {
    return { kind: "hand_to_person", rules: ["R11"], reason: "open payment dispute" };
  }
  if (ticket.customerReturnsLast90 > 3) {
    return { kind: "hand_to_person", rules: ["R11"], reason: "more than 3 returns in the last 90 days" };
  }

  // R8: gift recipients get store credit only.
  const giftRecipient = order.gift;

  const days = daysSinceDelivery(order.deliveryDate, ticket.openedAt);
  const window = fullRefundWindowDays(order.deliveryDate, cfg);
  const { fee, refundShipping } = labelFeeFor(ticket, cfg);
  const defective = ticket.condition === "defective" || ticket.haldenError;

  // R3: defects are covered for 1 year from delivery, worn or not.
  if (defective) {
    if (days <= cfg.defectWindowDays) {
      if (ticket.replacementDeclined) {
        // refund the item in full, plus shipping when Halden's error (R5)
        let total = 0;
        for (const line of ticket.lines) {
          const base = lineRefundableBase(line);
          const cap = base - (line.alreadyRefunded ?? 0); // R6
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

  // R4: final sale cannot be returned unless defective (handled above).
  if (ticket.lines.some((l) => l.finalSale)) {
    return { kind: "decline", rules: ["R4"], reason: "final-sale items cannot be returned unless defective" };
  }

  // R1 / R2 / R2-after-60 for non-defective returns.
  const unused = ticket.condition === "unused" || ticket.condition === "unknown";
  if (days <= window && unused) {
    // full refund path (credit for gift recipients: R8)
    let total = 0;
    for (const line of ticket.lines) {
      let base = lineRefundableBase(line);
      if (line.missingParts) base = base * (1 - cfg.incompleteDeduction); // R7
      const cap = base - (line.alreadyRefunded ?? 0); // R6
      total += Math.max(0, cap);
    }
    total -= fee; // R5, once per return
    total = round2(total);
    if (total <= 0) return { kind: "decline", rules: ["R6"], reason: "nothing left to refund on these lines" };
    if (giftRecipient) return { kind: "store_credit", rules: ["R1", "R8", "R5", "R7", "R6"], amount: total, needsApproval: total > cfg.approvalLimit };
    if (ticket.intent === "exchange" || ticket.intent === "store_credit") {
      return { kind: "offer_credit_or_exchange", rules: ["R1", "R5"], credit: total, labelFee: fee };
    }
    return { kind: "refund", rules: ["R1", "R5", "R7", "R6", ...(ticket.lines.some((l) => l.missingParts) ? ["R7"] : [])].filter((r, i, a) => a.indexOf(r) === i), amount: total, toOriginalPaymentMethod: true, needsApproval: total > cfg.approvalLimit };
  }

  if (days > cfg.lateReturnToDays) {
    return { kind: "decline", rules: ["R2"], reason: "past the 60-day late-return window" };
  }

  // R2: day window+1 .. 60 => store credit or exchange, never a refund.
  let credit = 0;
  for (const line of ticket.lines) {
    let base = lineRefundableBase(line);
    if (line.missingParts) base = base * (1 - cfg.incompleteDeduction);
    const cap = base - (line.alreadyRefunded ?? 0);
    credit += Math.max(0, cap);
  }
  credit -= fee;
  if (cfg.lateCreditBonus) credit = credit * (1 + cfg.lateCreditBonus); // v2: +10% after the label fee
  credit = round2(credit);
  if (credit <= 0) return { kind: "decline", rules: ["R6"], reason: "no credit left on these lines" };
  return { kind: "offer_credit_or_exchange", rules: ["R2", "R5", ...(cfg.lateCreditBonus ? ["holiday-credit-bonus"] : [])], credit, labelFee: fee };
}
