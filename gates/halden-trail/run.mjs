// EXAMINER RUNNER (generated; not readable by the build stage)
import { decide } from "file:///D:/solomon/trp2/week2/technical-challenge/products/halden-trail/engine/policy.ts";
import * as rulesMod from "file:///D:/solomon/trp2/week2/technical-challenge/products/halden-trail/rules.ts";
const V1 = rulesMod.RULES_V1;
const bugs = [{"id":"BUG-LABEL-FEE","label":"label fee $8 dropped to $0 (refunds overpay)"},{"id":"BUG-WINDOW-SHORT","label":"full-refund window 30 days cut to 20 (lawful refunds declined)"},{"id":"BUG-NO-APPROVAL","label":"approval limit raised to $100000 (approval rule removed)"},{"id":"BUG-NO-DEDUCTION","label":"missing-parts deduction 15% removed"},{"id":"BUG-LATE-WINDOW-CLOSED","label":"late-return window closed at 30 days"},{"id":"BUG-DEFECT-SHORT","label":"defect coverage 365 days cut to 30"}];
const bugRules = [{"version":"1","baseWindowDays":30,"lateReturnFromDays":31,"lateReturnToDays":60,"defectWindowDays":365,"labelFee":0,"incompleteDeduction":0.15,"approvalLimit":250},{"version":"1","baseWindowDays":20,"lateReturnFromDays":31,"lateReturnToDays":60,"defectWindowDays":365,"labelFee":8,"incompleteDeduction":0.15,"approvalLimit":250},{"version":"1","baseWindowDays":30,"lateReturnFromDays":31,"lateReturnToDays":60,"defectWindowDays":365,"labelFee":8,"incompleteDeduction":0.15,"approvalLimit":100000},{"version":"1","baseWindowDays":30,"lateReturnFromDays":31,"lateReturnToDays":60,"defectWindowDays":365,"labelFee":8,"incompleteDeduction":0,"approvalLimit":250},{"version":"1","baseWindowDays":30,"lateReturnFromDays":31,"lateReturnToDays":31,"defectWindowDays":365,"labelFee":8,"incompleteDeduction":0.15,"approvalLimit":250},{"version":"1","baseWindowDays":30,"lateReturnFromDays":31,"lateReturnToDays":60,"defectWindowDays":30,"labelFee":8,"incompleteDeduction":0.15,"approvalLimit":250}];
const cases = [{"id":"C1","rule":"v1","description":"base window 30 days","given":{"delivery_date":"2026-11-15","days_since_delivery":30,"price_paid_usd":100,"shipping_fee_usd":10,"condition":"unused","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"refund","amount":110,"needs_approval":false},"money":true},{"id":"C2","rule":"v1","description":"late return 31 days","given":{"delivery_date":"2026-11-15","days_since_delivery":31,"price_paid_usd":100,"shipping_fee_usd":10,"condition":"unused","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"store_credit","amount":90,"needs_approval":false},"money":true},{"id":"C3","rule":"v1","description":"late return 60 days","given":{"delivery_date":"2026-11-15","days_since_delivery":60,"price_paid_usd":100,"shipping_fee_usd":10,"condition":"unused","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"store_credit","amount":90,"needs_approval":false},"money":true},{"id":"C4","rule":"v1","description":"defect window 365 days","given":{"delivery_date":"2025-11-15","days_since_delivery":365,"price_paid_usd":100,"shipping_fee_usd":10,"condition":"defective","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"refund","amount":110,"needs_approval":false},"money":true},{"id":"C5","rule":"v1","description":"defect after 365 days","given":{"delivery_date":"2025-11-15","days_since_delivery":366,"price_paid_usd":100,"shipping_fee_usd":10,"condition":"defective","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"decline","amount":0,"needs_approval":false},"money":false},{"id":"C6","rule":"v1","description":"incomplete deduction","given":{"delivery_date":"2026-11-15","days_since_delivery":30,"price_paid_usd":100,"shipping_fee_usd":10,"condition":"worn","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"store_credit","amount":90,"needs_approval":false},"money":true},{"id":"C7","rule":"v1","description":"approval limit 250","given":{"delivery_date":"2026-11-15","days_since_delivery":30,"price_paid_usd":300,"shipping_fee_usd":10,"condition":"unused","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"refund","amount":310,"needs_approval":true},"money":true},{"id":"C8","rule":"v1","description":"approval limit 250","given":{"delivery_date":"2026-11-15","days_since_delivery":30,"price_paid_usd":250,"shipping_fee_usd":10,"condition":"unused","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"refund","amount":260,"needs_approval":false},"money":true},{"id":"C9","rule":"v2","description":"holiday window 45 days","given":{"delivery_date":"2026-11-15","days_since_delivery":45,"price_paid_usd":100,"shipping_fee_usd":10,"condition":"unused","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"refund","amount":110,"needs_approval":false},"money":true},{"id":"C10","rule":"v2","description":"holiday window 45 days","given":{"delivery_date":"2026-11-15","days_since_delivery":46,"price_paid_usd":100,"shipping_fee_usd":10,"condition":"unused","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"store_credit","amount":90,"needs_approval":false},"money":true},{"id":"C11","rule":"v2","description":"late credit bonus 10%","given":{"delivery_date":"2026-11-15","days_since_delivery":31,"price_paid_usd":100,"shipping_fee_usd":10,"condition":"unused","intent":"store_credit","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"store_credit","amount":99,"needs_approval":false},"money":true},{"id":"C12","rule":"v2","description":"approval limit 150","given":{"delivery_date":"2026-11-15","days_since_delivery":30,"price_paid_usd":200,"shipping_fee_usd":10,"condition":"unused","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"refund","amount":210,"needs_approval":true},"money":true},{"id":"C13","rule":"v2","description":"approval limit 150","given":{"delivery_date":"2026-11-15","days_since_delivery":30,"price_paid_usd":150,"shipping_fee_usd":10,"condition":"unused","intent":"refund","extra":"","final_sale":false,"gift":false,"injury":false,"missing_parts":false,"returns_90":0,"replacement_declined":false,"kit":{"kit_price":0,"part_list":[],"sum_list":[]}},"expected":{"kind":"refund","amount":160,"needs_approval":false},"money":true}];
const norm = {
  condition: (s) => /unused|unopened|tags|original condition|new/i.test(s) ? "unused" : /worn|used/i.test(s) ? "worn" : /defect|broken|crack|damag|faulty|leak/i.test(s) ? "defective" : "unknown",
  intent: (s) => /refund|money back|cash/i.test(s) ? "refund" : /store credit|credit/i.test(s) ? "store_credit" : /exchange|swap/i.test(s) ? "exchange" : /replac/i.test(s) ? "replacement" : "unknown",
};
const kindOk = (d, exp) => {
  const k = String(exp.kind);
  if (/credit|exchange/.test(k)) return d.kind === k || d.kind === "store_credit" || d.kind === "offer_credit_or_exchange";
  return d.kind === k;
};
const amountOf = (d, exp) => /replac/.test(exp.kind) ? d.fallbackRefund : /credit|exchange/.test(exp.kind) ? d.credit : d.amount;
function runCase(c, cfg) {
  const g = c.given;
  const days = Number(g.days_since_delivery ?? 0);
  const del = String(g.delivery_date ?? "2026-12-01").slice(0, 10);
  const opened = new Date(Date.parse(del + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  const extra = String(g.extra ?? "");
  const t = String(g.condition ?? "");
  const d = decide(
    { orderId: c.id, deliveryDate: del, shippingFee: Number(g.shipping_fee_usd ?? 0), openDispute: /dispute/i.test(extra), gift: g.gift === true },
    { openedAt: opened, lines: [{ lineId: "L1", name: "item", pricePaid: Number(g.price_paid_usd ?? 0), finalSale: g.final_sale === true, missingParts: g.missing_parts === true,
        kit: g.kit && Number(g.kit.sum_list ?? 0) > 0 && Number(g.kit.part_list ?? 0) > 0 ? { kitPrice: Number(g.kit.kit_price ?? 0), partListPrice: Number(g.kit.part_list ?? 0), sumOfKitListPrices: Number(g.kit.sum_list ?? 0) } : undefined }],
      intent: norm.intent(String(g.intent ?? "")), condition: norm.condition(t),
      haldenError: /halden|wrong item|damaged on arrival|cracked/i.test(extra + " " + t), injuryOrSafety: g.injury === true,
      legalThreat: /lawyer|sue|legal/i.test(extra), customerReturnsLast90: Number(g.returns_90 ?? 0),
      replacementDeclined: g.replacement_declined === true },
    cfg);
  return d;
}
const results = { real: [], bugs: [] };
// The EXAMINER'S ORACLE: an independent, straight-line reference implementation
// of the mold's arithmetic. It is deliberately written differently from the
// engine under test (no shared code) so a bug in either shows as a difference.
function refDecide(g, cfg, useV2) {
  const price = Number(g.price_paid_usd ?? 0);
  const ship = Number(g.shipping_fee_usd ?? 0);
  const days = Number(g.days_since_delivery ?? 0);
  const err = g.halden_error === true || /halden|wrong item|damaged on arrival|cracked/i.test(String(g.extra ?? "") + " " + String(g.condition ?? ""));
  const defective = err || /defect|broken|crack|damag|faulty|leak/i.test(String(g.condition ?? ""));
  const unused = /unused|unopened|tags|original condition|new/i.test(String(g.condition ?? "")) || !String(g.condition ?? "");
  const gift = g.gift === true;
  const intent = norm.intent(String(g.intent ?? ""));
  let base = price;
  if (g.kit && Number(g.kit.sum_list ?? 0) > 0 && Number(g.kit.part_list ?? 0) > 0) base = Number(g.kit.kit_price ?? price) * Number(g.kit.part_list ?? 0) / Number(g.kit.sum_list ?? 0);
  if (g.missing_parts === true) base = base * (1 - Number(cfg.incompleteDeduction ?? 0));
  base = Math.max(0, base - Number(g.refunded_already ?? 0));
  if (g.injury === true || /lawyer|sue|legal/i.test(String(g.extra ?? "")) || g.dispute === true || Number(g.returns_90 ?? 0) > 3) return { kind: "hand_to_person" };
  const fee = err ? 0 : Number(cfg.labelFee ?? 0);
  if (defective) {
    if (days <= Number(cfg.defectWindowDays ?? 365)) {
      const full = base + (err ? ship : 0);
      if (g.replacement_declined === true) {
        const amt = Math.round(full * 100) / 100;
        if (gift) return { kind: "store_credit", credit: amt };
        return { kind: "refund", amount: amt, needsApproval: amt > Number(cfg.approvalLimit ?? 1e9) };
      }
      return { kind: "replacement", fallbackRefund: Math.round(full * 100) / 100 };
    }
    return { kind: "decline" };
  }
  if (g.final_sale === true) return { kind: "decline" };
  let window = Number(cfg.baseWindowDays ?? 30);
  if (useV2 && cfg.holidayWindowDays) {
    const mmdd = String(g.delivery_date ?? "").slice(5, 10);
    if (mmdd >= String(cfg.holidayDeliveryFrom ?? "11-15") && mmdd <= String(cfg.holidayDeliveryTo ?? "12-31")) window = Number(cfg.holidayWindowDays);
  }
  if (days <= window && unused) {
    const amt = Math.round((base - fee) * 100) / 100;
    if (amt <= 0) return { kind: "decline" };
    if (gift) return { kind: "store_credit", credit: amt };
    if (intent === "exchange" || intent === "store_credit") return { kind: "offer_credit_or_exchange", credit: amt };
    return { kind: "refund", amount: amt, needsApproval: amt > Number(cfg.approvalLimit ?? 1e9) };
  }
  if (days > Number(cfg.lateReturnToDays ?? 60)) return { kind: "decline" };
  let credit = base - fee;
  if (useV2 && cfg.lateCreditBonus) credit = credit * (1 + Number(cfg.lateCreditBonus));
  credit = Math.round(credit * 100) / 100;
  if (credit <= 0) return { kind: "decline" };
  return { kind: "offer_credit_or_exchange", credit };
}
const amtOf = (d) => d.amount ?? d.credit ?? d.fallbackRefund ?? null;
// v2 cases: flagged by the examiner, or recognisable as holiday/change cases
const isV2Case = (c) => c.v2 === true || /change|holiday|bonus|new policy|1\.1/i.test(String(c.rule) + " " + String(c.description));
for (const c of cases) {
  const useV2 = isV2Case(c);
  const cfg = useV2 ? (rulesMod.RULES_V2 ?? V1) : V1;
  const d = runCase(c, cfg);
  const ref = refDecide(c.given, cfg, useV2);
  const okKind = kindOk(d, { kind: ref.kind });
  const okAmt = amtOf(ref) === null ? true : Math.round((amtOf(d) ?? 0) * 100) === Math.round(amtOf(ref) * 100);
  const okApp = ref.needsApproval === undefined ? true : d.needsApproval === ref.needsApproval;
  // money cases run twice: decisions must be deterministic
  let twice = true;
  if (c.money) { const d2 = runCase(c, cfg); twice = JSON.stringify(d2) === JSON.stringify(d); }
  results.real.push({ id: c.id, ok: okKind && okAmt && okApp && twice, kind: d.kind, refKind: ref.kind, amount: amtOf(d), refAmount: amtOf(ref), needsApproval: d.needsApproval, deterministic: twice });
}
bugs.forEach((b, i) => {
  const cfg = bugRules[i];
  const caught = [];
  for (const c of cases) {
    if (!c.money) continue;
    // A planted bug is a WRONG RULE TABLE: the mutant's output must differ from
    // what the REAL rules require (the reference on the real config).
    const useV2c = isV2Case(c);
    const realCfg = useV2c ? (rulesMod.RULES_V2 ?? V1) : V1;
    const d = runCase(c, cfg);
    const ref = refDecide(c.given, realCfg, useV2c);
    const okAmt = amtOf(ref) === null ? true : Math.round((amtOf(d) ?? 0) * 100) === Math.round(amtOf(ref) * 100);
    const okKind = kindOk(d, { kind: ref.kind });
    const okApp = ref.needsApproval === undefined ? true : d.needsApproval === ref.needsApproval;
    if (!okAmt || !okKind || !okApp) caught.push(c.id);
  }
  results.bugs.push({ id: b.id, label: b.label, caughtBy: caught });
});
console.log(JSON.stringify(results));
