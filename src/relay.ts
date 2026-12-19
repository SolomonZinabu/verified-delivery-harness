import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "./env.js";
import { ledger } from "./ledger.js";

/** The front door's outbound half: connect to Sim Hours' relay MCP server,
 *  loop endpoint_inbox_next -> endpoint_inbox_ack -> handle -> endpoint_reply.
 *  Nothing is signed over the relay; the Bearer relay key is the auth. */

export type RelayItem = {
  message_id?: string;
  kind?: "call" | "health" | "webhook" | "probe" | string;
  [k: string]: unknown;
};

export interface RelayHandlers {
  onItem(item: RelayItem): Promise<{ output?: unknown; error?: unknown }>;
}

function textContent(result: unknown): unknown {
  const r = result as { content?: Array<{ type?: string; text?: string }> };
  const text = r?.content?.find((c) => c.type === "text")?.text;
  if (text === undefined) return result;
  try { return JSON.parse(text); } catch { return text; }
}

async function connectRelay(): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(config.relayUrl), {
    requestInit: { headers: { Authorization: `Bearer ${config.relayKey}` } },
  });
  const client = new Client(
    { name: config.harnessName, version: config.harnessVersion },
    { capabilities: {} },
  );
  await client.connect(transport);
  return client;
}

/** Race a promise against a deadline; on timeout close the transport so the
 *  pending call rejects. A wedged long-poll is the one failure mode that
 *  otherwise stays silent: Sim Hours only delivers items into an actively
 *  returning poll, so a hung poll means every later check/run is dropped. */
function withPollWatchdog<T>(p: Promise<T>, ms: number, onHang: () => Promise<void>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      void onHang().catch(() => { /* close errors surface via the raced promise */ });
      reject(new Error(`poll watchdog fired after ${ms}ms`));
    }, ms);
  });
  return Promise.race([p, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}

/** The live relay connection, updated on every reconnect. */
let currentClient: Client | null = null;

/** Answer an inbox item on the CURRENT connection, retrying through
 *  reconnects with backoff. In the 19 Dec storm the loop reconnected under
 *  in-flight handlers and their one-shot replies died with the old client —
 *  dozens of answered items timed out that way. Auth failures and gone
 *  messages are terminal (the run has ended; retrying cannot help). */
async function replyWithRetry(messageId: string | undefined, reply: { output?: unknown; error?: unknown }): Promise<void> {
  const delays = [500, 1000, 2000, 4000, 8000, 15000, 30000, 30000, 30000, 30000];
  for (let i = 0; i <= delays.length; i++) {
    const c = currentClient;
    if (c) {
      try {
        await c.callTool({ name: "endpoint_reply", arguments: { message_id: messageId, ...reply } });
        ledger({ kind: "relay_reply", messageId, attempts: i + 1, reply });
        return;
      } catch (e) {
        const msg = String(e);
        if (/401|403|unauthorized|invalid.*key|unknown message|not found|expired/i.test(msg)) {
          ledger({ kind: "error", msg: "reply terminal (run closed or message gone)", messageId, error: msg.slice(0, 200) });
          return;
        }
        ledger({ kind: "warn", msg: "endpoint_reply failed; retrying on the live connection", messageId, attempt: i + 1, error: msg.slice(0, 200) });
      }
    }
    if (i < delays.length) await new Promise((r) => setTimeout(r, delays[i]));
  }
  ledger({ kind: "error", msg: "reply abandoned after retries", messageId });
}

/** Main relay loop. Reconnects on transport errors and wedged polls; exits only on fatal auth errors. */
export async function runRelayLoop(handlers: RelayHandlers): Promise<never> {
  const WAIT_S = 20;
  for (;;) {
    let client: Client;
    try {
      client = await connectRelay();
      currentClient = client;
      ledger({ kind: "relay", msg: "connected to relay" });
    } catch (e) {
      const msg = String(e);
      if (/401|403|unauthorized|invalid.*key/i.test(msg)) {
        ledger({ kind: "error", msg: "relay rejected the key — check SIMHOURS_RELAY_KEY", error: msg.slice(0, 300) });
        throw e;
      }
      ledger({ kind: "warn", msg: "relay connect failed; retrying in 5s", error: msg.slice(0, 300) });
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }

    try {
      for (;;) {
        // Long poll: wait up to WAIT_S for the next item (spec allows 0-25).
        // Watchdog: a poll must return within WAIT_S + 15s, else the session is
        // wedged -> close + reconnect (fresh sessions reliably receive pending items).
        const next = await withPollWatchdog(
          client.callTool({ name: "endpoint_inbox_next", arguments: { wait_s: WAIT_S } }),
          (WAIT_S + 15) * 1000,
          async () => { try { await client.close(); } catch { /* already dead */ } },
        );
        const parsed = textContent(next);
        if (typeof parsed === "string" || parsed === null || parsed === undefined) continue;
        let item = parsed as RelayItem & { item?: unknown };
        // The inbox wraps the payload: {"item": {...}} (or {"item": null} when empty).
        if (item.item !== null && item.item !== undefined && typeof item.item === "object") {
          item = item.item as RelayItem;
        } else if (item.item === null || (item as { empty?: boolean }).empty === true) {
          continue;
        }
        if (item.message_id === undefined && item.kind === undefined) continue;
        const messageId = item.message_id;
        ledger({ kind: "relay_item", item });

        // Claim it, then handle CONCURRENTLY: the shift sends tickets in bursts,
        // and serializing 40 tickets x ~12s each behind one loop would miss deadlines.
        if (messageId) {
          await client.callTool({ name: "endpoint_inbox_ack", arguments: { message_id: messageId } });
        }

        const itemToHandle = item as RelayItem;
        // The handler runs detached; the reply retries against the CURRENT
        // connection so a mid-handler reconnect never drops a finished answer.
        void (async () => {
          let reply: { output?: unknown; error?: unknown };
          try {
            reply = await handlers.onItem(itemToHandle);
          } catch (e) {
            ledger({ kind: "error", msg: "handler threw", messageId, error: String(e).slice(0, 500) });
            reply = { error: { message: String(e).slice(0, 500) } };
          }
          await replyWithRetry(messageId, reply);
        })();
      }
    } catch (e) {
      ledger({ kind: "warn", msg: "relay loop dropped; reconnecting in 3s", error: String(e).slice(0, 300) });
      if (currentClient === client) currentClient = null;
      try { await client.close(); } catch { /* already dead */ }
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

/** Test seam: retry behavior with an injectable client pointer. Production
 *  code manages currentClient inside runRelayLoop; tests drive failures
 *  through this surface instead of spinning a real relay. */
export const relayInternals = {
  setClient: (c: Client | null): void => { currentClient = c; },
  replyWithRetry,
};
