import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "./env.js";
import { ledger } from "./ledger.js";

/** State that must survive a process restart mid-run (the relay redelivers
 *  unacknowledged items, but our idempotency memory cannot be allowed to reset:
 *  a refund made before a crash must not be paid twice after it). */

export interface OrderRecord {
  orderId: string;
  runId?: string;
  kind: "new_product" | "change";
  productId?: string;
  clientName?: string;
  requestText?: string;
  world?: Record<string, unknown>;
  virtualNow?: string;
  state: "queued" | "discovering" | "building" | "testing" | "deploying" | "live" | "failed";
  stage?: string;
  note?: string;
  release?: { version: string; [k: string]: unknown };
  startedAt: string;
  markedComplete?: boolean;
}

export interface DeliveryRecord {
  requestId: string;
  productId: string;
  kind: string;
  virtualNow?: string;
  payloadSummary?: string;
  status: "handled" | "deferred" | "rejected" | "missed";
  servedByVersion?: string;
  summary?: string;
  firstAnsweredAt: string;
}

export interface HarnessState {
  orders: Record<string, OrderRecord>;
  deliveries: Record<string, DeliveryRecord>;
  /** request_id -> the exact reply object we returned the first time.
   *  The same request_id twice returns the first result and changes nothing. */
  deliveryAnswers: Record<string, unknown>;
  /** idempotency keys already used for world side effects. */
  sideEffects: Record<string, { ts: string; what: string; result?: unknown }>;
  /** approval_id / webhook-id -> handled (duplicate webhooks are no-ops). */
  seenWebhooks: Record<string, string>;
  /** ticket id -> open approval { approvalId, amount, order/line for the refund, decision-when-done }.
   *  Box desks store pendingAction: the world call to execute once approved. */
  approvals: Record<string, {
    approvalId: string; amount: number; decision?: string; decidedAt?: string;
    order_id?: string; line_id?: string; reason?: string;
    pendingAction?: { tool: string; args: Record<string, unknown>; kitchenWeek?: string; replyApproved: string; replyRejected?: string };
  }>;
  /** ticket id -> the decision already served (a re-sent request gets the SAME answer
   *  and NO new side effects: the consistency + exactly-once axes). */
  /** order id -> the subscription the box desk resolved (the id hunt is the
   *  slowest world path under load; resolved once, reused after restarts). */
  boxSubscriptions: Record<string, { subscriptionId?: string; deliveryDay?: string; allergens?: string[] }>;
  /** order-family -> when its FULL subscription hunt missed (real responses
   *  only, never a timeout): later tickets in the family try only their own
   *  order-id candidate instead of six. */
  boxSubscriptionMisses: Record<string, string>;
  ticketDecisions: Record<string, { status: "handled" | "deferred" | "rejected"; summary: string; rules?: string[]; amount?: number; ticketId?: string }>;
  liveVersion: Record<string, string>; // productId -> live version
  policyVersionAt: Record<string, string>; // productId -> ISO time the holiday policy went live
  /** productId -> the product the STAGE LOOP built (mold-derived), so the serving
   *  engine decides with each client's own rules instead of the shipped Halden
   *  tables. Populated by factory.ts after buildProduct; the engine falls back
   *  to the shipped configs when absent (Halden practice runs). */
  products: Record<string, {
    configs: { v1: Record<string, unknown>; v2?: Record<string, unknown> };
    /** "refund" (Halden-style returns desk) or "box" (subscription box desk):
     *  routes deliveries and webhooks to the right engine. */
    engineKind?: "refund" | "box";
    replySignature?: string;
    approvalChannel?: string;
    replyStyle?: string;
    repoPath?: string;
    commit?: string;
    moldVersion?: string;
  }>;
  modelCalls: number;
  modelCostUsd: number;
}

const STATE_PATH = resolve(config.dataDir, "state.json");

export function emptyState(): HarnessState {
  return {
    orders: {}, deliveries: {}, deliveryAnswers: {}, sideEffects: {},
    seenWebhooks: {}, approvals: {}, boxSubscriptions: {}, boxSubscriptionMisses: {}, ticketDecisions: {}, liveVersion: {}, policyVersionAt: {},
    products: {},
    modelCalls: 0, modelCostUsd: 0,
  };
}

export function loadState(): HarnessState {
  if (!existsSync(STATE_PATH)) return emptyState();
  try {
    return { ...emptyState(), ...JSON.parse(readFileSync(STATE_PATH, "utf8")) };
  } catch (e) {
    ledger({ kind: "warn", msg: "state.json unreadable; starting fresh", error: String(e) });
    return emptyState();
  }
}

let saveScheduled = false;
export function saveState(state: HarnessState): void {
  // Synchronous write on every change: small state, correctness first.
  mkdirSync(config.dataDir, { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

/** Record a side effect under its idempotency key; returns true the FIRST time only. */
export function claimSideEffect(state: HarnessState, key: string, what: string): boolean {
  if (state.sideEffects[key]) return false;
  state.sideEffects[key] = { ts: new Date().toISOString(), what };
  saveState(state);
  return true;
}
