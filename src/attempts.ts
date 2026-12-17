import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "./env.js";
const t = new StreamableHTTPClientTransport(new URL(config.authorUrl), { requestInit: { headers: { Authorization: `Bearer ${config.authorKey}` } } });
const c = new Client({ name: "attempts", version: "0" }, { capabilities: {} });
await c.connect(t);
const res = await c.callTool({ name: "my_agent_scenarios", arguments: {} });
const text = (res.content as any[]).find((x: any) => x.type === "text")!.text as string;
const j = JSON.parse(text);
for (const a of j.assigned || []) {
  if (a.scenario_id === "halden-trail") console.log(JSON.stringify({ attempts: a.agent_attempts, used: a.agent_attempts_used, left: a.agent_attempts_left, blocked: a.blocked }));
}
await c.close();
process.exit(0);
