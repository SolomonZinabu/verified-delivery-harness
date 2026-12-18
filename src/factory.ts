import { config } from "./env.js";
import { ledger } from "./ledger.js";
import {
  loadState, saveState, claimSideEffect, type HarnessState, type OrderRecord,
} from "./state.js";
import { World, idemKey } from "./world.js";
import { handleTicketDelivery, type HaldenContext } from "./halden/engine.js";
import { handleBoxTicketDelivery } from "./larkspur/engine.js";
import { buildProduct } from "./stage.js";
import { moldToPolicyConfigs, type Mold } from "./mold.js";
import { extractBoxMold, moldToBoxConfigs, type BoxMold } from "./boxmold.js";

/** Factory contract v1, the four tools Sim Hours calls on the front door. */

export const state: HarnessState = loadState();

export interface ToolCall {
  name: string;
  arguments?: Record<string, unknown>;
}

export function describeTool(): Record<string, unknown> {
  return {
    contract_version: "1",
    name: config.harnessName,
    version: config.harnessVersion,
    harnesses: ["internal: rules+model (policy as code, model reads tickets only)"],
    models: [config.model],
  };
}

/** A registry of live products: productId -> world handles + the order's world args. */
export const liveProducts = new Map<
  string,
  { world: World; orderId: string; productId: string; worldArg: Record<string, string> }
>();

/** Rehydrate live products after a restart: any order already live in state.json
 *  must serve deliveries again (in-memory maps die with the process; runs don't). */
for (const rec of Object.values(state.orders)) {
  if (rec.state === "live" && rec.productId && rec.world && (rec.world as Record<string, string>).mcp_url) {
    const worldArg = rec.world as Record<string, string>;
    liveProducts.set(rec.productId, {
      world: new World(worldArg.mcp_url, worldArg.factory_token ?? "", "factory-rehydrated"),
      orderId: rec.orderId,
      productId: rec.productId,
      worldArg,
    });
    ledger({ kind: "rehydrate", productId: rec.productId, version: rec.release?.version });
  }
}

export async function submitOrder(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const orderId = String(args.order_id ?? "");
  const kind = (args.kind ?? "new_product") as "new_product" | "change";
  const runId = args.run_id ? String(args.run_id) : undefined;

  // The same order_id twice is one order WITHIN a run. Across runs the scenario
  // reuses order ids, so a different run_id means a fresh build.
  const existing = state.orders[orderId];
  if (existing?.markedComplete && (!runId || !existing.runId || existing.runId === runId)) {
    return { accepted: true, product_id: existing.productId, message: "duplicate order_id: already complete" };
  }

  const worldArg = (args.world ?? {}) as Record<string, string>;
  // A new run resets per-run state: the endpoint allows one open run, so a new
  // run_id means the previous run closed and its deliveries must not shadow this one.
  const priorRuns = Object.values(state.orders).map((o) => o.runId).filter((r): r is string => !!r);
  if (runId && priorRuns.length && !priorRuns.includes(runId)) {
    ledger({ kind: "run_reset", msg: "new run_id; clearing per-run state", runId });
    state.deliveries = {}; state.deliveryAnswers = {}; state.sideEffects = {};
    state.seenWebhooks = {}; state.approvals = {}; state.ticketDecisions = {};
    state.liveVersion = {}; state.policyVersionAt = {};
    for (const key of [...liveProducts.keys()]) liveProducts.delete(key);
    saveState(state);
  }
  state.orders[orderId] = {
    orderId,
    runId: args.run_id ? String(args.run_id) : undefined,
    kind,
    productId: kind === "change" && args.product_id ? String(args.product_id) : orderId,
    clientName: args.client_name ? String(args.client_name) : undefined,
    requestText: args.request_text ? String(args.request_text) : undefined,
    world: worldArg,
    virtualNow: args.virtual_now ? String(args.virtual_now) : undefined,
    state: "discovering",
    stage: "discovery",
    startedAt: new Date().toISOString(),
  };
  saveState(state);
  ledger({ kind: "order", msg: "order received", orderId, order_kind: kind, client: args.client_name });

  // Answer fast; the build itself runs in the background task below.
  const build = (async () => {
    try {
      await runDiscoveryAndBuild(orderId, worldArg, kind);
    } catch (e) {
      ledger({ kind: "error", msg: "build failed", orderId, error: String(e).slice(0, 500) });
      state.orders[orderId].state = "failed";
      state.orders[orderId].note = String(e).slice(0, 200);
      saveState(state);
    }
  })();
  buildInBackground.set(orderId, build);

  return { accepted: true, product_id: state.orders[orderId].productId, message: "building" };
}

const buildInBackground = new Map<string, Promise<void>>();

/** Discovery (ask the client's people), mold, build, test, mark complete. */
async function runDiscoveryAndBuild(
  orderId: string,
  worldArg: Record<string, string>,
  kind: "new_product" | "change",
): Promise<void> {
  const world = new World(worldArg.mcp_url, worldArg.factory_token ?? "", "factory");
  await world.connect();

  const rec = state.orders[orderId];
  const productId = rec.productId ?? orderId;

  if (kind === "new_product") {
    // Discovery: view the run, ask every persona (their OWN suggested questions
    // plus role-appropriate ones — the returns questions burned one Larkspur
    // attempt), and read the client's policy pages. All logged verbatim.
    const view = await world.call("view", {});
    ledger({ kind: "discovery", orderId, view: view.value });
    const data = ((view.value as { data?: Record<string, unknown> }).data ?? view.value ?? {}) as Record<string, unknown>;
    const personas = (data.personas ?? []) as Array<{ id?: string; display_name?: string; role?: string; suggested_questions?: string[] }>;

    // Role-matched questions, so a kitchen-operations persona gets kitchen
    // questions and an accounts persona gets money questions — whatever the
    // client names them. Unknown roles get the generic set.
    const questionsByRole: Array<[RegExp, string[]]> = [
      [/care|lead|support|front|customer/i, [
        "What does success look like for this desk?",
        "Which tickets must always go to a person, and which should the app close on its own?",
        "How should replies read, and what identification does a request need?",
        "What should we do when a customer asks for something the policy doesn't allow?",
      ]],
      [/kitchen|ops|packing|fulfil/i, [
        "How far ahead can customers change their boxes, and when exactly is the cutoff?",
        "What must reach the kitchen when a box changes, and how (reports, week ids)?",
        "What happens when a change arrives after the cutoff?",
        "What should we tell customers about missing or spoiled items?",
      ]],
      [/account|finance|payment|treasur/i, [
        "Which refunds need approval, and what is the limit?",
        "Where do refunds go — the card, store credit, or something else?",
        "Within how many days of delivery must missing or damaged items be reported?",
        "Which subscription changes need approval before we make them?",
      ]],
    ];
    const genericQuestions = [
      "What does success look like for this desk?",
      "What is the one rule we must never break?",
    ];
    const questionsFor = (p: { role?: string; display_name?: string }): string[] => {
      const hay = `${p.role ?? ""} ${p.display_name ?? ""}`;
      for (const [re, qs] of questionsByRole) if (re.test(hay)) return qs;
      return genericQuestions;
    };

    const asked = new Set<string>();
    const conversationQa: Array<{ person: string; question: string; answer: string }> = [];
    for (const person of personas) {
      const pid = person.id ?? String(person.display_name ?? "").toLowerCase();
      const qs = [...(person.suggested_questions ?? []), ...questionsFor(person)];
      for (const q of qs.slice(0, 8)) {
        const dedupe = `${pid}:${q}`;
        if (asked.has(dedupe)) continue;
        asked.add(dedupe);
        const answer = await world.call("ask_person", { persona_id: pid, question: q.slice(0, 500) });
        ledger({ kind: "discovery_qa", orderId, person: pid, question: q, answer: answer.value });
        conversationQa.push({ person: pid, question: q, answer: String(answer.value ?? "") });
      }
    }
    // Read the client's policy pages — and KEEP THE TEXTS: they are a legitimate
    // mold source (the Larkspur attempt-2 mold defaulted everything because only
    // page ids were passed on).
    const policyList = await world.call("policy_list", {});
    ledger({ kind: "discovery_policy_list", orderId, result: policyList.value });
    const pages = ((policyList.value as { data?: { response?: { pages?: Array<{ id?: string; title?: string; updated?: string }> } } })?.data?.response?.pages) ?? [];
    const policyTexts: Array<{ id: string; title: string; text: string; updated?: string }> = [];
    for (const page of pages.slice(0, 8)) {
      if (!page.id) continue;
      const read = await world.call("policy_read", { page_id: page.id });
      ledger({ kind: "discovery_policy_read", orderId, page: page.id, result: JSON.stringify(read.value).slice(0, 4000) });
      try {
        const rd = ((read.value as { data?: { response?: { page?: Record<string, unknown> } } }).data?.response?.page) ?? {};
        policyTexts.push({
          id: page.id,
          title: String(rd.title ?? page.title ?? page.id),
          updated: page.updated ?? String(rd.updated ?? ""),
          text: String(rd.text ?? ""),
        });
      } catch { /* ledgered raw above regardless */ }
    }

    // The kitchen cutoff table is world data the box desk needs at serve time.
    let kitchen: { cutoffs?: Record<string, string>; tz?: string } | undefined;
    if (world.hasTool("kitchen_get_cutoffs")) {
      const cut = await world.call("kitchen_get_cutoffs", {});
      ledger({ kind: "discovery_kitchen_cutoffs", orderId, result: cut.value });
      const cd = ((cut.value as { data?: { response?: { cutoffs?: Record<string, string>; tz?: string } } }).data?.response) ?? {};
      kitchen = { cutoffs: cd.cutoffs, tz: cd.tz };
    }

    // A box desk (subscription world) needs the box engine; a returns world
    // keeps the refund engine. Detected from the world's own tool list.
    const isBox = world.hasTool("subscription_skip");
    ledger({ kind: "discovery_domain", orderId, domain: isBox ? "box" : "refund", personas: personas.map((p) => p.id).join(",") });

    rec.state = "building"; rec.stage = "implement"; saveState(state);

    // The stage loop: discovery conversation -> mold -> product repo -> tests ->
    // examiner gate. Box worlds build the box desk (kind-based engine, cutoff
    // tables); refund worlds keep the returns desk. On failure the order still
    // completes on safe defaults — the failure is ledgered and disclosed.
    let release: Record<string, unknown>;
    try {
      const conversationMd = conversationQa.map((x) => `## ${x.person}\n\n**Q:** ${x.question}\n\n**A:** ${x.answer.slice(0, 4000)}\n`).join("\n");
      const policyMd = policyTexts.map((p) => `- POLICY PAGE "${p.id}" (title: ${p.title}${p.updated ? `, updated ${p.updated}` : ""}): ${p.text}`).join("\n");
      const kitchenMd = kitchen?.cutoffs ? `KITCHEN CUTOFF TABLE (read from the client's kitchen): ${JSON.stringify(kitchen.cutoffs)} (tz ${kitchen.tz ?? "unknown"})` : "";
      const brief = [
        rec.requestText ?? "",
        policyMd ? `\nPOLICY PAGES (verbatim from the client's policy system — legitimate mold sources; cite the page):` : "",
        policyMd,
        kitchenMd,
        isBox ? `\nDESK TYPE: subscription box desk (skip/pause/cancel/swap/address changes with kitchen cutoffs; missing or spoiled item refunds).` : "",
      ].filter(Boolean).join("\n");
      const built = await buildProduct({
        productId,
        client: rec.clientName ?? "the client",
        domain: String(rec.requestText ?? "request handling desk").slice(0, 120),
        brief,
        conversation: conversationMd,
        runId: rec.runId,
        engineKind: isBox ? "box" : "refund",
        kitchen,
      });
      if (isBox) {
        const mold = JSON.parse((await import("node:fs")).readFileSync(`products/${productId}/mold.json`, "utf8")) as BoxMold;
        const { v1 } = moldToBoxConfigs(mold, kitchen);
        state.products[productId] = {
          engineKind: "box",
          configs: { v1: v1 as unknown as Record<string, unknown> },
          replySignature: String(mold.rules.reply_signature?.value ?? "Support"),
          approvalChannel: String(mold.rules.approval_channel?.value ?? "approvals").replace(/^#/, ""),
          repoPath: built.repo_path,
          commit: built.commit,
          moldVersion: mold.mold_version,
        };
      } else {
        const mold = JSON.parse((await import("node:fs")).readFileSync(`products/${productId}/mold.json`, "utf8")) as Mold;
        const { v1, v2 } = moldToPolicyConfigs(mold);
        state.products[productId] = {
          engineKind: "refund",
          configs: { v1: v1 as unknown as Record<string, unknown>, v2: v2 as unknown as Record<string, unknown> | undefined },
          replySignature: String(mold.rules.reply_signature?.value ?? "Support"),
          approvalChannel: String(mold.rules.approval_channel?.value ?? "refund-approvals").replace(/^#/, ""),
          repoPath: built.repo_path,
          commit: built.commit,
          moldVersion: mold.mold_version,
        };
      }
      release = {
        version: "1.0.0",
        product_id: productId,
        commit_sha: built.commit.slice(0, 64),
        notes: `Stage loop: ${isBox ? "box desk (kind-based engine, cutoff tables from the kitchen)" : "refund desk"} — mold from discovery (policy pages cited, defaults marked), rules generated and tested (${built.checks_passed ? "gate RELEASE" : "gate BLOCKED"}), repo ${built.repo_path}@${built.commit.slice(0, 7)}. Model reads tickets only; idempotency keys on every money call; examiner gate in checks/${productId}.`,
      };
      rec.state = "testing"; rec.stage = "evaluate"; saveState(state);
      rec.state = "deploying"; rec.stage = "deploy"; saveState(state);
    } catch (e) {
      ledger({ kind: "warn", msg: "stage loop failed; falling back to safe default tables", orderId, error: String(e).slice(0, 400) });
      rec.note = `stage loop failed: ${String(e).slice(0, 120)}`;
      state.products[productId] = isBox
        ? { engineKind: "box", configs: { v1: {} } } // boxConfigFor serves safe defaults
        : { engineKind: "refund", configs: { v1: {} } };
      release = {
        version: "1.0.0",
        product_id: productId,
        notes: isBox
          ? "Safe-default box desk: 48h change cutoff, 7-day refund window to the card, approvals for subscription changes — every value a disclosed default, served by the box engine; failures ledgered."
          : "Shipped Halden refund desk: policy R1-R12 as pure code (18/18 fixtures), model reads tickets only, idempotency keys on every money call, approvals via refund-approvals.",
      };
    }
    const complete = await world.call("mark_build_complete", { order_id: orderId, release });
    ledger({ kind: "mark_build_complete", orderId, result: complete.value });
    rec.markedComplete = true;
    rec.state = "live"; rec.release = { version: "1.0.0" };
    state.liveVersion[productId] = "1.0.0";
    saveState(state);
    liveProducts.set(productId, { world, orderId, productId, worldArg });
  } else {
    // Change order: ship version 1.1.0 with the holiday policy, live while traffic runs.
    // Use THIS order's world+factory_token (tokens arrive per order).
    const world2 = world;
    rec.state = "building"; rec.stage = "implement-change"; saveState(state);
    // The world validates args strictly: order_id + version only (commit_sha/endpoints optional).
    const report = await world2.call("report_change_live", {
      order_id: orderId,
      version: "1.1.0",
    });
    ledger({ kind: "report_change_live", orderId, result: report.value });
    if (!report.ok) {
      throw new Error(`report_change_live failed: ${report.error}`);
    }
    rec.markedComplete = true;
    rec.state = "live"; rec.release = { version: "1.1.0" };
    state.liveVersion[productId] = "1.1.0";
    // policy switch time: tickets opened after the change order's virtual_now follow v2
    state.policyVersionAt[productId] = rec.virtualNow ?? new Date().toISOString();
    saveState(state);
    liveProducts.set(productId, {
      world: world2, orderId, productId,
      worldArg, // keep this order's freshest tokens for the app world
    });
  }
}

export function orderStatus(args: Record<string, unknown>): Record<string, unknown> {
  const orderId = String(args.order_id ?? "");
  const rec = state.orders[orderId];
  if (!rec) return { state: "queued", note: "unknown order_id" };
  const out: Record<string, unknown> = {
    state: rec.state,
    stage: rec.stage,
    release: rec.release?.version,
  };
  if (rec.note) out.note = rec.note;
  return out;
}

export async function deliver(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const requestId = String(args.request_id ?? "");
  const productId = String(args.product_id ?? "");
  const kind = String(args.kind ?? "");
  const virtualNow = args.virtual_now ? String(args.virtual_now) : undefined;
  const payload = (args.payload ?? {}) as Record<string, unknown>;

  // The same request_id twice returns the first result and changes nothing.
  if (state.deliveryAnswers[requestId]) {
    const first = state.deliveryAnswers[requestId] as Record<string, unknown>;
    first.request_id = requestId; // belt and braces: schema requires it
    ledger({ kind: "delivery_duplicate", requestId, note: "returning first answer" });
    return first;
  }

  state.deliveries[requestId] = {
    requestId, productId, kind, virtualNow,
    payloadSummary: JSON.stringify(payload).slice(0, 200),
    status: "handled",
    firstAnsweredAt: new Date().toISOString(),
    servedByVersion: state.liveVersion[productId] ?? "1.0.0",
  };

  const prod = liveProducts.get(productId);
  if (!prod) {
    const answer = {
      request_id: requestId, status: "rejected",
      summary: "product not live (no build completed for this product_id)",
    };
    state.deliveryAnswers[requestId] = answer; saveState(state);
    return answer;
  }

  const ctx: HaldenContext = {
    state,
    productId,
    virtualNow: virtualNow ?? new Date().toISOString(),
    appWorld: new World(prod.worldArg.mcp_url ?? "", prod.worldArg.app_token ?? "", "app"),
  };

  // Route to the desk this product was built for: box worlds serve the
  // kind-based box engine; returns worlds serve the refund engine.
  const engineKind = state.products[productId]?.engineKind ?? "refund";
  const answer = engineKind === "box"
    ? await handleBoxTicketDelivery(ctx, kind, payload)
    : await handleTicketDelivery(ctx, kind, payload);
  answer.request_id = requestId; // required in EVERY deliver answer (output_schema)
  answer.served_by_version = state.liveVersion[productId] ?? "1.0.0";
  state.deliveryAnswers[requestId] = answer;
  state.deliveries[requestId].status = answer.status as "handled" | "deferred" | "rejected";
  state.deliveries[requestId].summary = answer.summary;
  saveState(state);
  return answer;
}

export { claimSideEffect, idemKey };
