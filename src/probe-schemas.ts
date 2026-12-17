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
const tools = await client.listTools();
for (const t of tools.tools.filter((t) => /payments_(refund|credit|exchange|replacement|label|find_orders)|teamchat_post|policy_|view|ask_person/.test(t.name))) {
  const s = t.inputSchema as { required?: string[]; properties?: Record<string, unknown> };
  const req = (s.required ?? []).join(",");
  const props = Object.entries(s.properties ?? {}).map(([k, v]) => `${k}:${JSON.stringify(v).slice(0, 80)}`);
  console.log(`${t.name} | required: ${req}`);
  for (const p of props) console.log(`    ${p}`);
}
await client.close();
process.exit(0);
