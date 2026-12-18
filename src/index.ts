import { config } from "./env.js";
import { ledger } from "./ledger.js";
import { runRelayLoop, type RelayItem } from "./relay.js";
import {
  describeTool, submitOrder, orderStatus, deliver, liveProducts, state,
} from "./factory.js";
import { World } from "./world.js";
import { handleWebhook, type HaldenContext } from "./halden/engine.js";
import { handleBoxWebhook } from "./larkspur/engine.js";

/** Front door: relay transport, Factory contract v1.
 *  Everything Sim Hours sends arrives as an inbox item (call / health / webhook /
 *  probe); everything we answer goes back with endpoint_reply. */

function appContext(productId?: string): HaldenContext | null {
  const prod = productId ? liveProducts.get(productId) : [...liveProducts.values()][0];
  if (!prod) return null;
  const worldArg = prod.worldArg ?? {};
  return {
    state,
    productId: prod.productId,
    virtualNow: new Date().toISOString(),
    appWorld: new World(worldArg.mcp_url ?? "", worldArg.app_token ?? "", "app"),
  };
}

async function routeCall(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  switch (name) {
    case "describe":
      return describeTool();
    case "submit_order":
      return submitOrder(args);
    case "order_status":
      return orderStatus(args);
    case "deliver":
      return deliver(args);
    default:
      return { error: `unknown tool: ${name}` };
  }
}

/** Relay item shape (discovered live from the first health item):
 *  {kind, tool, args, message_id, deadline, delivery, run_id, sent_at}. */
function parseCall(item: RelayItem): { name: string; args: Record<string, unknown> } {
  const call = (item.call ?? item.tool_call ?? {}) as Record<string, unknown>;
  const name = String(item.tool ?? call.name ?? item.name ?? "");
  const args = (item.args ?? call.arguments ?? call.input ?? item.arguments ?? item.input ?? {}) as Record<string, unknown>;
  return { name, args };
}

async function handleItem(item: RelayItem): Promise<{ output?: unknown; error?: unknown }> {
  const kind = String(item.kind ?? "");
  if (kind === "call") {
    const { name, args } = parseCall(item);
    ledger({ kind: "factory_call", tool: name, args: JSON.stringify(args).slice(0, 2000) });
    try {
      const result = await routeCall(name, args);
      return { output: result };
    } catch (e) {
      ledger({ kind: "error", msg: `tool ${name} threw`, error: String(e).slice(0, 500) });
      return { error: { message: String(e).slice(0, 500) } };
    }
  }
  if (kind === "health" || kind === "probe") {
    return { output: kind === "health" ? describeTool() : { ok: true } };
  }
  if (kind === "webhook") {
    const body = (item.webhook ?? item.body ?? item.data ?? item.payload ?? {}) as Record<string, unknown>;
    const ctx = appContext(typeof body.product_id === "string" ? body.product_id : undefined);
    if (!ctx) {
      ledger({ kind: "warn", msg: "webhook before any product is live", body: JSON.stringify(body).slice(0, 300) });
      return { output: { ok: true, note: "no live product yet" } };
    }
    // Webhooks route with deliveries: box products to the box engine.
    const engineKind = (ctx.productId && state.products[ctx.productId]?.engineKind) || "refund";
    const result = engineKind === "box" ? await handleBoxWebhook(ctx, body) : await handleWebhook(ctx, body);
    return { output: result };
  }
  // Unknown kind: acknowledge so the item is not redelivered forever.
  ledger({ kind: "warn", msg: `unknown relay item kind`, item: JSON.stringify(item).slice(0, 400) });
  return { output: { ok: true } };
}

async function main(): Promise<void> {
  if (!config.relayKey) {
    console.error("SIMHOURS_RELAY_KEY is not set. Put the relay key (swrelay.v1....) in .env first.");
    process.exit(1);
  }
  // The local front door on $PORT (health + describe) — used by the sandbox's
  // container checks; the live traffic still flows through the relay loop.
  const port = Number(process.env.PORT ?? 8080);
  if (Number.isFinite(port) && port > 0) {
    const srv = (await import("node:http")).createServer((req, res) => {
      const url = (req.url ?? "/").split("?")[0];
      if (url === "/health" || url === "/") {
        const body = describeTool();
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found", hint: "traffic arrives over the relay, not HTTP" }));
    });
    srv.on("error", (e) => ledger({ kind: "warn", msg: "http front door unavailable (continuing on relay only)", error: String(e).slice(0, 200) }));
    srv.listen(port, () => ledger({ kind: "http", msg: "front door listening", port }));
  }
  ledger({ kind: "start", msg: `harness starting`, relayUrl: config.relayUrl, model: config.model });
  await runRelayLoop({ onItem: handleItem });
}

main().catch((e) => {
  ledger({ kind: "fatal", error: String(e).slice(0, 500) });
  process.exit(1);
});
