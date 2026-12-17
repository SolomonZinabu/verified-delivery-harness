import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "./env.js";

/** One-shot: try to start a halden-trail endpoint run for the assignment.
 *  Refusal is free and informative; acceptance gives the proven harness a real shift. */

const transport = new StreamableHTTPClientTransport(new URL(config.authorUrl), {
  requestInit: { headers: { Authorization: `Bearer ${config.authorKey}` } },
});
const client = new Client({ name: "author-start", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);
const call = async (name: string, args: Record<string, unknown>) => {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
  return { ok: res.isError !== true, text };
};

const mine = JSON.parse((await call("my_endpoints", {})).text || "{}");
const agents = (mine.agents || mine.endpoints || mine.data || []) as Array<Record<string, unknown>>;
const agentId = String(agents[0]?.agent_id ?? agents[0]?.id ?? "");
console.log("agent:", agentId);

const idem = "start-" + Date.now();
let r = await call("endpoint_run_start", {
  agent_id: agentId,
  scenario_id: "halden-trail",
  assignment_id: "7a243195-b2b5-4e63-b48c-8d0961ebd4ed",
  idempotency_key: idem,
});
console.log("\nWITH assignment_id:", r.ok ? "OK" : "REFUSED", "\n", r.text.slice(0, 900));

if (!r.ok) {
  const r2 = await call("endpoint_run_start", {
    agent_id: agentId,
    scenario_id: "halden-trail",
    idempotency_key: idem + "-p",
  });
  console.log("\nWITHOUT assignment_id (practice):", r2.ok ? "OK" : "REFUSED", "\n", r2.text.slice(0, 900));
}
await client.close();
process.exit(0);
