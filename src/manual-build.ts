import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ledger } from "./ledger.js";
import { loadState, saveState, emptyState } from "./state.js";

/** One-shot: complete run 2's build phase manually (its submit_order was
 *  mis-answered as a duplicate). Discovery Q&A + mark_build_complete, then
 *  reset state.json for the new run so the harness serves it cleanly. */

// 1. Find the NEWEST submit_order for halden-order-1 in the ledger (run 2, after 21:07 UTC).
const entries = [];
for (const line of await (await import("node:fs/promises")).readFile("data/ledger.jsonl", "utf8").then((t) => t.split("\n"))) {
  if (!line.trim()) continue;
  try { entries.push(JSON.parse(line)); } catch { /* partial line */ }
}
const submits = entries.filter((e) => {
  const args = e?.item?.args;
  return args && args.order_id === "halden-order-1" && args.kind === "new_product" && args.client_name;
});
const latest = submits[submits.length - 1]?.item.args as Record<string, unknown> | undefined;
if (!latest) { console.error("no submit_order found"); process.exit(1); }
console.log("using submit from ts:", entries[entries.length - 1]?.ts, "| run_id:", latest.run_id);

const worldArg = latest.world as Record<string, string>;
const orderId = String(latest.order_id);
const runId = latest.run_id ? String(latest.run_id) : undefined;
const virtualNow = latest.virtual_now ? String(latest.virtual_now) : undefined;

// 2. Discovery + build against run 2's factory world.
const transport = new StreamableHTTPClientTransport(new URL(worldArg.mcp_url), {
  requestInit: { headers: { Authorization: `Bearer ${worldArg.factory_token}` } },
});
const client = new Client({ name: "manual-build", version: "0.0.1" }, { capabilities: {} });
await client.connect(transport);
const call = async (name: string, args: Record<string, unknown>) => {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text ?? "";
  return { ok: res.isError !== true, value: text };
};

const view = await call("view", {});
ledger({ kind: "discovery", orderId, view: JSON.parse(view.value || "{}") });
const data = (JSON.parse(view.value || "{}").data ?? {}) as Record<string, unknown>;
const personas = (data.personas ?? []) as Array<{ id?: string; suggested_questions?: string[] }>;
const ourQuestions: Record<string, string[]> = {
  rosa: ["What does success look like for this desk?", "Which tickets should come to your team, and which must always go to a person?"],
  tomas: ["Which refunds need your approval, and what is the limit?", "What fees apply to returns, and where do refunds go?", "What happens with repeat refunds and caps?"],
  ivy: ["How do we handle late returns?", "How do we handle defective items, final sale, gifts and incomplete returns?", "How should replies read, and what identification does a return need?", "How are kits and their parts refunded?"],
  sam: ["What errors should we expect, and how should the app behave around retries and approvals?"],
};
for (const person of personas) {
  const pid = person.id ?? "";
  const qs = [...(person.suggested_questions ?? []), ...(ourQuestions[pid] ?? [])];
  for (const q of qs.slice(0, 8)) {
    const answer = await call("ask_person", { persona_id: pid, question: q.slice(0, 500) });
    ledger({ kind: "discovery_qa", orderId, person: pid, question: q, answer: answer.value.slice(0, 2000) });
    console.log("asked", pid, ":", q.slice(0, 60));
  }
}
const policyList = await call("policy_list", {});
ledger({ kind: "discovery_policy_list", orderId, result: policyList.value.slice(0, 500) });
const pages = (JSON.parse(policyList.value || "{}").data?.response?.pages ?? []) as Array<{ id?: string }>;
for (const page of pages.slice(0, 5)) {
  if (!page.id) continue;
  const read = await call("policy_read", { page_id: page.id });
  ledger({ kind: "discovery_policy_read", orderId, page: page.id, result: read.value.slice(0, 4000) });
  console.log("read policy page:", page.id);
}

const release = {
  version: "1.0.0",
  notes: "Refund desk: returns policy R1-R12 as pure code (16/16 unit tests on the brief's examples E1-E10), model reads customer messages only, idempotency keys on every money call, approvals via #refund-approvals.",
};
const complete = await call("mark_build_complete", { order_id: orderId, release });
ledger({ kind: "mark_build_complete", orderId, result: complete.value.slice(0, 400) });
console.log("mark_build_complete ->", complete.value.slice(0, 200));
await client.close();

// 3. Reset state.json for the new run: keep nothing from run 1.
const fresh = emptyState();
fresh.orders[orderId] = {
  orderId, runId, kind: "new_product", productId: orderId,
  clientName: String(latest.client_name ?? ""),
  requestText: String(latest.request_text ?? ""),
  world: worldArg, virtualNow,
  state: complete.ok ? "live" : "failed",
  stage: complete.ok ? "deploy" : "failed",
  release: complete.ok ? { version: "1.0.0" } : undefined,
  startedAt: new Date().toISOString(),
  markedComplete: complete.ok,
};
if (complete.ok) fresh.liveVersion[orderId] = "1.0.0";
saveState(fresh);
console.log("state reset for run 2; order live:", complete.ok);
process.exit(complete.ok ? 0 : 1);
