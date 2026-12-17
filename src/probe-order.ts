import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { loadState } from "./state.js";

const state = loadState();
const worldArg = (state.orders["halden-order-1"]?.world ?? {}) as Record<string, string>;
const transport = new StreamableHTTPClientTransport(new URL(worldArg.mcp_url ?? ""), {
  requestInit: { headers: { Authorization: `Bearer ${worldArg.app_token ?? ""}` } },
});
const client = new Client({ name: "probe", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);

const r1 = await client.callTool({ name: "payments_get_order", arguments: { order_id: "HO-131" } });
const t1 = (r1.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
console.log("ORDER HO-131:", t1.slice(0, 1400));

const r2 = await client.callTool({ name: "policy_list", arguments: {} });
const t2 = (r2.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
console.log("\nPOLICY_LIST:", t2.slice(0, 500));

await client.close();
process.exit(0);
