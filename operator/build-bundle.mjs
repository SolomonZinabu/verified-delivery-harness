// Builds the single injectable bundle: policy port + operator, exports stripped.
import { readFileSync, writeFileSync } from "node:fs";

const strip = (src) => src.replace(/^export\s+(?=(const|function|async function|class))/gm, "");

const policy = strip(readFileSync(new URL("./policy-port.mjs", import.meta.url), "utf8"));
const op = strip(readFileSync(new URL("./halden-operator.mjs", import.meta.url), "utf8"));

const bundle = `// AUTO-BUILT BUNDLE — policy-port + halden-operator (do not edit; edit the sources)\n${policy}\n${op}\n`;

writeFileSync(new URL("./bundle.js", import.meta.url), bundle);
// syntax check
new Function(bundle + "\n; startHaldenOperator;");
console.log("bundle built + syntax OK:", bundle.length, "chars");
