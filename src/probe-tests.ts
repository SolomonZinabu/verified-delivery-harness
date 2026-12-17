import { readFileSync } from "node:fs";
import { chat } from "./model.js";
const brief = readFileSync("docs/brief.txt", "utf8");
const s = brief.indexOf("The worked example: Halden Trail");
const e = brief.indexOf("Friday's scenario");
const convo = readFileSync("conversations/halden-order-1.md", "utf8");
const examples = JSON.parse(readFileSync("products/halden-trail/mold.json", "utf8")).rules.worked_examples;
const r = await chat(
  `You write a Node.js test file (node:test + node:assert/strict) for a returns-desk policy engine. The engine is at ./engine/policy.ts and exports decide(order, ticket, cfg). RULES import from ./rules.ts. Write ONE test per worked example, asserting the exact expected amount/kind. Output ONLY raw TypeScript test code, no markdown fences, no prose.`,
  `Worked examples: ${JSON.stringify(examples).slice(0, 9000)}`,
  { maxTokens: 4000, purpose: "probe-tests" },
);
console.log("len:", r.content?.length);
console.log(r.content?.slice(0, 500));
