import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "./env.js";

/** Health + contract check against the CONTAINER-test endpoint
 *  (agent 470a0d4e…, running in Docker with its own relay key). */

const AGENT_ID = process.argv[2] ?? "470a0d4e-dc3f-43d3-bc8f-8d9d44eec31d";

const transport = new StreamableHTTPClientTransport(new URL(config.authorUrl), {
  requestInit: { headers: { Authorization: `Bearer ${config.authorKey}` } },
});
const client = new Client({ name: "container-check", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);
const call = async (name: string, args: Record<string, unknown>) => {
  const res = await client.callTool({ name, arguments: args });
  return (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
};

const health = await call("endpoint_check", { endpoint_id: AGENT_ID });
console.log("HEALTH:", health.slice(0, 200));

const contract = await call("endpoint_check_contract", { agent_id: AGENT_ID, idempotency_key: "container-contract-" + Date.now() });
console.log("\nCONTRACT CHECK:", contract.slice(0, 2500));

await client.close();
process.exit(0);
