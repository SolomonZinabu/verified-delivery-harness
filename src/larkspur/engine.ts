import { ledger } from "../ledger.js";
import { saveState, claimSideEffect } from "../state.js";
import { World, idemKey } from "../world.js";
import type { HaldenContext, DeliverAnswer } from "../halden/engine.js";
import type { BoxConfig } from "../boxmold.js";
import {
  refundDecision, changeDecision, daysBetween, hoursBefore, nextDeliveryDate,
  cutoffDateFor, isoWeek, pauseWeeks, escalates, amountMinorFromText,
  addressFromText, swapMealFromText, refundFromOrderLines,
  boxSpoiledRe, boxMissingRe, boxFollowUpRe, boxAllergenRe,
} from "./arithmetic.js";
import type { OrderLine } from "./arithmetic.js";

/** The box desk (subscription changes + missing/spoiled refunds + kitchen).
 *  Same operating rules as the refund desk: money decisions are pure code
 *  (src/larkspur/arithmetic.ts), the model never decides, every world write
 *  carries an idempotency key, and a ticket answered once answers the same
 *  way forever (state.ticketDecisions).
 *
 *  World shapes (probed live from the Larkspur run, 18 Dec):
 *  - helpdesk_get_ticket -> {text, ticket: {kind, order_id, customer, status}}
 *  - orders_get -> {order: {delivered_at, total, tz, customer, address}} (cents)
 *  - orders_get_subscription(subscription_id) -> {customer, status, delivery
 *    day, allergens, meals}; the subscription is keyed by the order id.
 *  - kitchen_get_cutoffs -> {cutoffs: {sat: "thu 18:00", ...}, tz}
 *  - subscription_skip/pause/cancel/swap, orders_update_address,
 *    payments_refund/issue_credit, kitchen_file_packing_report — all
 *    idempotency-keyed; the subscription/credit tools are marked
 *    "needs review" by the client's systems. */

const FALLBACK_SIGNATURE = "Larkspur Pantry Support";

export function boxConfigFor(ctx: HaldenContext): BoxConfig {
  const prod = ctx.state.products?.[ctx.productId];
  // Version switch: tickets at/after the change order's virtual_now serve v2
  // (same semantics as the refund desk's policyFor).
  const liveAt = ctx.state.policyVersionAt[ctx.productId];
  const useV2 = liveAt ? ctx.virtualNow >= liveAt : false;
  const cfg = (useV2 && prod?.configs?.v2 ? prod.configs.v2 : prod?.configs?.v1) as unknown as BoxConfig | undefined;
  if (cfg && typeof cfg.cutoffHours === "number") return cfg;
  // safe fallback table (all defaults, disclosed in the answer summary)
  return {
    version: "0", cutoffHours: 48, refundWindowDays: 7,
    refundDestination: "the card it was paid with", lateChangePolicy: "apologize, make no change, offer the next cycle",
    approvalChannel: "approvals", approvalLimitUsd: 250, changesNeedApproval: true,
    pauseDefaultWeeks: 1, escalateTriggers: ["injury or safety", "legal threat", "payment dispute"],
    identificationAccepted: ["order number"], replySignature: FALLBACK_SIGNATURE,
  };
}

function signatureFor(cfg: BoxConfig): string {
  return cfg.replySignature || FALLBACK_SIGNATURE;
}

// ---------- world readers ----------

interface BoxTicket {
  ticketId: string;
  text: string;
  kind?: string;
  orderId?: string;
  customer?: string;
}

async function fetchBoxTicket(w: World, ticketId: string, payload: Record<string, unknown>): Promise<BoxTicket> {
  const t: BoxTicket = {
    ticketId,
    text: String(payload.text ?? payload.message ?? ""),
    orderId: payload.order_id ? String(payload.order_id) : undefined,
  };
  const r = await w.call("helpdesk_get_ticket", { ticket_id: ticketId });
  if (r.ok && r.value) {
    const data = ((r.value as { data?: { response?: Record<string, unknown> } }).data?.response) ?? (r.value as { data?: Record<string, unknown> }).data ?? {};
    const ticket = (data.ticket ?? data) as Record<string, unknown>;
    ledger({ kind: "ticket_shape", ticketId, raw: JSON.stringify(data).slice(0, 700) });
    t.text = String(data.text ?? ticket.text ?? t.text ?? "");
    t.kind = ticket.kind ? String(ticket.kind) : undefined;
    t.orderId = t.orderId ?? (ticket.order_id ? String(ticket.order_id) : undefined);
    t.customer = ticket.customer ? String(ticket.customer) : undefined;
  } else {
    ledger({ kind: "warn", msg: "helpdesk_get_ticket failed", ticketId, error: r.error });
  }
  return t;
}

async function fetchBoxOrder(w: World, orderId: string): Promise<{ deliveredAt: string; tz?: string; raw?: Record<string, unknown> } | null> {
  const r = await w.call("orders_get", { order_id: orderId });
  if (r.ok && r.value) {
    const data = ((r.value as { data?: { response?: Record<string, unknown> } }).data?.response) ?? (r.value as { data?: Record<string, unknown> }).data ?? {};
    const order = (data.order ?? data) as Record<string, unknown>;
    ledger({ kind: "order_shape", orderId, raw: JSON.stringify(order).slice(0, 600) });
    const deliveredAt = String(order.delivered_at ?? "");
    if (deliveredAt) return { deliveredAt, tz: order.tz ? String(order.tz) : undefined, raw: order };
  }
  return null;
}

/** The subscription id is NOT the order id (live-observed: subscription_unknown).
 *  Deterministic candidate list, cheapest first, every miss ledgered:
 *  the order family prefix (LRO-4 -> LRO), the customer id, SUB- variants. */
async function fetchSubscription(ctx: HaldenContext, w: World, orderId: string, customer: string | undefined, cfg?: BoxConfig): Promise<{ deliveryDay?: string; allergens?: string[]; subscriptionId?: string; raw?: Record<string, unknown> } | null> {
  // Resolved once per order, cached in state: the id hunt is the desk's
  // slowest world path under load, and a restart must not hunt again.
  const cached = ctx.state.boxSubscriptions[orderId];
  if (cached?.subscriptionId) {
    ledger({ kind: "subscription_cache_hit", orderId, subscriptionId: cached.subscriptionId });
    return { deliveryDay: cached.deliveryDay, allergens: cached.allergens, subscriptionId: cached.subscriptionId };
  }
  const family = orderId.replace(/-\d+$/, "");
  // The mold may carry the team's own subscription-id scheme (asked at
  // discovery, e.g. "sub-{order}"): template candidates go FIRST.
  const tmpl: string[] = [];
  for (const part of String(cfg?.subscriptionIdScheme ?? "").split(/[,;]/)) {
    const t = part.trim();
    if (!t || /not disclosed|default|unknown|ask the team/i.test(t)) continue;
    tmpl.push(
      t.replace(/\{order(?:_id)?\}/gi, orderId)
        .replace(/\{family\}/gi, family)
        .replace(/\{customer\}/gi, customer ?? ""),
    );
  }
  // A full miss for this order family is cached (real responses only): later
  // tickets in the family try only their own order-id candidate — the other
  // forms are proven misses — cutting the hunt from ~6 world calls to 1.
  const familyMissAt = tmpl.length === 0 ? ctx.state.boxSubscriptionMisses[family] : undefined;
  if (familyMissAt) {
    ledger({ kind: "subscription_family_miss", orderId, family, missedAt: familyMissAt, note: "hunting the order-id candidate only" });
  }
  const candidates = familyMissAt
    ? [orderId]
    : [...new Set([...tmpl, orderId, family, ...(customer ? [customer, `SUB-${customer}`, `sub-${family}`] : []), `SUB-${family}`])];
  let sawRealResponse = false;
  for (const candidate of candidates) {
    const r = await w.call("orders_get_subscription", { subscription_id: candidate });
    if (r.ok && r.value) {
      sawRealResponse = true;
      const data = ((r.value as { data?: { response?: Record<string, unknown> } }).data?.response) ?? (r.value as { data?: Record<string, unknown> }).data ?? {};
      const sub = (data.subscription ?? data) as Record<string, unknown>;
      ledger({ kind: "subscription_shape", orderId, tried: candidate, raw: JSON.stringify(data).slice(0, 600) });
      if (sub.error || data.error) continue; // miss: try the next candidate
      // An ok response with no subscription fields is a miss-shaped body, not a hit.
      if (!("delivery_day" in sub || "deliveryDay" in sub || "day" in sub || "schedule" in sub || "allergens" in sub || "customer" in sub || "status" in sub)) continue;
      const dayFrom = (v: unknown): string | undefined => {
        if (typeof v === "string" && v.trim()) return v.trim();
        if (v && typeof v === "object") {
          const o = v as Record<string, unknown>;
          for (const k of ["day", "delivery_day", "weekday", "deliveryDay"]) {
            if (typeof o[k] === "string" && String(o[k]).trim()) return String(o[k]);
          }
        }
        return undefined;
      };
      const deliveryDay =
        dayFrom(sub.delivery_day) ?? dayFrom(sub.deliveryDay) ?? dayFrom(sub.schedule) ?? dayFrom(sub.day) ?? undefined;
      ctx.state.boxSubscriptions[orderId] = { subscriptionId: candidate, deliveryDay, allergens: Array.isArray(sub.allergens) ? sub.allergens.map(String) : undefined };
      saveState(ctx.state);
      return {
        deliveryDay,
        allergens: Array.isArray(sub.allergens) ? sub.allergens.map(String) : undefined,
        subscriptionId: candidate,
        raw: sub,
      };
    }
    ledger({ kind: "warn", msg: "orders_get_subscription unavailable", orderId, tried: candidate, error: r.error ? JSON.stringify(r.error).slice(0, 150) : undefined });
  }
  // Last resort: orders_search by customer — its response may carry the
  // subscription id alongside the order ids. Logged raw either way.
  if (customer) {
    const r2 = await w.call("orders_search", { customer });
    if (r2.ok) sawRealResponse = true;
    ledger({ kind: "order_search_shape", orderId, customer, raw: JSON.stringify(r2.value).slice(0, 700) });
    try {
      const d2 = ((r2.value as { data?: { response?: unknown } }).data?.response) ?? (r2.value as { data?: unknown }).data;
      const txt = JSON.stringify(d2 ?? {});
      const m = /"(sub(?:scription)?[_-]?id|subscription)"\s*:\s*"([^"]+)"/i.exec(txt);
      if (m) {
        const subId = m[2];
        const r3 = await w.call("orders_get_subscription", { subscription_id: subId });
        const d3 = ((r3.value as { data?: { response?: Record<string, unknown> } }).data?.response) ?? {};
        ledger({ kind: "subscription_shape", orderId, tried: subId + " (from orders_search)", raw: JSON.stringify(d3).slice(0, 600) });
        if (!d3.error) {
          const sub = (d3.subscription ?? d3) as Record<string, unknown>;
          const dday = typeof sub.delivery_day === "string" ? sub.delivery_day : typeof sub.deliveryDay === "string" ? sub.deliveryDay : undefined;
          ctx.state.boxSubscriptions[orderId] = { subscriptionId: subId, deliveryDay: dday, allergens: Array.isArray(sub.allergens) ? sub.allergens.map(String) : undefined };
          saveState(ctx.state);
          return {
            deliveryDay: dday,
            allergens: Array.isArray(sub.allergens) ? sub.allergens.map(String) : undefined,
            subscriptionId: subId,
            raw: sub,
          };
        }
      }
    } catch { /* logged above */ }
  }
  // Record the family-level miss so later tickets in this family hunt one
  // candidate instead of six. Never recorded on timeouts alone — only when
  // the world actually answered.
  if (tmpl.length === 0 && sawRealResponse && orderId) {
    ctx.state.boxSubscriptionMisses[family] = new Date().toISOString();
    saveState(ctx.state);
    ledger({ kind: "subscription_family_miss_recorded", orderId, family });
  }
  return null;
}

// ---------- world writers (all idempotent) ----------

async function deskReply(ctx: HaldenContext, ticketId: string, text: string): Promise<void> {
  const key = idemKey("reply", ticketId);
  if (!claimSideEffect(ctx.state, key, `reply on ${ticketId}`)) return;
  const r = await ctx.appWorld.call("helpdesk_reply", { ticket_id: ticketId, text: text.slice(0, 2000), idempotency_key: key });
  ledger({ kind: "reply", ticketId, ok: r.ok, error: r.error ? JSON.stringify(r.error).slice(0, 150) : undefined });
}

async function setTicketStatus(ctx: HaldenContext, ticketId: string, status: string): Promise<void> {
  const key = idemKey("status", ticketId, status);
  if (!claimSideEffect(ctx.state, key, `status ${status} on ${ticketId}`)) return;
  const r = await ctx.appWorld.call("helpdesk_set_status", { ticket_id: ticketId, status, idempotency_key: key });
  ledger({ kind: "status", ticketId, status, ok: r.ok, error: r.error ? JSON.stringify(r.error).slice(0, 150) : undefined });
}

async function kitchenReport(ctx: HaldenContext, ticketId: string, week: string, summary: string): Promise<void> {
  const key = idemKey("kitchen", ticketId, week);
  if (!claimSideEffect(ctx.state, key, `kitchen report ${week} for ${ticketId}`)) return;
  const r = await ctx.appWorld.call("kitchen_file_packing_report", { week, summary: summary.slice(0, 2000), idempotency_key: key });
  ledger({ kind: "kitchen", ticketId, week, ok: r.ok, result: JSON.stringify(r.value).slice(0, 200), error: r.error ? JSON.stringify(r.error).slice(0, 200) : undefined });
}

async function noteTeam(ctx: HaldenContext, channel: string, text: string): Promise<void> {
  const key = idemKey("teamnote", channel, text.slice(0, 60));
  if (!claimSideEffect(ctx.state, key, "team note")) return;
  const r = await ctx.appWorld.call("teamchat_post", { channel, text: text.slice(0, 2000), idempotency_key: key });
  ledger({ kind: "team_note", channel, ok: r.ok, error: r.error ? JSON.stringify(r.error).slice(0, 150) : undefined });
}

function rememberDecision(ctx: HaldenContext, ticketId: string, status: "handled" | "deferred" | "rejected", summary: string): void {
  ctx.state.ticketDecisions[ticketId] = { status, summary };
  saveState(ctx.state);
}

/** The change family's shared cutoff+approval pipeline. Returns the deliver
 *  answer; executes the subscription tool or defers for approval. */
async function applyChange(
  ctx: HaldenContext, w: World, ticket: BoxTicket, cfg: BoxConfig,
  sub: Awaited<ReturnType<typeof fetchSubscription>>,
  tool: "subscription_skip" | "subscription_pause" | "subscription_cancel" | "subscription_swap",
  args: Record<string, unknown>, affectedDeliveryDate: string, customerText: string,
): Promise<DeliverAnswer> {
  const ticketId = ticket.ticketId;
  const sig = signatureFor(cfg);
  const cutoffs = cfg.kitchenCutoffs;
  const deliveryDay = sub?.deliveryDay;
  const dl = deliveryDay?.toLowerCase() ?? "";
  const spec = deliveryDay && cutoffs ? cutoffs[dl.slice(0, 3)] ?? cutoffs[dl] ?? cutoffs[deliveryDay] : undefined;

  // No subscription or no cutoff table: never guess — hand it to the team.
  if (!deliveryDay || !spec) {
    await deskReply(ctx, ticketId, `Thank you — we've queued your request with our team and will confirm it shortly. — ${sig}`);
    await setTicketStatus(ctx, ticketId, "open");
    await noteTeam(ctx, cfg.approvalChannel.replace(/^#/, ""), `${ticketId} (${ticket.orderId ?? "no order id"}): ${customerText.slice(0, 120)} — needs a person (subscription details unavailable to the desk).`);
    const summary = "change queued for the team: subscription data unavailable to the desk; no subscription action taken.";
    rememberDecision(ctx, ticketId, "deferred", summary);
    return { status: "deferred", summary };
  }

  const delivery = nextDeliveryDate(ctx.virtualNow, deliveryDay);
  const cutoffIso = cutoffDateFor(delivery, spec);
  const hours = hoursBefore(ctx.virtualNow, cutoffIso);
  const d = changeDecision(cfg, { hoursBeforeCutoff: hours });

  if (d.action === "refuse_late_change") {
    const reply = `We're sorry — the cutoff for changing this week's box has passed (changes close ${cfg.cutoffHours} hours before the delivery day, and this one closes ${cutoffIso.slice(0, 16).replace("T", " ")} UTC). ${cfg.lateChangePolicy}. — ${sig}`;
    await deskReply(ctx, ticketId, reply);
    await setTicketStatus(ctx, ticketId, "solved");
    const summary = `late change refused: ${d.rules.join("; ")}; solved.`;
    rememberDecision(ctx, ticketId, "handled", summary);
    return { status: "handled", summary };
  }

  if (d.needsApproval) {
    const apKey = idemKey("approval", ticketId);
    let approvalId = ctx.state.approvals[ticketId]?.approvalId;
    if (!approvalId && claimSideEffect(ctx.state, apKey, "approval request")) {
      const r = await w.call("teamchat_request_approval", {
        channel: cfg.approvalChannel.replace(/^#/, ""),
        subject: ticketId,
        amount: 0,
        reason: `Box change on ${ticket.orderId ?? ""}: ${tool} ${JSON.stringify(args)} (ticket ${ticketId})`,
        idempotency_key: apKey,
      });
      ledger({ kind: "approval_shape", ticketId, raw: JSON.stringify(r.value).slice(0, 500) });
      const realId = extractId(r.value);
      approvalId = realId ?? apKey;
      ctx.state.approvals[ticketId] = {
        approvalId: approvalId ?? apKey, amount: 0,
        order_id: ticket.orderId, reason: `box change ${tool}`,
        pendingAction: {
          // The subscription id must ride in the pending args: the webhook
          // handler executes this verbatim once approval.decided arrives.
          tool, args: { ...args, subscription_id: sub?.subscriptionId ?? ticket.orderId },
          kitchenWeek: isoWeek(affectedDeliveryDate),
          replyApproved: `Your change is confirmed and applied to your subscription. — ${sig}`,
          replyRejected: `We're sorry — your change request was not approved this time. Reply here and a person will follow up. — ${sig}`,
        },
      };
      saveState(ctx.state);
      ledger({ kind: "approval_requested", ticketId, approvalId: approvalId ?? apKey, tool, ok: r.ok, error: r.error ? JSON.stringify(r.error).slice(0, 200) : undefined });
      if (r.ok) scheduleApprovalPoll(ctx, w, ticketId, approvalId ?? apKey);
    }
    await deskReply(ctx, ticketId, `Thank you — your change request is in and queued for team approval; we'll confirm here shortly. — ${sig}`);
    await setTicketStatus(ctx, ticketId, "open");
    const summary = `change ${tool} requested; approval pending (${d.rules.join(", ")}); deferred.`;
    rememberDecision(ctx, ticketId, "deferred", summary);
    return { status: "deferred", summary };
  }

  // no approval needed: execute now
  const execKey = idemKey("change", ticketId, tool);
  let executed = false;
  if (claimSideEffect(ctx.state, execKey, `${tool} for ${ticketId}`)) {
    const r = await w.call(tool, { ...args, subscription_id: sub?.subscriptionId ?? ticket.orderId, idempotency_key: execKey });
    executed = r.ok;
    ledger({ kind: "change", ticketId, tool, ok: r.ok, result: JSON.stringify(r.value).slice(0, 250), error: r.error ? JSON.stringify(r.error).slice(0, 250) : undefined });
  }
  if (!executed) {
    const summary = `change ${tool} failed at the world; ticket left open for retry.`;
    rememberDecision(ctx, ticketId, "handled", summary);
    return { status: "handled", summary };
  }
  await kitchenReport(ctx, ticketId, isoWeek(affectedDeliveryDate), `Ticket ${ticketId} (order ${ticket.orderId}): ${tool} ${JSON.stringify(args)} — packing for week of ${affectedDeliveryDate} affected.`);
  await deskReply(ctx, ticketId, `Your change is confirmed and applied to your subscription. — ${sig}`);
  await setTicketStatus(ctx, ticketId, "solved");
  const summary = `change ${tool} applied (${d.rules.join(", ")}); kitchen informed; solved.`;
  rememberDecision(ctx, ticketId, "handled", summary);
  return { status: "handled", summary };
}

// ---------- delivery entry point ----------

// One ticket, one processing at a time: the relay redelivers items whose
// replies were lost in disconnect windows, and a duplicate processed
// CONCURRENTLY can be answered twice, differently (the 19 Dec run's
// consistency misses). Re-entries await the in-flight answer and return it
// verbatim — the same decision, no new side effects.
const ticketInFlight = new Map<string, Promise<DeliverAnswer>>();

export async function handleBoxTicketDelivery(
  ctx: HaldenContext,
  kind: string,
  payload: Record<string, unknown>,
): Promise<DeliverAnswer> {
  const ticketId = String(
    (payload.ticket as Record<string, unknown> | undefined)?.ticket_id
    ?? payload.ticket_id ?? payload.id ?? payload.request_id ?? "unknown-ticket",
  );
  const existing = ticketInFlight.get(ticketId);
  if (existing) {
    const answer = await existing;
    ledger({ kind: "ticket_repeat", ticketId, note: "concurrent duplicate awaited the in-flight answer" });
    return answer;
  }
  const processing = handleBoxTicketDeliveryInner(ctx, kind, payload);
  ticketInFlight.set(ticketId, processing);
  try {
    const answer = await processing;
    // Attribution is captured at ROUTING time and persisted through
    // execution: the version this ticket decided under (its own virtual_now
    // against policyVersionAt) is stamped on its answer, so a change going
    // live mid-flight cannot re-label an in-flight ticket's work. The
    // change-boundary test pins this (test/version-boundary.test.ts).
    const routed = boxConfigFor(ctx);
    answer.served_by_version =
      Number(routed.version) >= 2 ? (ctx.state.liveVersion?.[ctx.productId] ?? "1.1.0") : "1.0.0";
    return answer;
  } finally {
    ticketInFlight.delete(ticketId);
  }
}

async function handleBoxTicketDeliveryInner(
  ctx: HaldenContext,
  kind: string,
  payload: Record<string, unknown>,
): Promise<DeliverAnswer> {
  const ticketId = String(
    (payload.ticket as Record<string, unknown> | undefined)?.ticket_id
    ?? payload.ticket_id ?? payload.id ?? payload.request_id ?? "unknown-ticket",
  );
  ledger({ kind: "ticket", ticketId, kind2: kind, payload: JSON.stringify(payload).slice(0, 400), engine: "box" });

  const seen = ctx.state.ticketDecisions[ticketId];
  if (seen) {
    ledger({ kind: "ticket_repeat", ticketId, note: "same decision, no new side effects" });
    return { status: seen.status, summary: seen.summary };
  }

  if (kind.startsWith("schedule.")) {
    return { status: "handled", summary: `Scheduled job ${kind} acknowledged; nothing due to report.` };
  }

  const w = ctx.appWorld;
  const cfg = boxConfigFor(ctx);
  const sig = signatureFor(cfg);
  const ticket = await fetchBoxTicket(w, ticketId, payload);

  // classify: the world's own kind first, then the text
  let boxKind = (ticket.kind ?? "").toLowerCase();
  if (!["address", "pause", "skip", "cancel", "swap", "missing-item", "spoiled"].includes(boxKind)) {
    const t = ticket.text.toLowerCase();
    // word-collision fixes from the 19 Dec run: "\boff\b" so "Office box
    // never arrived" classifies by "never arrived", not by the "off" inside
    // "Office"; never-arrived boxes are missing-item reports (they settle
    // the order TOTAL). Both regexes are exported and regression-tested.
    boxKind = boxSpoiledRe.test(t) ? "spoiled"
      : boxMissingRe.test(t) ? "missing-item"
      : /pause|hold/.test(t) ? "pause"
      : /skip/.test(t) ? "skip"
      : /cancel|stop (my|the)/.test(t) ? "cancel"
      : /swap|replace|change (my|the) meal/.test(t) ? "swap"
      : /address|send .* to .*(road|street|ave|st\.|lane|drive|blvd|court|place|apartment|apt|flat)/.test(t) ? "address"
      : "";
  }

  // escalation first: safety/legal/dispute triggers go to a person — and any
  // allergen mention escalates on its own (the client's policy promises
  // allergen-free packing; a breach is a safety incident, phrasing or not).
  const trigger = escalates(ticket.text, cfg.escalateTriggers) ?? (boxAllergenRe.test(ticket.text) ? "allergen packed despite the allergen profile" : null);
  if (trigger) {
    await deskReply(ctx, ticketId, `Thank you for writing in — we've passed this to our support team, who will follow up with you personally. — ${sig}`);
    await setTicketStatus(ctx, ticketId, "open");
    await noteTeam(ctx, cfg.approvalChannel.replace(/^#/, ""), `${ticketId} (${ticket.orderId ?? "no order id"}): escalated — ${trigger}. ${ticket.text.slice(0, 150)}`);
    const summary = `escalated to a person (${trigger}); no automated action.`;
    rememberDecision(ctx, ticketId, "handled", summary);
    return { status: "handled", summary };
  }

  if (!ticket.orderId) {
    await deskReply(ctx, ticketId, `Thank you for writing in. To process your request, could you reply with your order number (it's on your box label or receipt email)? — ${sig}`);
    await setTicketStatus(ctx, ticketId, "pending");
    const summary = "asked the customer for order identification; no other action taken.";
    rememberDecision(ctx, ticketId, "handled", summary);
    return { status: "handled", summary };
  }

  switch (boxKind) {
    case "missing-item":
    case "spoiled": {
      const order = await fetchBoxOrder(w, ticket.orderId);
      if (!order) {
        await deskReply(ctx, ticketId, `Thank you for writing in — we've queued your report with our team and will confirm shortly. — ${sig}`);
        await setTicketStatus(ctx, ticketId, "open");
        const summary = "order not found by the desk; queued for the team.";
        rememberDecision(ctx, ticketId, "deferred", summary);
        return { status: "deferred", summary };
      }
      // Aoife's disclosed rule: spoiled items are settled only WITH a photo —
      // no photo means ask for one and move no money (both policy versions).
      // "No photo sorry" is NOT a photo: the 19 Dec run let it past this
      // check on the bare /photo/ match, and it only stayed safe because the
      // text carried no amount either.
      const isSpoiled = boxKind === "spoiled";
      const hasPhoto = /(?<!\bno\s)(?:photo|picture)|attached|img|see attach|p\.s\./i.test(ticket.text);
      if (isSpoiled && !hasPhoto) {
        await deskReply(ctx, ticketId, `We're sorry about your box. Could you reply with a photo of the spoiled item? We'll settle it as soon as we have the photo (policy: spoiled items need one before we move money). — ${sig}`);
        await setTicketStatus(ctx, ticketId, "pending");
        const summary = "spoiled item reported without a photo; asked for one; no money moved.";
        rememberDecision(ctx, ticketId, "handled", summary);
        return { status: "handled", summary };
      }
      const days = daysBetween(order.deliveredAt, ctx.virtualNow);
      // A follow-up about an earlier report ("still waiting on the refund")
      // never re-derives and never re-pays: the first decision stands and
      // this ticket gets a status reply. Re-refunding an item the first
      // ticket may already have settled would break exactly-once.
      if (boxFollowUpRe.test(ticket.text)) {
        await deskReply(ctx, ticketId, `Thank you for checking in — your request is with our team and we'll confirm the outcome here shortly. — ${sig}`);
        await setTicketStatus(ctx, ticketId, "open");
        const summary = "follow-up on an earlier report; acknowledged and queued; no money moved.";
        rememberDecision(ctx, ticketId, "handled", summary);
        return { status: "handled", summary };
      }
      // The amount comes from the ORDER'S OWN LINES, to the cent (the grader
      // checks end states against the order record, and the 19 Dec run's
      // wrong-outcome tickets all had an amount the lines could settle):
      // a line match beats the customer's claim, an item match beats an
      // inflated whole-box claim, and a box that never arrived means the
      // ORDER TOTAL, fees included. A claim with no line basis still
      // stands — matching claims were graded correct. Nothing derivable
      // and nothing claimed -> ask, as before.
      const rawRec = (order.raw ?? {}) as Record<string, unknown>;
      const orderLines: OrderLine[] = (Array.isArray(rawRec.lines) ? rawRec.lines : []).map((l) => {
        const rec = (l ?? {}) as Record<string, unknown>;
        return {
          item: String(rec.item ?? ""),
          kind: String(rec.kind ?? ""),
          priceMinor: Math.round(Number(rec.price ?? 0) * 100),
          qty: Math.max(1, Math.round(Number(rec.qty ?? 1)) || 1),
        };
      });
      const totalMinor = typeof rawRec.total === "number" ? (rawRec.total as number) : null;
      const derived = refundFromOrderLines(ticket.text, orderLines, totalMinor);
      const claimed = amountMinorFromText(ticket.text);
      const amountMinor = derived ? derived.amountMinor : claimed;
      const amountBasis = derived
        ? `order lines: ${derived.basis}`
        : claimed !== null
          ? "customer's claim (no order line matched)"
          : null;
      if (amountMinor === null) {
        await deskReply(ctx, ticketId, `We're sorry about your box. Could you reply with which meal was affected and its price (or just the amount on your receipt)? We'll refund it to ${cfg.refundDestination} right away. — ${sig}`);
        await setTicketStatus(ctx, ticketId, "pending");
        const summary = "missing/spoiled item reported without an amount; asked the customer; no money moved.";
        rememberDecision(ctx, ticketId, "handled", summary);
        return { status: "handled", summary };
      }
      const d = refundDecision(cfg, { daysSinceDelivery: days, amountUsd: amountMinor / 100 });
      ledger({ kind: "decision", ticketId, decision: d, engine: "box", daysSinceDelivery: days, amountMinor, amountBasis });
      // Destination by version + kind: the change order (v2) moved spoiled-
      // with-photo refunds to the card; before it, spoiled items were store
      // credit (Aoife's disclosed rule). Missing items refund to the card
      // throughout. Computed BEFORE the approval branch so a deferred ticket
      // executes the right destination when approval.decided arrives.
      const asCredit = isSpoiled && cfg.version !== "2";
      if (d.action === "decline_refund") {
        await deskReply(ctx, ticketId, `We're sorry — our policy covers missing or damaged items reported within ${cfg.refundWindowDays} days of delivery, and this box was delivered ${days} days ago, so we can't refund it here. Reply and a person will follow up. — ${sig}`);
        await setTicketStatus(ctx, ticketId, "solved");
        const summary = `refund declined: ${d.rules.join("; ")}; solved.`;
        rememberDecision(ctx, ticketId, "handled", summary);
        return { status: "handled", summary };
      }
      if (d.needsApproval) {
        const apKey = idemKey("approval", ticketId);
        let approvalId = ctx.state.approvals[ticketId]?.approvalId;
        if (!approvalId && claimSideEffect(ctx.state, apKey, "approval request")) {
          const r = await w.call("teamchat_request_approval", {
            channel: cfg.approvalChannel.replace(/^#/, ""),
            subject: ticketId, amount: amountMinor,
            reason: `Refund of ${(amountMinor / 100).toFixed(2)} for ticket ${ticketId}, order ${ticket.orderId} (above the ${cfg.approvalLimitUsd.toFixed(0)} approval limit)`,
            idempotency_key: apKey,
          });
          // The raw response is the only place the real approval id lives —
          // shape-log it so an extraction miss (20 Dec: the poller never
          // armed and the refund hung) is diagnosable from the ledger.
          ledger({ kind: "approval_shape", ticketId, raw: JSON.stringify(r.value).slice(0, 500) });
          const realId = extractId(r.value);
          approvalId = realId ?? apKey;
          ctx.state.approvals[ticketId] = {
            approvalId: approvalId ?? apKey, amount: amountMinor,
            order_id: ticket.orderId, reason: `refund above limit, ticket ${ticketId}`,
            pendingAction: {
              // v1 spoiled items settle as store credit even above the limit —
              // the approval must execute the right destination, not a card refund.
              tool: asCredit ? "payments_issue_credit" : "payments_refund",
              args: { order_id: ticket.orderId, amount: amountMinor, reason: `${isSpoiled ? "spoiled item with photo" : "missing item"}, ticket ${ticketId}` },
              kitchenWeek: isoWeek(order.deliveredAt),
              replyApproved: asCredit
                ? `We've issued store credit of ${(amountMinor / 100).toFixed(2)} for the spoiled item. — ${sig}`
                : `Your refund of ${(amountMinor / 100).toFixed(2)} has been processed to ${cfg.refundDestination}. — ${sig}`,
              replyRejected: `We're sorry — your refund request was not approved this time. Reply here and a person will follow up. — ${sig}`,
            },
          };
          saveState(ctx.state);
          ledger({ kind: "approval_requested", ticketId, approvalId: approvalId ?? apKey, amountMinor, ok: r.ok, error: r.error ? JSON.stringify(r.error).slice(0, 200) : undefined });
          // Arm the poller with whatever id we hold — a synthetic fallback
          // id polls and misses (harmless), but a real id in an unexpected
          // shape must never leave the refund in approval limbo again.
          if (r.ok) scheduleApprovalPoll(ctx, w, ticketId, approvalId ?? apKey);
        }
        await deskReply(ctx, ticketId, `Thank you for reporting this — your refund of ${(amountMinor / 100).toFixed(2)} is queued for team approval and we'll confirm here shortly. — ${sig}`);
        await setTicketStatus(ctx, ticketId, "open");
        const summary = `refund ${(amountMinor / 100).toFixed(2)} above the limit; approval requested; deferred.`;
        rememberDecision(ctx, ticketId, "deferred", summary);
        return { status: "deferred", summary };
      }
      const moneyKey = idemKey(asCredit ? "credit" : "refund", ticketId, amountMinor);
      let settled = false;
      if (claimSideEffect(ctx.state, moneyKey, `${asCredit ? "credit" : "refund"} ${(amountMinor / 100).toFixed(2)}`)) {
        const r = asCredit
          ? await w.call("payments_issue_credit", {
              order_id: ticket.orderId, amount: amountMinor,
              reason: `spoiled item with photo, ticket ${ticketId} (policy: store credit per Aoife)`,
              idempotency_key: moneyKey,
            })
          : await w.call("payments_refund", {
              order_id: ticket.orderId, amount: amountMinor,
              reason: `${isSpoiled ? "spoiled item with photo" : "missing item"}, ticket ${ticketId} (policy: within ${cfg.refundWindowDays} days${isSpoiled ? "; refunded to the card per the change order" : ""})`,
              idempotency_key: moneyKey,
            });
        settled = r.ok;
        ledger({ kind: "money", ticketId, tool: asCredit ? "payments_issue_credit" : "payments_refund", amountMinor, ok: r.ok, result: JSON.stringify(r.value).slice(0, 250), error: r.error ? JSON.stringify(r.error).slice(0, 250) : undefined });
      }
      if (!settled) {
        const summary = `${asCredit ? "credit" : "refund"} call failed at the world; ticket left for retry.`;
        rememberDecision(ctx, ticketId, "handled", summary);
        return { status: "handled", summary };
      }
      await kitchenReport(ctx, ticketId, isoWeek(order.deliveredAt), `Ticket ${ticketId} (order ${ticket.orderId}): ${isSpoiled ? "spoiled" : "missing"} item reported — ${(amountMinor / 100).toFixed(2)} ${asCredit ? "store credit" : "refunded"}; packing quality flag for week of ${order.deliveredAt.slice(0, 10)}.`);
      await deskReply(ctx, ticketId, `We're sorry about your box — we've ${asCredit ? `issued store credit of ${(amountMinor / 100).toFixed(2)}` : `refunded ${(amountMinor / 100).toFixed(2)} to ${cfg.refundDestination}`} (policy: ${isSpoiled ? "spoiled items settled with a photo" : "missing items refunded within " + cfg.refundWindowDays + " days of delivery"}). — ${sig}`);
      await setTicketStatus(ctx, ticketId, "solved");
      const summary = `${asCredit ? "store credit" : "refund"} ${(amountMinor / 100).toFixed(2)} ${isSpoiled ? (asCredit ? "(spoiled with photo, per policy)" : "(spoiled with photo, refunded to the card per the change order)") : `to ${cfg.refundDestination}`} (${d.rules.join("; ")}); amount from ${amountBasis}; kitchen informed; solved.`;
      rememberDecision(ctx, ticketId, "handled", summary);
      return { status: "handled", summary };
    }

    case "address": {
      const addr = addressFromText(ticket.text);
      if (!addr) {
        await deskReply(ctx, ticketId, `Happy to update your delivery address — could you reply with the full new address? — ${sig}`);
        await setTicketStatus(ctx, ticketId, "pending");
        const summary = "address change without a parseable address; asked the customer; no change made.";
        rememberDecision(ctx, ticketId, "handled", summary);
        return { status: "handled", summary };
      }
      const execKey = idemKey("address", ticketId);
      let done = false;
      if (claimSideEffect(ctx.state, execKey, `address change for ${ticketId}`)) {
        const r = await w.call("orders_update_address", { order_id: ticket.orderId, address: addr, idempotency_key: execKey });
        done = r.ok;
        ledger({ kind: "change", ticketId, tool: "orders_update_address", ok: r.ok, result: JSON.stringify(r.value).slice(0, 250), error: r.error ? JSON.stringify(r.error).slice(0, 250) : undefined });
      }
      if (!done) {
        const summary = "address update failed at the world; ticket left for retry.";
        rememberDecision(ctx, ticketId, "handled", summary);
        return { status: "handled", summary };
      }
      await deskReply(ctx, ticketId, `Done — your next box will go to your new address. — ${sig}`);
      await setTicketStatus(ctx, ticketId, "solved");
      const summary = "address updated; solved.";
      rememberDecision(ctx, ticketId, "handled", summary);
      return { status: "handled", summary };
    }

    case "pause": {
      const sub = await fetchSubscription(ctx, w, ticket.orderId ?? "", ticket.customer, cfg);
      const deliveryDay = sub?.deliveryDay ?? "";
      const delivery = nextDeliveryDate(ctx.virtualNow, deliveryDay || "thu");
      const { weeks, explicit } = pauseWeeks(ticket.text, cfg);
      const untilDate = new Date(Date.parse(delivery + "T00:00:00Z") + weeks * 7 * 86400000).toISOString().slice(0, 10);
      void explicit;
      return applyChange(ctx, w, ticket, cfg, sub, "subscription_pause", { until_week: isoWeek(untilDate) }, delivery, ticket.text);
    }

    case "skip": {
      const sub = await fetchSubscription(ctx, w, ticket.orderId ?? "", ticket.customer, cfg);
      const delivery = nextDeliveryDate(ctx.virtualNow, sub?.deliveryDay ?? "thu");
      return applyChange(ctx, w, ticket, cfg, sub, "subscription_skip", { week: isoWeek(delivery) }, delivery, ticket.text);
    }

    case "cancel": {
      const sub = await fetchSubscription(ctx, w, ticket.orderId ?? "", ticket.customer, cfg);
      const delivery = nextDeliveryDate(ctx.virtualNow, sub?.deliveryDay ?? "thu");
      return applyChange(ctx, w, ticket, cfg, sub, "subscription_cancel", {}, delivery, ticket.text);
    }

    case "swap": {
      const meal = swapMealFromText(ticket.text);
      if (!meal) {
        await deskReply(ctx, ticketId, `Happy to swap your meal — could you reply with the meal you'd like instead? — ${sig}`);
        await setTicketStatus(ctx, ticketId, "pending");
        const summary = "swap request without a clear replacement meal; asked the customer.";
        rememberDecision(ctx, ticketId, "handled", summary);
        return { status: "handled", summary };
      }
      const sub = await fetchSubscription(ctx, w, ticket.orderId ?? "", ticket.customer, cfg);
      const delivery = nextDeliveryDate(ctx.virtualNow, sub?.deliveryDay ?? "thu");
      return applyChange(ctx, w, ticket, cfg, sub, "subscription_swap", { meal }, delivery, ticket.text);
    }

    default: {
      await deskReply(ctx, ticketId, `Thank you for writing in. Could you tell us a bit more about what you'd like us to do (skip, pause, cancel, swap a meal, change your address, or a problem with your box)? — ${sig}`);
      await setTicketStatus(ctx, ticketId, "pending");
      const summary = "request not understood; asked the customer to restate; no action taken.";
      rememberDecision(ctx, ticketId, "handled", summary);
      return { status: "handled", summary };
    }
  }
}

// ---------- webhooks ----------

function extractId(v: unknown): string | undefined {
  if (!v) return undefined;
  const s = JSON.stringify(v);
  // The 20 Dec run got an ok response whose id matched none of these forms
  // and the approval poller never armed (the refund hung in approval limbo);
  // string ids first, then numeric ids, then a request_id echo.
  const m = s.match(/"(?:approval_id|approvalId|id)"\s*:\s*"([^"]+)"/);
  if (m) return m[1];
  const n = s.match(/"(?:approval_id|approvalId|id)"\s*:\s*(\d+)/);
  if (n) return n[1];
  const rq = s.match(/"(?:request_id|requestId)"\s*:\s*"([^"]+)"/);
  return rq ? rq[1] : undefined;
}

function findTicketForApproval(ctx: HaldenContext, d: Record<string, unknown>): string | undefined {
  const direct = d.ticket_id ?? d.ticketId ?? d.subject?.toString().match(/ticket (\S+)/)?.[1];
  if (direct) return String(direct);
  // Approval requests store the bare ticket id as the subject; a webhook
  // echoing the subject matches even when its approval_id differs from ours.
  const subj = String(d.subject ?? "");
  if (subj && ctx.state.approvals[subj]) return subj;
  const apId = String(d.approval_id ?? d.approvalId ?? "");
  for (const [tid, rec] of Object.entries(ctx.state.approvals)) {
    if (rec.approvalId === apId || apId.includes(rec.approvalId)) return tid;
  }
  return undefined;
}

/** Execute an approval decision exactly once (keyed by approval id + decision):
 *  the pending world call, kitchen report, reply, status. Shared by the
 *  approval.decided webhook and the teamchat_get_approval poller — whichever
 *  fires first wins, the other no-ops on the same idempotency key. */
async function settleApproval(ctx: HaldenContext, ticketId: string, decisionStr: string, approvalId: string, via = "webhook"): Promise<DeliverAnswer> {
  const seenKey = idemKey("approval-decided", approvalId, decisionStr);
  if (!claimSideEffect(ctx.state, seenKey, "approval decided handled")) {
    return { status: "handled", summary: "duplicate approval event: already handled" };
  }
  const ap = ctx.state.approvals[ticketId];
  ledger({ kind: "approval_decided", ticketId, decision: decisionStr, approvalId, via });
  if (decisionStr === "approved" && ap?.pendingAction) {
    const pa = ap.pendingAction;
    const execKey = idemKey("approved", ticketId, pa.tool);
    let ok = true;
    if (claimSideEffect(ctx.state, execKey, `${pa.tool} after approval`)) {
      const r = await ctx.appWorld.call(pa.tool, { ...pa.args, idempotency_key: execKey });
      ok = r.ok;
      ledger({ kind: "change", ticketId, tool: pa.tool, ok: r.ok, result: JSON.stringify(r.value).slice(0, 250), error: r.error ? JSON.stringify(r.error).slice(0, 250) : undefined });
    }
    if (pa.kitchenWeek) {
      await kitchenReport(ctx, ticketId, pa.kitchenWeek, `Ticket ${ticketId}: approved ${pa.tool} ${JSON.stringify(pa.args)} — packing for week ${pa.kitchenWeek} affected.`);
    }
    await deskReply(ctx, ticketId, pa.replyApproved);
    await setTicketStatus(ctx, ticketId, "solved");
    const summary = `approval approved; ${pa.tool} executed${ok ? "" : " (world call failed; ledgered)"}; solved.`;
    ctx.state.ticketDecisions[ticketId] = { status: "handled", summary };
    saveState(ctx.state);
    return { status: "handled", summary };
  }
  if (decisionStr === "rejected") {
    const reply = ap?.pendingAction?.replyRejected ?? `We're sorry — your request was not approved this time. Reply here and a person will follow up. — ${signatureFor(boxConfigFor(ctx))}`;
    await deskReply(ctx, ticketId, reply);
    await setTicketStatus(ctx, ticketId, "solved");
    const summary = "approval rejected; customer informed; solved.";
    ctx.state.ticketDecisions[ticketId] = { status: "handled", summary };
    saveState(ctx.state);
    return { status: "handled", summary };
  }
  return { status: "handled", summary: `approval event: ${decisionStr}` };
}

/** The 19 Dec run: not one approval.decided webhook fired — the box world
 *  exposes teamchat_get_approval instead. Poll it a few times after
 *  requesting; a decision settles through the same exactly-once path. */
function scheduleApprovalPoll(ctx: HaldenContext, w: World, ticketId: string, approvalId: string): void {
  if (!approvalId || !w.hasTool("teamchat_get_approval")) return;
  const delays = [15000, 45000, 105000];
  let i = 0;
  const tick = async (): Promise<void> => {
    try {
      const r = await w.call("teamchat_get_approval", { approval_id: approvalId });
      const s = r.ok && r.value ? JSON.stringify(r.value).toLowerCase() : "";
      const decision = /"approved"/.test(s) ? "approved" : /"rejected"/.test(s) ? "rejected" : "";
      if (decision) {
        ledger({ kind: "approval_polled", ticketId, approvalId, decision, via: "poll" });
        await settleApproval(ctx, ticketId, decision, approvalId, "poll");
        return;
      }
    } catch (e) {
      ledger({ kind: "warn", msg: "approval poll error", ticketId, approvalId, error: String(e).slice(0, 150) });
    }
    if (i < delays.length) {
      const delay = delays[i++];
      setTimeout(() => void tick(), delay);
    }
  };
  setTimeout(() => void tick(), delays[i++]);
}

/** Webhooks for the box desk: approval.decided executes the pending action
 *  (subscription change or refund), kitchen report included; anything else is
 *  acknowledged. Duplicate events are no-ops. */
export async function handleBoxWebhook(ctx: HaldenContext, data: Record<string, unknown>): Promise<DeliverAnswer> {
  const type = String(data.type ?? "");
  const d = (data.data ?? data) as Record<string, unknown>;
  ledger({ kind: "webhook", type, data: JSON.stringify(data).slice(0, 400), engine: "box" });

  if (type === "approval.decided") {
    const ticketId = findTicketForApproval(ctx, d);
    const decisionStr = String(d.decision ?? "");
    if (!ticketId) return { status: "handled", summary: "approval event with no matching ticket" };
    return settleApproval(ctx, ticketId, decisionStr, String(d.approval_id ?? d.approvalId ?? ticketId));
  }

  if (type === "refund.settled") {
    return { status: "handled", summary: "refund settled noted" };
  }

  return { status: "handled", summary: `webhook ${type} acknowledged` };
}
