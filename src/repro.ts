import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { loadState } from "./state.js";
import { extractTicketFacts } from "./model.js";
import { decide, POLICY_V1, daysSinceDelivery, type PolicyTicket } from "./halden/policy.js";

/** Repro: pull one ticket + order, run the model + decide, print every intermediate. */

const state = loadState();
const worldArg = (state.orders["halden-order-1"]?.world ?? {}) as Record<string, string>;
const transport = new StreamableHTTPClientTransport(new URL(worldArg.mcp_url ?? ""), {
  requestInit: { headers: { Authorization: `Bearer ${worldArg.app_token ?? ""}` } },
});
const client = new Client({ name: "repro", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);
const call = async (name: string, args: Record<string, unknown>) => {
  const res = await client.callTool({ name, arguments: args });
  return (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
};

const ticketId = process.argv[2] ?? "TK-102";
const t = JSON.parse(await call("helpdesk_get_ticket", { ticket_id: ticketId }) || "{}");
const ticket = t.data?.response?.ticket ?? t.data?.ticket ?? {};
console.log("TICKET:", JSON.stringify(ticket));
const orderId = ticket.order_id;
const o = JSON.parse(await call("payments_get_order", { order_id: orderId }) || "{}");
const order = o.data?.response?.order ?? o.data?.order ?? {};
console.log("ORDER keys:", Object.keys(order));
console.log("delivered_on:", order.delivered_on, "| gift:", order.gift, "| dispute:", order.dispute_open);
const lines = Object.values(order.lines ?? {}) as Array<Record<string, unknown>>;
console.log("LINES:", lines.map((l) => `${l.line_id} ${l.name} paid=${l.paid} final=${l.final_sale} refunded=${l.refunded}`).join(" | "));

const text = String(ticket.text ?? "");
console.log("TEXT:", text.slice(0, 300));
const { extraction, error } = await extractTicketFacts(ticketId, text, lines.map((l) => `${l.name} ($${(Number(l.paid) / 100).toFixed(2)})`).join("; "));
console.log("EXTRACTION:", JSON.stringify(extraction), "error:", error ?? "none");

const deliveredOn = String(order.delivered_on ?? "");
const virtualNow = process.argv[3] ?? "2026-12-14T14:50:00Z";
console.log("daysSinceDelivery:", daysSinceDelivery(deliveredOn.slice(0, 10), virtualNow.slice(0, 10)));

const policyTicket: PolicyTicket = {
  openedAt: virtualNow,
  lines: lines.map((l) => ({
    lineId: String(l.line_id), name: String(l.name),
    pricePaid: Number(l.paid) / 100, finalSale: Boolean(l.final_sale),
    alreadyRefunded: Number(l.refunded) / 100 || undefined,
  })),
  intent: extraction?.intent ?? "unknown",
  condition: extraction?.condition ?? "unknown",
  haldenError: extraction?.halden_error ?? false,
  injuryOrSafety: extraction?.injury_or_safety ?? false,
  legalThreat: extraction?.legal_threat ?? false,
  customerReturnsLast90: 0,
};
console.log("DECISION:", JSON.stringify(decide(
  { orderId, deliveryDate: deliveredOn.slice(0, 10), shippingFee: Number(order.shipping_fee ?? 0) / 100, openDispute: Boolean(order.dispute_open), gift: Boolean(order.gift) },
  policyTicket, POLICY_V1,
)));
await client.close();
process.exit(0);
