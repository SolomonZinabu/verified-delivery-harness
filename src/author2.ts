import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "./env.js";

/** One-shot: endpoint perspective — list our endpoints, their runs, run a health check. */

const transport = new StreamableHTTPClientTransport(new URL(config.authorUrl), {
  requestInit: { headers: { Authorization: `Bearer ${config.authorKey}` } },
});
const client = new Client({ name: "author-probe2", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);
const call = async (name: string, args: Record<string, unknown>) => {
  const res = await client.callTool({ name, arguments: args });
  return (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
};

const mine = JSON.parse((await call("my_endpoints", {})) || "{}");
const agents = (mine.agents || mine.endpoints || mine.data || []) as Array<Record<string, unknown>>;
const asRec = (x: unknown) => x as Record<string, unknown>;
console.log("ENDPOINTS:", JSON.stringify(agents.map(a => ({ id: a.agent_id ?? a.id, name: a.name, status: a.status, transport: a.transport, contract: a.contract_id ?? (a.contract ? (asRec(a.contract).id as string) : null), health: a.last_health_check ?? a.health })), null, 1));

const first = agents[0];
const agentId = String(first?.agent_id ?? first?.id ?? "");
if (agentId) {
  const runs = await call("endpoint_runs", { agent_id: agentId });
  console.log("\nENDPOINT RUNS:\n", runs.slice(0, 2000));
  const health = await call("endpoint_check", { endpoint_id: agentId });
  console.log("\nHEALTH CHECK:\n", health.slice(0, 800));
}
await client.close();
process.exit(0);
