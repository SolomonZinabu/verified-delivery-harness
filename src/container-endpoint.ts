import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "./env.js";
import { writeFileSync } from "node:fs";

/** Register a SECOND endpoint (container-test) and store its one-time relay key
 *  in data/container-relay-key.txt (gitignored; never printed). Prints only ids. */

const transport = new StreamableHTTPClientTransport(new URL(config.authorUrl), {
  requestInit: { headers: { Authorization: `Bearer ${config.authorKey}` } },
});
const client = new Client({ name: "container-endpoint", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);
const call = async (name: string, args: Record<string, unknown>) => {
  const res = await client.callTool({ name, arguments: args });
  return (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
};

const reg = await call("endpoint_register", {
  name: "solomons-harness-container",
  description: "Container smoke-test copy of solomons-harness (OCI image test)",
  contract_id: "factory",
  transport: "relay",
  idempotency_key: "container-endpoint-" + new Date().toISOString().slice(0, 10),
});
const j = JSON.parse(reg || "{}");
const agentId = String(j.agent_id ?? j.id ?? "");
const relayKey = String(j.relay_key ?? "");
if (!agentId || !relayKey) {
  console.error("registration failed:", reg.slice(0, 300));
  process.exit(1);
}
writeFileSync("data/container-relay-key.txt", relayKey, { encoding: "utf8" });
console.log("registered agent:", agentId, "| relay key stored in data/container-relay-key.txt (value withheld)");
await client.close();
process.exit(0);
