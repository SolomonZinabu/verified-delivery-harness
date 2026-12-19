/** The examiner's checks live in separate git repositories under checks/.
 *  The build and serving path must never import or read them — this test
 *  fails the suite if any build-path source READS the examiner's folder,
 *  making the separation enforced by a test rather than only procedural
 *  (their own repos enforce it with builder sandboxes; ours by design: the
 *  model never writes product code, so the sandbox surface is the mold). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const BUILD_PATH = [
  "src/index.ts", "src/relay.ts", "src/factory.ts", "src/stage.ts",
  "src/mold.ts", "src/boxmold.ts", "src/state.ts", "src/model.ts",
  "src/larkspur/engine.ts", "src/larkspur/arithmetic.ts",
  "src/halden/engine.ts", "src/halden/policy.ts",
];

test("examiner separation is enforced: no build-path source reads checks/", () => {
  const readPattern = /(?:import|require|readFileSync|readFile|readdirSync|readdir|resolve)\s*\(?\s*["'`][^"'`]*checks\//;
  for (const f of BUILD_PATH) {
    const src = readFileSync(resolve(f), "utf8");
    assert.ok(
      !readPattern.test(src),
      `${f} reads the examiner's checks/ — the build path must not touch the examiner's repositories`,
    );
  }
});
