import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "./env.js";

/** One-shot: talk to Sim Hours' author control plane (/api/mcp/author) with the
 *  personal token, to discover tools and the ids we need for endpoint_run_start.
 *  Read-only: lists tools, endpoints, scenarios/assignments. Prints no secrets. */

if (!config.authorKey) {
  console.error("SIMHOURS_AUTHOR_KEY missing from .env");
  process.exit(1);
}

const transport = new StreamableHTTPClientTransport(new URL(config.authorUrl), {
  requestInit: { headers: { Authorization: `Bearer ${config.authorKey}` } },
});
const client = new Client({ name: "author-probe", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);

const tools = await client.listTools();
const names = tools.tools.map((t) => t.name);
console.log("TOOL COUNT:", names.length);
console.log("RUN/ENDPOINT/ASSIGNMENT TOOLS:");
for (const t of tools.tools) {
  if (/endpoint|scenario|assignment|run_start|my_/.test(t.name)) {
    console.log(`- ${t.name}: ${JSON.stringify(t.inputSchema?.properties ? Object.keys(t.inputSchema.properties) : t.inputSchema).slice(0, 300)}`);
  }
}

const call = async (name: string, args: Record<string, unknown>) => {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
  return text;
};

// Endpoints we own (need the agent_id for endpoint_run_start).
try {
  const mine = await call("my_endpoints", {});
  console.log("\nMY ENDPOINTS:\n", mine.slice(0, 1200));
} catch (e) {
  console.log("my_endpoints failed:", String(e).slice(0, 200));
}

// Assigned scenarios (need the assignment_id for halden-trail).
for (const cand of ["my_agent_scenarios", "my_scenarios", "my_assignments", "scenario_list"]) {
  if (!names.includes(cand)) continue;
  try {
    const s = await call(cand, {});
    console.log(`\n${cand}:\n`, s.slice(0, 1500));
  } catch (e) {
    console.log(cand, "failed:", String(e).slice(0, 150));
  }
}

await client.close();
process.exit(0);
