import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { loadState } from "./state.js";

/** Probe the world's helpdesk tools to learn the exact arg shapes and errors. */

const state = loadState();
const rec = state.orders["halden-order-1"];
const worldArg = (rec?.world ?? {}) as Record<string, string>;

const transport = new StreamableHTTPClientTransport(new URL(worldArg.mcp_url ?? ""), {
  requestInit: { headers: { Authorization: `Bearer ${worldArg.app_token ?? ""}` } },
});
const client = new Client({ name: "world-probe", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);

const call = async (name: string, args: Record<string, unknown>) => {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
  console.log(`\n=== ${name} ${JSON.stringify(args).slice(0, 120)}`);
  console.log("isError:", res.isError === true, "->", text.slice(0, 700));
};

// list tools with their schemas
const tools = await client.listTools();
for (const t of tools.tools.filter(t => /helpdesk|payments_get_order|teamchat_request/.test(t.name))) {
  console.log(`\nTOOL ${t.name}: ${JSON.stringify(t.inputSchema).slice(0, 600)}`);
}

await call("helpdesk_get_ticket", { ticket_id: "TK-131" });
await call("helpdesk_reply", { ticket_id: "TK-131", message: "probe reply" });
await call("helpdesk_set_status", { ticket_id: "TK-131", status: "solved" });

await client.close();
process.exit(0);
