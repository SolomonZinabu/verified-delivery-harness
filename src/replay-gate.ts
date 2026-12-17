import { readFileSync } from "node:fs";
import { runGate } from "./examiner.js";
const mold = JSON.parse(readFileSync("products/halden-trail/mold.json", "utf8"));
const gate = await runGate({ productId: "halden-trail", mold, runId: "01a27c02-b29e-70ea-ba61-8a5d31ac4457" });
console.log("GATE:", JSON.stringify(gate, null, 1));
process.exit(0);
