import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ledger } from "./ledger.js";

/** Client for the scenario's world MCP server (the client's systems).
 *  Factory tools (view, ask_person, mark_build_complete, report_change_live,
 *  practice_reset, and the scenario services) are called with the factory or
 *  app token as Bearer auth. Every mutating call carries an idempotency_key. */

export interface WorldToolResult<T = unknown> {
  ok: boolean;
  value: T | null;
  error?: string;
}

export class World {
  private client: Client | null = null;
  private toolNames: Set<string> = new Set();

  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly label: string,
  ) {}

  async connect(): Promise<void> {
    if (this.client) return;
    const transport = new StreamableHTTPClientTransport(new URL(this.url), {
      requestInit: { headers: { Authorization: `Bearer ${this.token}` } },
    });
    this.client = new Client({ name: "halden-app", version: "1.0.0" }, { capabilities: {} });
    await this.client.connect(transport);
    const tools = await this.client.listTools();
    this.toolNames = new Set(tools.tools.map((t) => t.name));
    ledger({ kind: "world", msg: `connected to ${this.label}; tools: ${[...this.toolNames].join(", ")}` });
  }

  /** Does this world expose a tool? (World-shape sniffing, e.g. subscription
   *  tools => a box desk; used to route engines and discovery.) */
  hasTool(name: string): boolean {
    return this.toolNames.has(name);
  }

  async close(): Promise<void> {
    if (this.client) { try { await this.client.close(); } catch { /* ignore */ } this.client = null; }
  }

  has(name: string): boolean { return this.toolNames.has(name); }

  async call<T = unknown>(name: string, args: Record<string, unknown>): Promise<WorldToolResult<T>> {
    await this.connect();
    // Per-call cap: a degraded world (observed live 19:35-19:45 UTC 18 Dec: the
    // server timing out under cohort load) must fail FAST into the engines'
    // honest fallback paths, never hang past the item deadline. The SDK
    // default of 60s x retries cost a whole shift once.
    const CALL_TIMEOUT_MS = 8000;
    // The help desk sometimes 503s: retry with backoff (sam's advice).
    const attempts = name.startsWith("helpdesk_") ? 3 : 2;
    let lastError = "";
    for (let i = 0; i < attempts; i++) {
      try {
        const res = await this.client!.callTool({ name, arguments: args }, undefined, { timeout: CALL_TIMEOUT_MS });
        const text = (res.content as Array<{ type?: string; text?: string }>)?.find((c) => c.type === "text")?.text;
        let value: unknown = res;
        if (text !== undefined) { try { value = JSON.parse(text); } catch { value = text; } }
        return { ok: res.isError !== true, value: value as T, error: res.isError ? String(value).slice(0, 300) : undefined };
      } catch (e) {
        lastError = String(e);
        ledger({ kind: "warn", msg: `world call ${name} failed (attempt ${i + 1})`, error: lastError.slice(0, 200) });
        if (!/50\d|timeout|ECONN/i.test(lastError)) break; // only retry on transport-ish errors
        // Exponential-ish backoff with jitter (platform guidance 19 Dec:
        // "instant retry loops made last night's load worse").
        await new Promise((r) => setTimeout(r, 1000 * (i + 1) + Math.floor(Math.random() * 500)));
      }
    }
    return { ok: false, value: null, error: lastError.slice(0, 300) };
  }
}

export function idemKey(...parts: (string | number)[]): string {
  return parts.map((p) => String(p).replace(/[^A-Za-z0-9_-]/g, "")).join("--");
}
