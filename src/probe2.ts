import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "./env.js";

/** Reproduce the hang: poll -> ack + reply -> poll again, with visible timing. */

function textOf(res: { content?: Array<{ type?: string; text?: string }> }): string {
  return res.content?.find((c) => c.type === "text")?.text ?? "(no text)";
}

const t0 = Date.now();
const log = (m: string) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);

const transport = new StreamableHTTPClientTransport(new URL(config.relayUrl), {
  requestInit: { headers: { Authorization: `Bearer ${config.relayKey}` } },
});
const client = new Client({ name: "probe2", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);
log("connected");

// poll 1
let res = await client.callTool({ name: "endpoint_inbox_next", arguments: { wait_s: 3 } });
const txt = textOf(res as never);
log(`poll1 -> ${txt.slice(0, 200)}`);
const parsed = JSON.parse(txt);
const item = parsed.item ?? parsed;
if (item && item.message_id) {
  log(`item: kind=${item.kind} tool=${item.tool}`);
  const ack = await client.callTool({ name: "endpoint_inbox_ack", arguments: { message_id: item.message_id } });
  log(`ack -> ${textOf(ack as never).slice(0, 120)}`);
  const reply = await client.callTool({
    name: "endpoint_reply",
    arguments: {
      message_id: item.message_id,
      output: {
        contract_version: "1", name: "verified-delivery-harness", version: "0.1.0",
        harnesses: ["probe"], models: ["probe"],
      },
    },
  });
  log(`reply -> ${textOf(reply as never).slice(0, 200)}`);

  // poll 2 — the one that may hang
  log("polling again (wait_s 3)...");
  try {
    res = await client.callTool({ name: "endpoint_inbox_next", arguments: { wait_s: 3 } });
    log(`poll2 -> ${textOf(res as never).slice(0, 200)}`);
  } catch (e) {
    log(`poll2 THREW: ${String(e).slice(0, 200)}`);
  }
  // poll 3
  log("polling a third time (wait_s 2)...");
  try {
    res = await client.callTool({ name: "endpoint_inbox_next", arguments: { wait_s: 2 } });
    log(`poll3 -> ${textOf(res as never).slice(0, 200)}`);
  } catch (e) {
    log(`poll3 THREW: ${String(e).slice(0, 200)}`);
  }
}
await client.close();
log("done");
process.exit(0);
