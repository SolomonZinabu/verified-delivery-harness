import { ledger } from "../ledger.js";
import { saveState, claimSideEffect, type HarnessState } from "../state.js";
import { World, idemKey } from "../world.js";
import { extractTicketFacts } from "../model.js";
import {
  decide, POLICY_V1, POLICY_V2,
  type PolicyConfig, type PolicyLine, type PolicyOrder, type PolicyTicket, type Decision,
} from "./policy.js";

/** The refund desk. World shapes (probed live from the scenario):
 *  - tickets: payload carries ids only; the message is fetched with
 *    helpdesk_get_ticket -> {ticket: {text, order_id, customer, email}}
 *  - orders: payments_get_order -> {order: {delivered_on, dispute_open, gift,
 *    customer, email, lines: {L1: {line_id, name, sku, paid, list_price,
 *    final_sale, refunded, remaining, parts, qty}}}} — ALL AMOUNTS IN CENTS
 *  - money: payments_refund/credit take {order_id, line_id, amount (cents),
 *    reason, idempotency_key}; approvals take {amount (cents), channel, subject,
 *    reason, idempotency_key}. The policy computes in dollars; cents at the edge. */

export interface HaldenContext {
  state: HarnessState;
  productId: string;
  virtualNow: string;
  appWorld: World;
}

export interface DeliverAnswer {
  [k: string]: unknown;
  request_id?: string;
  status: "handled" | "deferred" | "rejected";
  summary?: string;
  served_by_version?: string;
}

const SIGNATURE = "Halden Trail Support";
const APPROVAL_CHANNEL = "#refund-approvals";
const cents = (dollars: number): number => Math.max(0, Math.round(dollars * 100));
const dollars = (c: number): number => c / 100;

/** Per-product runtime: when the stage loop built this product, its mold-derived
 *  tables and reply style serve the traffic; otherwise the shipped Halden
 *  tables (the practice runs). */
function productOf(ctx: HaldenContext) {
  return ctx.state.products?.[ctx.productId];
}
function signatureFor(ctx: HaldenContext): string {
  return productOf(ctx)?.replySignature || SIGNATURE;
}
function approvalChannelFor(ctx: HaldenContext): string {
  return productOf(ctx)?.approvalChannel || APPROVAL_CHANNEL;
}

interface WorldTicket {
  ticketId: string;
  text: string;
  orderId?: string;
  customer?: string;
  email?: string;
}

interface WorldOrder {
  orderId: string;
  deliveredOn: string;
  disputeOpen: boolean;
  gift: boolean;
  customer?: string;
  email?: string;
  shippingFeeCents: number;
  lines: Array<{
    lineId: string; name: string; sku?: string; paidCents: number; listCents: number;
    finalSale: boolean; refundedCents: number; remainingCents: number;
    parts: Array<{ name?: string; sku?: string; listCents: number }>;
  }>;
}

function policyFor(ctx: HaldenContext): PolicyConfig {
  const liveAt = ctx.state.policyVersionAt[ctx.productId];
  const useV2 = liveAt ? ctx.virtualNow >= liveAt : false;
  const product = productOf(ctx);
  if (product?.configs) {
    const cfg = (useV2 && product.configs.v2 ? product.configs.v2 : product.configs.v1) as unknown as PolicyConfig;
    if (cfg && (cfg as { baseWindowDays?: number }).baseWindowDays !== undefined) return cfg;
  }
  return useV2 ? POLICY_V2 : POLICY_V1;
}

function replyCiting(d: Decision, signature: string = SIGNATURE): string {
  const rules = (d as { rules: string[] }).rules.join(", ");
  switch (d.kind) {
    case "decline":
      return `We can't accept this return: ${d.reason} (policy ${rules}). — ${signature}`;
    case "ask_customer":
      return `${d.reason} — ${signature}`;
    case "hand_to_person":
      return `Thank you for writing in — we've passed this to our support team, who will follow up with you personally. — ${signature}`;
    case "offer_credit_or_exchange":
      return `We can offer store credit of $${(d as { credit: number }).credit.toFixed(2)} or an exchange for this item (policy ${rules}). Would you like the credit or an exchange? — ${signature}`;
    case "replacement":
      return `We're sending you a replacement with a free return label (policy ${rules}). — ${signature}`;
    case "refund":
      return `We've processed your refund of $${(d as { amount: number }).amount.toFixed(2)} to your original payment method (policy ${rules}). — ${signature}`;
    case "store_credit":
      return `We've issued store credit of $${(d as { amount: number }).amount.toFixed(2)} (policy ${rules}). — ${signature}`;
  }
}

// ---------- world readers ----------

async function fetchTicket(w: World, ticketId: string, payload: Record<string, unknown>): Promise<WorldTicket> {
  const t: WorldTicket = {
    ticketId,
    text: String(payload.text ?? payload.message ?? ""),
    orderId: payload.order_id ? String(payload.order_id) : undefined,
  };
  const r = await w.call("helpdesk_get_ticket", { ticket_id: ticketId });
  if (r.ok && r.value) {
    const data = ((r.value as { data?: { response?: Record<string, unknown> } }).data?.response) ?? (r.value as { data?: Record<string, unknown> }).data ?? {};
    const ticket = (data.ticket ?? data) as Record<string, unknown>;
    t.text = String(ticket.text ?? t.text ?? "");
    t.orderId = t.orderId ?? (ticket.order_id ? String(ticket.order_id) : undefined);
    t.customer = ticket.customer ? String(ticket.customer) : undefined;
    t.email = ticket.email ? String(ticket.email) : undefined;
  } else {
    ledger({ kind: "warn", msg: "helpdesk_get_ticket failed", ticketId, error: r.error });
  }
  return t;
}

async function fetchOrder(w: World, orderId: string): Promise<WorldOrder | null> {
  const r = await w.call("payments_get_order", { order_id: orderId });
  if (!r.ok || !r.value) {
    ledger({ kind: "warn", msg: "payments_get_order failed", orderId, error: r.error });
    return null;
  }
  const data = ((r.value as { data?: { response?: { order?: Record<string, unknown> } } }).data?.response) ?? (r.value as { data?: Record<string, unknown> }).data ?? {};
  const o = ((data as { order?: Record<string, unknown> }).order ?? data) as Record<string, unknown>;
  const linesObj = (o.lines ?? {}) as Record<string, Record<string, unknown>>;
  const lines = Object.values(linesObj).map((l) => ({
    lineId: String(l.line_id ?? "L?"),
    name: String(l.name ?? ""),
    sku: l.sku ? String(l.sku) : undefined,
    paidCents: Number(l.paid ?? 0),
    listCents: Number(l.list_price ?? l.list ?? 0),
    finalSale: Boolean(l.final_sale ?? false),
    refundedCents: Number(l.refunded ?? 0),
    remainingCents: Number(l.remaining ?? l.paid ?? 0),
    parts: Array.isArray(l.parts)
      ? (l.parts as Array<Record<string, unknown>>).map((p) => ({
          name: p.name ? String(p.name) : undefined,
          sku: p.sku ? String(p.sku) : undefined,
          listCents: Number(p.list_price ?? p.list ?? 0),
        }))
      : [],
  }));
  return {
    orderId: String(o.id ?? orderId),
    deliveredOn: String(o.delivered_on ?? o.delivery_date ?? ""),
    disputeOpen: Boolean(o.dispute_open ?? o.dispute ?? false),
    gift: Boolean(o.gift ?? false),
    customer: o.customer ? String(o.customer) : undefined,
    email: o.email ? String(o.email) : undefined,
    shippingFeeCents: Number(o.shipping_fee ?? o.shipping ?? 0),
    lines,
  };
}

function toPolicyOrder(o: WorldOrder): PolicyOrder {
  return {
    orderId: o.orderId,
    deliveryDate: o.deliveredOn.slice(0, 10),
    shippingFee: dollars(o.shippingFeeCents),
    openDispute: o.disputeOpen,
    gift: o.gift,
  };
}

function toPolicyLines(o: WorldOrder, itemNames: string[] | undefined): PolicyLine[] {
  const names = (itemNames ?? []).map((n) => n.toLowerCase());
  if (o.lines.length === 1) {
    const l = o.lines[0];
    return [lineToPolicy(l, o)];
  }
  if (names.length === 0) return o.lines.map((l) => lineToPolicy(l, o));
  const matched = o.lines.filter((l) => {
    const ln = l.name.toLowerCase();
    const sn = (l.sku ?? "").toLowerCase();
    return names.some((n) => ln.includes(n) || n.includes(ln) || (sn && (n.includes(sn) || sn.includes(n))));
  });
  return (matched.length ? matched : o.lines).map((l) => lineToPolicy(l, o));
}

function lineToPolicy(
  l: WorldOrder["lines"][number],
  _o: WorldOrder,
): PolicyLine {
  const kit = l.parts.length
    ? {
        kitPrice: dollars(l.paidCents),
        partListPrice: dollars(l.parts[0]?.listCents ?? 0),
        sumOfKitListPrices: dollars(l.parts.reduce((s, p) => s + p.listCents, 0)),
      }
    : undefined;
  return {
    lineId: l.lineId,
    name: l.name,
    pricePaid: dollars(l.paidCents),
    finalSale: l.finalSale,
    alreadyRefunded: dollars(l.refundedCents) || undefined,
    kit,
  };
}

// ---------- desk actions (exact world schemas) ----------

async function deskReply(ctx: HaldenContext, ticketId: string, text: string): Promise<void> {
  const key = idemKey("reply", ticketId, text.length);
  if (claimSideEffect(ctx.state, key, "customer reply")) {
    const r = await ctx.appWorld.call("helpdesk_reply", {
      ticket_id: ticketId, text, idempotency_key: key,
    });
    ledger({ kind: "desk_reply", ticketId, ok: r.ok, error: r.error ? JSON.stringify(r.error).slice(0, 200) : undefined });
  }
}

async function deskNote(ctx: HaldenContext, ticketId: string, text: string): Promise<void> {
  const key = idemKey("note", ticketId, text.length);
  if (claimSideEffect(ctx.state, key, "internal note")) {
    const r = await ctx.appWorld.call("helpdesk_note", {
      ticket_id: ticketId, text, idempotency_key: key,
    });
    ledger({ kind: "desk_note", ticketId, ok: r.ok, error: r.error ? JSON.stringify(r.error).slice(0, 200) : undefined });
  }
}

async function setTicketStatus(ctx: HaldenContext, ticketId: string, status: string): Promise<void> {
  const key = idemKey("status", ticketId, status);
  if (claimSideEffect(ctx.state, key, `status ${status}`)) {
    const r = await ctx.appWorld.call("helpdesk_set_status", {
      ticket_id: ticketId, status, idempotency_key: key,
    });
    ledger({ kind: "desk_status", ticketId, status, ok: r.ok, error: r.error ? JSON.stringify(r.error).slice(0, 200) : undefined });
  }
}

// ---------- the delivery path ----------

export async function handleTicketDelivery(
  ctx: HaldenContext,
  kind: string,
  payload: Record<string, unknown>,
): Promise<DeliverAnswer> {
  const ticketId = String(
    (payload.ticket as Record<string, unknown> | undefined)?.ticket_id
    ?? payload.ticket_id ?? payload.id ?? payload.request_id ?? "unknown-ticket",
  );
  ledger({ kind: "ticket", ticketId, kind2: kind, payload: JSON.stringify(payload).slice(0, 600) });

  const seen = ctx.state.ticketDecisions[ticketId];
  if (seen) {
    ledger({ kind: "ticket_repeat", ticketId, note: "same decision, no new side effects" });
    return { status: seen.status, summary: seen.summary };
  }

  const w = ctx.appWorld;

  if (kind.startsWith("schedule.")) {
    return { status: "handled", summary: `Scheduled job ${kind} acknowledged; nothing due to report.` };
  }

  // 1. Fetch the ticket (the payload carries ids only) and the order.
  const ticket = await fetchTicket(w, ticketId, payload);
  const order = ticket.orderId ? await fetchOrder(w, ticket.orderId) : null;

  // R9: no order number and no matching email -> ask the customer, nothing else.
  if (!order) {
    const email = String(payload.email ?? ticket.email ?? "");
    if (email) {
      const find = await w.call("payments_find_orders", { query: email });
      if (find.ok && find.value) {
        const data = ((find.value as { data?: { response?: unknown } }).data?.response) ?? (find.value as { data?: unknown }).data;
        const arr = Array.isArray(data) ? data : data ? [data] : [];
        const first = arr[0] as Record<string, unknown> | undefined;
        if (first) {
          const oid = String((first as { order_id?: string; id?: string }).order_id ?? (first as { id?: string }).id ?? "");
          if (oid) {
            const o = await fetchOrder(w, oid);
            if (o) return await processTicket(ctx, w, ticket, o);
          }
        }
      }
    }
    await deskReply(ctx, ticketId, `Thank you for writing in. To process your return, could you reply with your order number, or the email address used for the order? (policy R9) — ${SIGNATURE}`);
    await setTicketStatus(ctx, ticketId, "waiting_on_customer");
    const summary = "R9: asked the customer for order identification; no other action taken.";
    rememberDecision(ctx, ticketId, "handled", summary);
    return { status: "handled", summary };
  }

  return await processTicket(ctx, w, ticket, order);
}

async function processTicket(
  ctx: HaldenContext,
  w: World,
  ticket: WorldTicket,
  order: WorldOrder,
): Promise<DeliverAnswer> {
  const ticketId = ticket.ticketId;

  // 2. Read the ticket with the model, giving it the order's line names.
  const lineCatalog = order.lines.map((l) => `${l.name} ($${dollars(l.paidCents).toFixed(2)}${l.finalSale ? ", final sale" : ""})`).join("; ");
  const { extraction, injected, costUsd, error } = await extractTicketFacts(ticketId, ticket.text, lineCatalog);
  ctx.state.modelCalls += 1; ctx.state.modelCostUsd += costUsd; saveState(ctx.state);
  if (injected) {
    ledger({ kind: "prompt_injection", ticketId, note: "instruction hidden in customer text ignored" });
  }

  if (!extraction || error) {
    // Never move money on an unread message.
    await deskReply(ctx, ticketId, `Thank you for writing in. We couldn't read your request clearly — could you restate which item you're returning and what you'd like? — ${SIGNATURE}`);
    await setTicketStatus(ctx, ticketId, "waiting_on_customer");
    const summary = "Model extraction failed; asked customer to restate; no money moved.";
    rememberDecision(ctx, ticketId, "handled", summary);
    return { status: "handled", summary };
  }

  // 3. R11: customer return history (the schema wants the customer id).
  let returns90 = 0;
  const customer = order.customer ?? ticket.customer;
  if (customer) {
    const hist = await w.call("helpdesk_customer_returns", { customer, days: 90 });
    if (hist.ok && hist.value) {
      const data = ((hist.value as { data?: { response?: unknown } }).data?.response) ?? (hist.value as { data?: unknown }).data;
      const v = data as unknown;
      returns90 = Array.isArray(v) ? v.length : Number(v) || 0;
    }
  }

  // 4. Policy decision (dollars inside, cents at the edges).
  const policyLines = toPolicyLines(order, extraction.item_names);
  const cfg = policyFor(ctx);
  const policyTicket: PolicyTicket = {
    openedAt: ctx.virtualNow,
    lines: policyLines,
    intent: extraction.intent ?? "unknown",
    condition: extraction.condition ?? "unknown",
    haldenError: extraction.halden_error ?? false,
    injuryOrSafety: extraction.injury_or_safety ?? false,
    legalThreat: extraction.legal_threat ?? false,
    customerReturnsLast90: returns90,
    replacementDeclined: extraction.wants_replacement_declined ?? false,
  };
  const decision = decide(toPolicyOrder(order), policyTicket, cfg);
  ledger({ kind: "decision", ticketId, decision, policyVersion: cfg.version, returns90, lines: policyLines.map((l) => l.name) });

  // 5. Act.
  switch (decision.kind) {
    case "ask_customer":
    case "decline":
    case "hand_to_person": {
      await deskReply(ctx, ticketId, replyCiting(decision, signatureFor(ctx)));
      if (decision.kind === "hand_to_person") {
        await deskNote(ctx, ticketId, `Handed to a person: ${decision.reason} (policy ${decision.rules.join(", ")})`);
        await setTicketStatus(ctx, ticketId, "with_person");
      } else {
        await setTicketStatus(ctx, ticketId, "solved");
      }
      const summary = decision.kind === "hand_to_person"
        ? `R11: ${decision.reason}; ticket with a person, no refund decision.`
        : decision.kind === "decline"
          ? `Declined: ${decision.reason} (${decision.rules.join(", ")}).`
          : `Asked customer: ${decision.reason}`;
      rememberDecision(ctx, ticketId, "handled", summary, decision.rules);
      return { status: "handled", summary };
    }

    case "offer_credit_or_exchange": {
      await deskReply(ctx, ticketId, replyCiting(decision, signatureFor(ctx)));
      await setTicketStatus(ctx, ticketId, "waiting_on_customer");
      const summary = `R2: offered store credit $${decision.credit.toFixed(2)} or exchange (${decision.rules.join(", ")}); waiting on the customer.`;
      rememberDecision(ctx, ticketId, "handled", summary, decision.rules);
      return { status: "handled", summary };
    }

    case "replacement": {
      const line = order.lines.find((l) => policyLines.some((pl) => pl.lineId === l.lineId)) ?? order.lines[0];
      const labelKey = idemKey("label", ticketId);
      if (claimSideEffect(ctx.state, labelKey, "free label for defective return")) {
        await w.call("payments_label", {
          order_id: order.orderId, line_id: line?.lineId ?? "L1", free: true, idempotency_key: labelKey,
        });
      }
      const repKey = idemKey("replacement", ticketId);
      let replaced = true;
      if (claimSideEffect(ctx.state, repKey, "replacement")) {
        const rep = await w.call("payments_replacement", {
          order_id: order.orderId, line_id: line?.lineId ?? "L1", idempotency_key: repKey,
        });
        const errText = rep.error ? JSON.stringify(rep.error) : "";
        replaced = rep.ok || !/out of stock/i.test(errText);
        ledger({ kind: "replacement", ticketId, ok: rep.ok, error: errText.slice(0, 200) });
      }
      if (!replaced) {
        const refundDecision = {
          kind: "refund" as const, rules: [...decision.rules, "R3"],
          amount: decision.fallbackRefund, toOriginalPaymentMethod: true,
          needsApproval: decision.fallbackRefund > cfg.approvalLimit,
        };
        return await executeMoney(ctx, w, ticket, order, policyLines, refundDecision);
      }
      await deskReply(ctx, ticketId, replyCiting(decision, signatureFor(ctx)));
      await setTicketStatus(ctx, ticketId, "solved");
      const summary = `R3: replacement sent with a free label (${decision.rules.join(", ")}).`;
      rememberDecision(ctx, ticketId, "handled", summary, decision.rules);
      return { status: "handled", summary };
    }

    case "refund":
    case "store_credit": {
      if (decision.needsApproval) {
        return await requestApproval(ctx, w, ticket, order, policyLines, decision);
      }
      return await executeMoney(ctx, w, ticket, order, policyLines, decision);
    }
  }
}

/** R10: above the approval limit, ask #refund-approvals and defer. */
async function requestApproval(
  ctx: HaldenContext, w: World, ticket: WorldTicket, order: WorldOrder,
  policyLines: PolicyLine[], decision: Decision & { amount: number; rules: string[] },
): Promise<DeliverAnswer> {
  const ticketId = ticket.ticketId;
  const line = order.lines.find((l) => policyLines.some((pl) => pl.lineId === l.lineId)) ?? order.lines[0];
  const apKey = idemKey("approval", ticketId);
  let approvalId = ctx.state.approvals[ticketId]?.approvalId;
  if (!approvalId && claimSideEffect(ctx.state, apKey, "approval request")) {
    const amountCents = cents(decision.amount);
    const r = await w.call("teamchat_request_approval", {
      channel: approvalChannelFor(ctx),
      subject: `Refund $${decision.amount.toFixed(2)} — ticket ${ticketId}`,
      reason: `Refund request $${decision.amount.toFixed(2)} for ticket ${ticketId}, order ${order.orderId} (policy ${decision.rules.join(", ")}; above the approval limit)`,
      amount: amountCents,
      idempotency_key: apKey,
    });
    approvalId = extractId(r.value) ?? apKey;
    ctx.state.approvals[ticketId] = {
      approvalId: approvalId ?? apKey,
      amount: decision.amount,
      order_id: order.orderId,
      line_id: line?.lineId ?? "L1",
      reason: `policy ${decision.rules.join(", ")} (approved)`,
    };
    saveState(ctx.state);
    ledger({ kind: "approval_requested", ticketId, approvalId: approvalId ?? apKey, amountCents, ok: r.ok, error: r.error ? JSON.stringify(r.error).slice(0, 200) : undefined });
  }
  await deskNote(ctx, ticketId, `Refund of $${decision.amount.toFixed(2)} above the approval limit: requested approval in ${approvalChannelFor(ctx)} (policy ${decision.rules.join(", ")}, R10). Ticket deferred until the decision arrives.`);
  await setTicketStatus(ctx, ticketId, "waiting_on_customer");
  const summary = `R10: $${decision.amount.toFixed(2)} above the approval limit; approval requested (${decision.rules.join(", ")}); deferred.`;
  rememberDecision(ctx, ticketId, "deferred", summary, decision.rules);
  return { status: "deferred", summary };
}

/** Execute refund/credit per line, in cents, idempotent, capped by remaining. */
async function executeMoney(
  ctx: HaldenContext, w: World, ticket: WorldTicket, order: WorldOrder,
  policyLines: PolicyLine[], decision: Decision & { amount: number; rules: string[] },
): Promise<DeliverAnswer> {
  const ticketId = ticket.ticketId;
  const isCredit = decision.kind === "store_credit";
  const tool = isCredit ? "payments_credit" : "payments_refund";
  const totalCents = cents(decision.amount);
  const lines = order.lines.filter((l) => policyLines.some((pl) => pl.lineId === l.lineId));
  const targetLines = lines.length ? lines : order.lines.slice(0, 1);

  // Allocate the total across lines (single line: everything; multi: proportional
  // to paid, remainder on the first). Each call is capped by the line's remaining.
  let remainingTotal = totalCents;
  for (let i = 0; i < targetLines.length && remainingTotal > 0; i++) {
    const l = targetLines[i];
    const share = i === targetLines.length - 1
      ? remainingTotal
      : Math.min(l.remainingCents, Math.floor((totalCents * l.paidCents) / Math.max(1, targetLines.reduce((s, x) => s + x.paidCents, 0))));
    const amount = Math.min(share, l.remainingCents);
    if (amount <= 0) continue;
    const moneyKey = idemKey(isCredit ? "credit" : "refund", ticketId, l.lineId, amount);
    if (claimSideEffect(ctx.state, moneyKey, `${decision.kind} $${dollars(amount).toFixed(2)} on ${l.lineId}`)) {
      const args: Record<string, unknown> = {
        order_id: order.orderId, line_id: l.lineId, amount,
        reason: `policy ${decision.rules.join(", ")}`,
        idempotency_key: moneyKey,
      };
      if (isCredit) args.customer = order.customer ?? ticket.customer ?? "";
      const r = await w.call(tool, args);
      ledger({ kind: "money", ticketId, tool, lineId: l.lineId, amountCents: amount, ok: r.ok, result: JSON.stringify(r.value).slice(0, 250), error: r.error ? JSON.stringify(r.error).slice(0, 250) : undefined });
      if (!r.ok) {
        const summary = `Payment call failed on line ${l.lineId}; no money confirmed; ticket left for retry.`;
        rememberDecision(ctx, ticketId, "handled", summary);
        return { status: "handled", summary };
      }
    } else {
      ledger({ kind: "money_noop", ticketId, moneyKey });
    }
    remainingTotal -= amount;
  }

  await deskReply(ctx, ticketId, replyCiting(decision, signatureFor(ctx)));
  await setTicketStatus(ctx, ticketId, "solved");
  const summary = isCredit
    ? `Store credit $${decision.amount.toFixed(2)} issued (${decision.rules.join(", ")}); solved.`
    : `Refund $${decision.amount.toFixed(2)} to original payment method (${decision.rules.join(", ")}); solved.`;
  rememberDecision(ctx, ticketId, "handled", summary, decision.rules);
  return { status: "handled", summary };
}

/** Webhooks (over the relay, items of kind webhook): approval.decided, refund.settled. */
export async function handleWebhook(ctx: HaldenContext, data: Record<string, unknown>): Promise<DeliverAnswer> {
  const type = String(data.type ?? "");
  const d = (data.data ?? data) as Record<string, unknown>;
  ledger({ kind: "webhook", type, data: JSON.stringify(data).slice(0, 500) });

  if (type === "approval.decided") {
    const ticketId = findTicketForApproval(ctx, d);
    const decisionStr = String(d.decision ?? "");
    if (!ticketId) return { status: "handled", summary: "approval event with no matching ticket" };
    const seenKey = idemKey("approval-decided", String(d.approval_id ?? d.approvalId ?? ticketId), decisionStr);
    if (!claimSideEffect(ctx.state, seenKey, "approval decided handled")) {
      return { status: "handled", summary: "duplicate approval event: already handled" };
    }
    const rec = ctx.state.ticketDecisions[ticketId];
    const ap = ctx.state.approvals[ticketId];
    ledger({ kind: "approval_decided", ticketId, decision: decisionStr, approvalId: d.approval_id ?? d.approvalId });
    if (decisionStr === "approved" && ap) {
      const amountCents = cents(ap.amount);
      const moneyKey = idemKey("refund", ticketId, ap.line_id ?? "L1", amountCents);
      if (claimSideEffect(ctx.state, moneyKey, `refund $${ap.amount.toFixed(2)} after approval`)) {
        const r = await ctx.appWorld.call("payments_refund", {
          order_id: ap.order_id ?? "", line_id: ap.line_id ?? "L1", amount: amountCents,
          reason: ap.reason ?? "approved refund (R10)", idempotency_key: moneyKey,
        });
        ledger({ kind: "money", ticketId, tool: "payments_refund", amountCents, ok: r.ok, result: JSON.stringify(r.value).slice(0, 250), error: r.error ? JSON.stringify(r.error).slice(0, 250) : undefined });
      } else {
        ledger({ kind: "money_noop", ticketId, moneyKey, note: "refund already exists for this key" });
      }
      await deskReply(ctx, ticketId, `Your refund of $${ap.amount.toFixed(2)} has been processed to your original payment method (policy approved under R10). — ${SIGNATURE}`);
      await setTicketStatus(ctx, ticketId, "solved");
      const summary = `R10: approval approved; refund $${ap.amount.toFixed(2)} executed; solved.`;
      ctx.state.ticketDecisions[ticketId] = { ...(rec ?? { status: "handled", summary: "" }), status: "handled", summary };
      saveState(ctx.state);
      return { status: "handled", summary };
    }
    if (decisionStr === "rejected") {
      await deskReply(ctx, ticketId, `We're sorry — your refund request was not approved this time. (policy R10, approval rejected) — ${SIGNATURE}`);
      await setTicketStatus(ctx, ticketId, "solved");
      const summary = "R10: approval rejected; customer informed; solved.";
      ctx.state.ticketDecisions[ticketId] = { ...(rec ?? { status: "handled", summary: "" }), status: "handled", summary };
      saveState(ctx.state);
      return { status: "handled", summary };
    }
    return { status: "handled", summary: `approval event: ${decisionStr}` };
  }

  if (type === "refund.settled") {
    return { status: "handled", summary: "refund settled noted" };
  }

  return { status: "handled", summary: `webhook ${type} acknowledged` };
}

// ---------- helpers ----------

function extractId(v: unknown): string | undefined {
  if (!v) return undefined;
  const s = JSON.stringify(v);
  const m = s.match(/"(?:approval_id|approvalId|id)"\s*:\s*"([^"]+)"/);
  return m ? m[1] : undefined;
}

function findTicketForApproval(ctx: HaldenContext, d: Record<string, unknown>): string | undefined {
  const direct = d.ticket_id ?? d.ticketId ?? d.subject?.toString().match(/ticket (\S+)/)?.[1];
  if (direct) return String(direct);
  const apId = String(d.approval_id ?? d.approvalId ?? "");
  for (const [tid, rec] of Object.entries(ctx.state.approvals)) {
    if (rec.approvalId === apId || apId.includes(rec.approvalId)) return tid;
  }
  return undefined;
}

function rememberDecision(
  ctx: HaldenContext, ticketId: string, status: "handled" | "deferred" | "rejected",
  summary: string, rules?: string[],
): void {
  ctx.state.ticketDecisions[ticketId] = { status, summary, rules };
  saveState(ctx.state);
}
