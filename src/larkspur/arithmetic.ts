import type { BoxConfig } from "../boxmold.js";

/** Pure box-desk arithmetic — the money path. No model, no world, no state:
 *  the engine, the product's generated tests, and the examiner's reference
 *  oracle all call THESE functions, so a rule-table bug cannot hide.
 *
 *  Time is UTC. The kitchen table is Europe/Dublin; in the run's March weeks
 *  that offset is 0 (DST starts end of March), so UTC is exact here. */

export interface RefundCase {
  daysSinceDelivery: number;
  amountUsd: number;
}
export interface RefundOutcome {
  action: "refund" | "decline_refund";
  amountUsd: number;
  needsApproval: boolean;
  rules: string[];
}
export function refundDecision(cfg: BoxConfig, c: RefundCase): RefundOutcome {
  if (c.daysSinceDelivery > cfg.refundWindowDays) {
    return {
      action: "decline_refund", amountUsd: 0, needsApproval: false,
      rules: [`refund window ${cfg.refundWindowDays} days`],
    };
  }
  return {
    action: "refund", amountUsd: c.amountUsd,
    needsApproval: c.amountUsd > cfg.approvalLimitUsd,
    rules: [`refund within ${cfg.refundWindowDays} days to ${cfg.refundDestination}`],
  };
}

export interface ChangeCase {
  hoursBeforeCutoff: number;
}
export interface ChangeOutcome {
  action: "apply_change" | "refuse_late_change";
  needsApproval: boolean;
  rules: string[];
}
export function changeDecision(cfg: BoxConfig, c: ChangeCase): ChangeOutcome {
  if (c.hoursBeforeCutoff < cfg.cutoffHours) {
    return {
      action: "refuse_late_change", needsApproval: false,
      rules: [`cutoff ${cfg.cutoffHours}h before delivery; late: ${cfg.lateChangePolicy}`],
    };
  }
  return {
    action: "apply_change",
    needsApproval: cfg.changesNeedApproval,
    rules: [`changes up to ${cfg.cutoffHours}h before delivery`],
  };
}

/** Whole days from a to b (both ISO datetimes); negative if b before a. */
export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(b) - Date.parse(a);
  return Math.floor(ms / 86400000);
}

/** Hours from now to the cutoff datetime; negative if the cutoff has passed. */
export function hoursBefore(virtualNow: string, cutoffIso: string): number {
  return (Date.parse(cutoffIso) - Date.parse(virtualNow)) / 3600000;
}

const DAY_IDX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** The next delivery date (YYYY-MM-DD) on/after virtualNow for a weekday
 *  delivery like "thu". Today counts as the next delivery: if today is the
 *  delivery day its cutoff (days back) has already passed, and the change
 *  decision must refuse — not silently slide to next week. */
export function nextDeliveryDate(virtualNow: string, deliveryDay: string): string {
  const now = new Date(Date.parse(virtualNow));
  const target = DAY_IDX[deliveryDay.slice(0, 3).toLowerCase()];
  if (target === undefined) throw new Error(`unknown delivery day: ${deliveryDay}`);
  const add = (target - now.getUTCDay() + 7) % 7;
  const d = new Date(now.getTime() + add * 86400000);
  return d.toISOString().slice(0, 10);
}

/** Cutoff datetime for a delivery, from the kitchen table
 *  ({deliveryDay: "cutoffDay HH:MM"}). Returns ISO; the caller compares
 *  virtualNow against it with hoursBefore. */
export function cutoffDateFor(deliveryDate: string, cutoffSpec: string): string {
  const m = /^([a-z]{3})\s+(\d{1,2}):(\d{2})$/i.exec(cutoffSpec.trim());
  if (!m) throw new Error(`bad cutoff spec: ${cutoffSpec}`);
  const cday = DAY_IDX[m[1].toLowerCase()];
  if (cday === undefined) throw new Error(`bad cutoff day: ${cutoffSpec}`);
  const d = new Date(Date.parse(deliveryDate + "T00:00:00Z"));
  let back = (d.getUTCDay() - cday + 7) % 7;
  if (back === 0) back = 7; // same weekday as delivery: a full week back is the normal gap
  const cutoff = new Date(d.getTime() - back * 86400000);
  cutoff.setUTCHours(Number(m[2]), Number(m[3]), 0, 0);
  return cutoff.toISOString();
}

/** ISO week like "2026-W11" — the kitchen report's week id (mold week_format). */
export function isoWeek(dateIso: string): string {
  const d = new Date(Date.parse(dateIso));
  const day = d.getUTCDay() || 7; // Mon=1..Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - day); // Thursday of this ISO week
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** "two weeks" / "3 weeks" / "for a week" -> weeks; fallback = cfg default. */
export function pauseWeeks(text: string, cfg: BoxConfig): { weeks: number; explicit: boolean } {
  const t = text.toLowerCase();
  const words: Record<string, number> = { one: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const m = /(\d+|one|two|three|four|five|six|a)\s*(?:week|wk|weeks)/.exec(t);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : words[m[1]];
    if (n > 0 && n <= 26) return { weeks: n, explicit: true };
  }
  return { weeks: cfg.pauseDefaultWeeks, explicit: false };
}

/** Escalation: any trigger keyword in the customer text (safety incidents and
 *  allergen breaches go to a person no matter how routine the desk is). */
export function escalates(text: string, triggers: string[]): string | null {
  const t = text.toLowerCase();
  for (const tr of triggers) {
    const key = tr.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    if (key.length && key.every((w) => t.includes(w))) return tr;
  }
  return null;
}

/** "12.50 please" / "$12.50" / "€12,50" / "3 x 12.50" -> minor units; null if none.
 *  Anchored so ids and counts never match: "LKO-1. 12.50" must find the
 *  price, not the 1; "2 meals missing" must find nothing.
 *  "N x PRICE" (three meals missing, 3 x 12.50) is the TOTAL owed. */
export function amountMinorFromText(text: string): number | null {
  // European decimal commas only ("12,50"); a prose comma ("missing, 12.50")
  // must survive — the quantity forms must still see the price in-sentence.
  const t = text.replace(/(\d),(?=\d)/g, "$1.");
  // Quantity x unit price = the total owed: "3 x 12.50" / "three meals
  // missing, 12.50 each" / "two of the three meals, 12.50 each". A "N meals
  // a week, X each" phrase describes the PLAN, not the claim — excluded.
  const QTY = String.raw`\d{1,2}|one|two|three|four|five|six`;
  const PRICE = String.raw`\d+(?:\.\d{1,2})?`;
  const forms = [
    new RegExp(String.raw`(?<![\w.-])(${QTY})\s*[x×]\s*(${PRICE})(?![\w-])`, "i"),
    new RegExp(String.raw`(?<![\w.-])(${QTY})\s+(?:of|from|out of)\s+(?:the\s+|my\s+|our\s+)?(?:\w+\s+)?meals?\b[^.]{0,120}?(${PRICE})\s*(?:each|apiece|per meal)\b`, "i"),
    new RegExp(String.raw`(?<![\w.-])(${QTY})\s+meals?\b(?![^.]{0,20}(?:a|per|every)\s+week)[^.]{0,80}?(${PRICE})\s*(?:each|apiece|per meal)\b`, "i"),
  ];
  for (const re of forms) {
    const mx = re.exec(t);
    if (!mx) continue;
    const qtyRaw = mx[1].toLowerCase();
    const qty = /^\d+$/.test(qtyRaw) ? Number(qtyRaw) : ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 } as Record<string, number>)[qtyRaw];
    const unit = Number(mx[2]);
    if (qty && qty > 0 && qty <= 12 && unit > 0 && unit <= 5000) return Math.round(qty * unit * 100);
  }
  const m =
    /(?:\$|€|£|usd|eur)\s*(\d+(?:\.\d{1,2})?)/i.exec(t) ??
    /(?<![\w-])(\d+\.\d{1,2})(?![\w-])/i.exec(t) ??
    /(?<![\w-])(\d+)(?![\w-])\s*(?:please|thanks|back)\b/i.exec(t);
  if (!m) return null;
  const v = Number(m[1]);
  if (!Number.isFinite(v) || v <= 0 || v > 5000) return null;
  return Math.round(v * 100);
}

/** A new address, if the customer actually stated one. */
export function addressFromText(text: string): string | null {
  const m =
    /(?:send|deliver|ship|redirect)\s+(?:my\s+)?(?:next\s+)?(?:box|order|delivery)\s+to\s+(.+)$/i.exec(text) ??
    /(?:new address(?:\s+is)?|address(?:\s+is)?)\s*[:\-]?\s+(.+)$/i.exec(text);
  if (!m) return null;
  // "change my delivery address to 12 Main St" captures "to 12 Main St" —
  // the "to" is a preposition, never part of the address.
  const addr = m[1].trim().replace(/[.!?]+$/, "").replace(/^(?:to|at)\s+/i, "");
  if (addr.length < 4 || /^(?:to|at|my new address|the new address|my new address\.?)$/i.test(addr)) return null;
  return addr.slice(0, 200);
}

/** The replacement meal in a swap request ("swap the X for the Y").
 *  Time phrases and courtesy words are not part of the meal:
 *  "swap the curry for the veggie option next week" -> "veggie option". */
export function swapMealFromText(text: string): string | null {
  const clean = (raw: string): string =>
    raw
      .trim()
      .replace(/^(?:next|this|coming)\s+week'?s?\s+/i, "")
      .replace(/[,;]?\s*(?:next|this|coming)\s+(?:week|box|delivery)\b[\s,;.!?]*$/i, "")
      .replace(/\bplease\b[\s,;.!?]*$/i, "")
      .replace(/\bif\s+you\s+can\b[\s,;.!?]*$/i, "")
      .replace(/[,;]?\s*(?:instead)?[\s.!?]+$/i, "")
      .replace(/^(?:a|an)\s+/i, "")
      .replace(/[.!?]+$/, "")
      .trim();
  const m = /(?:swap|change|replace)\s+(?:the\s+)?(.+?)\s+(?:for|to|with)\s+(?:the\s+)?(.+)$/i.exec(text);
  if (m) {
    const to = clean(m[2]);
    if (to.length > 1) return to.slice(0, 80);
  }
  const m2 = /(?:swap|change|replace)\s+(?:it\s+)?(?:for|to|with)\s+(?:the\s+)?(.+)$/i.exec(text);
  if (m2) {
    const to = clean(m2[1]);
    if (to.length > 1) return to.slice(0, 80);
  }
  return null;
}
