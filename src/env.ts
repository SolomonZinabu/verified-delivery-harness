import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// Tiny .env loader (KEY=VALUE lines). Values are never printed.
function loadDotEnv(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !out[m[1]]) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

const dotenv = loadDotEnv(resolve(process.cwd(), ".env"));

export function env(name: string, fallback = ""): string {
  return process.env[name] ?? dotenv[name] ?? fallback;
}

export const config = {
  relayUrl: env("SIMHOURS_RELAY_URL", "https://simhours.10academy.org/api/mcp/relay"),
  relayKey: env("SIMHOURS_RELAY_KEY"), // swrelay.v1....
  authorUrl: env("SIMHOURS_AUTHOR_URL", "https://simhours.10academy.org/api/mcp/author"),
  authorKey: env("SIMHOURS_AUTHOR_KEY"), // swanpat....; reaches our own agents/endpoints only
  openrouterKey: env("OPENROUTER_API_KEY"),
  model: env("ROUTED_MODEL", "qwen/qwen3-30b-a3b"),
  dataDir: env("HARNESS_DATA_DIR", resolve(process.cwd(), "data")),
  harnessName: env("HARNESS_NAME", "verified-delivery-harness"),
  harnessVersion: "0.1.0",
};
