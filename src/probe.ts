import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "./env.js";

/** One-shot inbox probe: connect, poll once (short wait), print the raw result.
 *  Never acks, never replies — purely diagnostic. Prints no secrets. */

function strip(text: string | undefined): string {
  if (text === undefined) return "(no text content)";
  // redact anything that looks like a key, just in case
  return text.replace(/swrelay\.[A-Za-z0-9._-]+/g, "swrelay.<redacted>").slice(0, 1500);
}

const transport = new StreamableHTTPClientTransport(new URL(config.relayUrl), {
  requestInit: { headers: { Authorization: `Bearer ${config.relayKey}` } },
});
const client = new Client({ name: "probe", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);
console.log("probe: connected");

const res = await client.callTool({ name: "endpoint_inbox_next", arguments: { wait_s: 5 } });
const text = (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text;
console.log("probe: inbox_next result ->", strip(text));
console.log("probe: isError =", res.isError === true);

await client.close();
process.exit(0);
