/** The 19 Dec storm taught this the hard way: a relay reconnect under an
 *  in-flight handler closed the old client, and finished answers died with
 *  it (59 lost replies, 147 platform timeouts). These tests pin the fix: a
 *  reply retries against the CURRENT connection and lands after a
 *  reconnect; terminal errors stop immediately. */
import "./set-test-ledger-dir.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { relayInternals } from "../src/relay.js";

type FakeClient = { callTool: (p: { name: string; arguments?: unknown }) => Promise<unknown> };

test("reply retry: a reply that dies with the old client lands on the new one", async () => {
  const calls: string[] = [];
  const dead: FakeClient = {
    callTool: async () => { throw new Error("Not connected"); },
  };
  const live: FakeClient = {
    callTool: async (p) => { calls.push(p.name); return { content: [] }; },
  };
  relayInternals.setClient(dead as never);
  const delivered = relayInternals.replyWithRetry("relay-test-1", { output: { status: "handled" } });
  await new Promise((r) => setTimeout(r, 100)); // first attempt fails, backoff begins
  relayInternals.setClient(live as never); // the loop reconnects
  await delivered;
  assert.deepEqual(calls, ["endpoint_reply"]);
  relayInternals.setClient(null);
});

test("reply retry: terminal errors (run closed / message gone) stop immediately", async () => {
  const gone: FakeClient = {
    callTool: async () => { throw new Error("HTTP 401: unauthorized"); },
  };
  relayInternals.setClient(gone as never);
  const t0 = Date.now();
  await relayInternals.replyWithRetry("relay-test-2", { output: {} });
  assert.ok(Date.now() - t0 < 2000, "terminal error must not walk the backoff ladder");
  relayInternals.setClient(null);
});
