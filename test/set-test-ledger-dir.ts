// Test files that exercise ledger-writing modules import this FIRST: it
// points the harness's data dir at a scratch folder so unit-test events never
// touch the real append-only evidence ledger. Import order is evaluation
// order, so declaring this import before src/* keeps env.js on the scratch
// path.
import { resolve } from "node:path";

process.env.HARNESS_DATA_DIR = resolve(process.cwd(), "data-test-ledger");
