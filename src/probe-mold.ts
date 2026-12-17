import { readFileSync } from "node:fs";
import { chat } from "./model.js";
import { MOLD_PROMPT } from "./mold.js";
const brief = readFileSync("docs/brief.txt", "utf8");
const s = brief.indexOf("The worked example: Halden Trail");
const e = brief.indexOf("Friday's scenario");
const r = await chat(MOLD_PROMPT, `Client: Halden Trail\nProduct id: halden-trail\nDomain: returns desk\n\nCLIENT BRIEF:\n${brief.slice(s, e)}\n\nDISCOVERY CONVERSATION:\n${readFileSync("conversations/halden-order-1.md", "utf8").slice(0, 8000)}\n\nProduce the mold JSON:`, { json: true, maxTokens: 4000, purpose: "probe-mold" });
console.log("content length:", r.content?.length);
console.log("FIRST 1200:", r.content?.slice(0, 1200));
