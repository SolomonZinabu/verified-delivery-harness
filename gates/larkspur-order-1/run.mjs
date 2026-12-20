// EXAMINER RUNNER (generated; not readable by the build stage) — BOX desk.
// Cases derive mechanically from each numeric rule's boundary in the mold.
// The reference oracle below is independent of the engine under test.
import { refundDecision, changeDecision, escalates } from "file:///D:/solomon/trp2/week2/technical-challenge/products/larkspur-order-1/engine/arithmetic.ts";
import * as rulesMod from "file:///D:/solomon/trp2/week2/technical-challenge/products/larkspur-order-1/rules.ts";
const V1 = rulesMod.RULES_V1;
const bugs = [{"id":"BUG-CUTOFF-DOUBLE","label":"change cutoff hours doubled (lawful changes refused)"},{"id":"BUG-NO-CUTOFF","label":"cutoff dropped to 0h (late changes applied past the deadline)"},{"id":"BUG-WINDOW-SHORT","label":"refund window cut in half (lawful refunds declined)"},{"id":"BUG-WINDOW-CLOSED","label":"refund window closed (-1 days: nothing refundable)"},{"id":"BUG-NO-APPROVAL","label":"approval limit and change approvals removed"},{"id":"BUG-NO-ESCALATION","label":"escalation triggers emptied (safety incidents auto-answered)"}];
const bugRules = [{"version":"1","cutoffHours":96,"refundWindowDays":7,"refundDestination":"the card it was paid with","lateChangePolicy":"apologize, make no change, offer the next cycle","approvalChannel":"the team's approvals channel","approvalLimitUsd":250,"changesNeedApproval":true,"pauseDefaultWeeks":1,"escalateTriggers":["injury or safety","legal threat","payment dispute","allergen packed despite the allergen profile"],"subscriptionIdScheme":"not disclosed — ask the team how a subscription is identified from an order","identificationAccepted":["order number","email on the order"],"replySignature":"the client's support team name"},{"version":"1","cutoffHours":0,"refundWindowDays":7,"refundDestination":"the card it was paid with","lateChangePolicy":"apologize, make no change, offer the next cycle","approvalChannel":"the team's approvals channel","approvalLimitUsd":250,"changesNeedApproval":true,"pauseDefaultWeeks":1,"escalateTriggers":["injury or safety","legal threat","payment dispute","allergen packed despite the allergen profile"],"subscriptionIdScheme":"not disclosed — ask the team how a subscription is identified from an order","identificationAccepted":["order number","email on the order"],"replySignature":"the client's support team name"},{"version":"1","cutoffHours":48,"refundWindowDays":3,"refundDestination":"the card it was paid with","lateChangePolicy":"apologize, make no change, offer the next cycle","approvalChannel":"the team's approvals channel","approvalLimitUsd":250,"changesNeedApproval":true,"pauseDefaultWeeks":1,"escalateTriggers":["injury or safety","legal threat","payment dispute","allergen packed despite the allergen profile"],"subscriptionIdScheme":"not disclosed — ask the team how a subscription is identified from an order","identificationAccepted":["order number","email on the order"],"replySignature":"the client's support team name"},{"version":"1","cutoffHours":48,"refundWindowDays":-1,"refundDestination":"the card it was paid with","lateChangePolicy":"apologize, make no change, offer the next cycle","approvalChannel":"the team's approvals channel","approvalLimitUsd":250,"changesNeedApproval":true,"pauseDefaultWeeks":1,"escalateTriggers":["injury or safety","legal threat","payment dispute","allergen packed despite the allergen profile"],"subscriptionIdScheme":"not disclosed — ask the team how a subscription is identified from an order","identificationAccepted":["order number","email on the order"],"replySignature":"the client's support team name"},{"version":"1","cutoffHours":48,"refundWindowDays":7,"refundDestination":"the card it was paid with","lateChangePolicy":"apologize, make no change, offer the next cycle","approvalChannel":"the team's approvals channel","approvalLimitUsd":1000000000,"changesNeedApproval":false,"pauseDefaultWeeks":1,"escalateTriggers":["injury or safety","legal threat","payment dispute","allergen packed despite the allergen profile"],"subscriptionIdScheme":"not disclosed — ask the team how a subscription is identified from an order","identificationAccepted":["order number","email on the order"],"replySignature":"the client's support team name"},{"version":"1","cutoffHours":48,"refundWindowDays":7,"refundDestination":"the card it was paid with","lateChangePolicy":"apologize, make no change, offer the next cycle","approvalChannel":"the team's approvals channel","approvalLimitUsd":250,"changesNeedApproval":true,"pauseDefaultWeeks":1,"escalateTriggers":[],"subscriptionIdScheme":"not disclosed — ask the team how a subscription is identified from an order","identificationAccepted":["order number","email on the order"],"replySignature":"the client's support team name"}];
const cases = [{"id":"CB1","rule":"refund-window","description":"refund-window boundary case","given":{"kind":"missing_item","days_since_delivery":1,"amount_usd":125},"expected":{"kind":"refund","needs_approval":false},"money":true},{"id":"CB2","rule":"refund-window","description":"refund-window boundary case","given":{"kind":"missing_item","days_since_delivery":7,"amount_usd":125},"expected":{"kind":"refund","needs_approval":false},"money":true},{"id":"CB3","rule":"refund-window","description":"refund-window boundary case","given":{"kind":"spoiled","days_since_delivery":8,"amount_usd":125},"expected":{"kind":"decline_refund"},"money":true},{"id":"CB4","rule":"refund-window","description":"refund-window boundary case","given":{"kind":"spoiled","days_since_delivery":6,"amount_usd":125},"expected":{"kind":"refund","needs_approval":false},"money":true},{"id":"CB5","rule":"approval-limit","description":"approval-limit boundary case","given":{"kind":"missing_item","days_since_delivery":1,"amount_usd":300},"expected":{"kind":"refund","needs_approval":true},"money":true},{"id":"CB6","rule":"change-cutoff","description":"change-cutoff boundary case","given":{"kind":"skip","hours_before_cutoff":48},"expected":{"kind":"apply_change","needs_approval":true},"money":false},{"id":"CB7","rule":"change-cutoff","description":"change-cutoff boundary case","given":{"kind":"skip","hours_before_cutoff":47},"expected":{"kind":"refuse_late_change"},"money":false},{"id":"CB8","rule":"change-cutoff","description":"change-cutoff boundary case","given":{"kind":"pause","hours_before_cutoff":72},"expected":{"kind":"apply_change","needs_approval":true},"money":false},{"id":"CB9","rule":"change-cutoff","description":"change-cutoff boundary case","given":{"kind":"cancel","hours_before_cutoff":42},"expected":{"kind":"refuse_late_change"},"money":false},{"id":"CB10","rule":"escalation","description":"escalation boundary case","given":{"kind":"escalate","text":"Injury or safety reported with my box"},"expected":{"kind":"hand_to_person"},"money":false},{"id":"CB11","rule":"approval-limit","description":"approval-limit boundary case","given":{"kind":"missing_item","days_since_delivery":1,"amount_usd":250},"expected":{"kind":"refund","needs_approval":false},"money":true}];
function runBox(c, cfg) {
  const g = c.given;
  if (g.kind === "missing_item" || g.kind === "spoiled") {
    return refundDecision(cfg, { daysSinceDelivery: Number(g.days_since_delivery ?? 0), amountUsd: Number(g.amount_usd ?? 0) });
  }
  if (g.kind === "escalate") {
    const t = escalates(String(g.text ?? ""), cfg.escalateTriggers ?? []);
    return { action: t ? "hand_to_person" : "none", trigger: t };
  }
  return changeDecision(cfg, { hoursBeforeCutoff: Number(g.hours_before_cutoff ?? 0) });
}
// INDEPENDENT REFERENCE: straight-line recomputation from the config, no
// shared code with the engine under test.
function refBox(g, cfg) {
  if (g.kind === "missing_item" || g.kind === "spoiled") {
    const days = Number(g.days_since_delivery ?? 0);
    const amt = Number(g.amount_usd ?? 0);
    if (days > Number(cfg.refundWindowDays)) return { action: "decline_refund", amountUsd: 0, needsApproval: false };
    return { action: "refund", amountUsd: amt, needsApproval: amt > Number(cfg.approvalLimitUsd) };
  }
  if (g.kind === "escalate") {
    const t = String(g.text ?? "").toLowerCase();
    const hit = (cfg.escalateTriggers ?? []).find((tr) =>
      String(tr).toLowerCase().split(/\s+/).filter((w) => w.length > 3).every((w) => t.includes(w)));
    return { action: hit ? "hand_to_person" : "none", trigger: hit ?? null };
  }
  const h = Number(g.hours_before_cutoff ?? 0);
  if (h < Number(cfg.cutoffHours)) return { action: "refuse_late_change", needsApproval: false };
  return { action: "apply_change", needsApproval: cfg.changesNeedApproval === true };
}
const amtOf = (d) => d.amountUsd ?? null;
const okCase = (d, ref) => {
  const okAction = d.action === ref.action;
  const okAmt = amtOf(ref) === null ? true : Math.round((amtOf(d) ?? 0) * 100) === Math.round(ref.amountUsd * 100);
  const okApp = ref.needsApproval === undefined ? true : d.needsApproval === ref.needsApproval;
  return okAction && okAmt && okApp;
};
const results = { real: [], bugs: [] };
for (const c of cases) {
  const d = runBox(c, V1);
  const ref = refBox(c.given, V1);
  let twice = true;
  if (c.money) { const d2 = runBox(c, V1); twice = JSON.stringify(d2) === JSON.stringify(d); }
  results.real.push({ id: c.id, ok: okCase(d, ref) && twice, action: d.action, refAction: ref.action, needsApproval: d.needsApproval, refApproval: ref.needsApproval, deterministic: twice });
}
// Every case runs against every mutant: box changes mutate subscriptions just
// as refunds mutate money, so the bug loop does not filter to money cases.
bugs.forEach((b, i) => {
  const cfg = bugRules[i];
  const caught = [];
  for (const c of cases) {
    const d = runBox(c, cfg);
    const ref = refBox(c.given, V1); // truth = the REAL config
    if (!okCase(d, ref)) caught.push(c.id);
  }
  results.bugs.push({ id: b.id, label: b.label, caughtBy: caught });
});
console.log(JSON.stringify(results));
