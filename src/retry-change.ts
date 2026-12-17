import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ledger } from "./ledger.js";
import { loadState, saveState } from "./state.js";

/** One-shot: report the halden-change-1 order live (it failed mid-run due to a
 *  bad arg + a crash), then set the policy switch time in state.json. */

const state = loadState();
const rec = state.orders["halden-change-1"];
if (!rec || !rec.world) {
  console.error("halden-change-1 not in state");
  process.exit(1);
}
const worldArg = rec.world as Record<string, string>;

const transport = new StreamableHTTPClientTransport(new URL(worldArg.mcp_url), {
  requestInit: { headers: { Authorization: `Bearer ${worldArg.factory_token}` } },
});
const client = new Client({ name: "change-retry", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);

const res = await client.callTool({
  name: "report_change_live",
  arguments: { order_id: "halden-change-1", version: "1.1.0" },
});
const text = (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
ledger({ kind: "report_change_live_retry", result: text.slice(0, 300) });
console.log("report_change_live ->", text.slice(0, 300));

if (res.isError !== true) {
  rec.markedComplete = true;
  rec.state = "live";
  rec.release = { version: "1.1.0" };
  state.liveVersion["halden-order-1"] = "1.1.0";
  state.policyVersionAt["halden-order-1"] = rec.virtualNow ?? "2026-12-14T20:00:00Z";
  saveState(state);
  console.log("state updated: liveVersion 1.1.0, policy switches at", rec.virtualNow);
} else {
  console.log("report_change_live FAILED — state left unchanged");
}
await client.close();
process.exit(0);
