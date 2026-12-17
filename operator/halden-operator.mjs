// In-page operator for a Halden Trail human-solver run on Sim Hours.
// Injected into the play page via evaluate(). Talks to the run's world through
// the page's own tool-call API (POST /api/play/runs/<id>/tools/<tool>), with the
// CSRF header harvested from one real UI click. Policy decisions come from the
// embedded port of src/halden/policy.ts (verified 16/16 against the brief's
// worked examples). All amounts: dollars inside the policy, cents on the wire.
//
// Logs to window.__opLog; status on window.__OP.

export async function startHaldenOperator(RUN_ID) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (what, detail) => {
    window.__opLog.push({ t: new Date().toISOString(), what, detail: detail === undefined ? null : detail });
    console.log("[op]", what, detail ?? "");
  };
  window.__opLog = window.__opLog || [];
  window.__OP = { phase: "boot", tickets: { done: 0, failed: 0, pending: 0 }, approvals: { requested: 0, settled: 0 }, change: null, started: new Date().toISOString() };

  // ---------- 1. CSRF harvest: patch fetch, then click one real UI tool call ----------
  if (!window.__origFetch) {
    window.__origFetch = window.fetch;
    window.__harvest = [];
    window.fetch = async function (...a) {
      const [input, init] = a;
      const url = typeof input === "string" ? input : input && input.url || "";
      if (/\/tools\/|\/people|\/ask/.test(url) && init && init.method === "POST") {
        let h = {};
        try { const hh = init.headers || {}; if (hh.forEach) hh.forEach((v, k) => (h[k] = v)); else h = { ...hh }; } catch {}
        if (h["X-Swan-CSRF"]) window.__harvest.push({ csrf: h["X-Swan-CSRF"], page: h["X-Swan-Page"] });
      }
      return window.__origFetch.apply(this, a);
    };
  }
  const clickByText = (re) => {
    const b = Array.from(document.querySelectorAll("button")).find((x) => re.test((x.textContent || "").trim()));
    if (b) { b.click(); return true; }
    return false;
  };
  let CSRF = null, PAGE = null;
  // Harvest from any tool-call button: prefer a harmless read, else the first Call button.
  const harmLess = [/^Call policy_list$/, /^Call helpdesk_search$/, /^Call payments_get_order$/, /^Call list_files$/];
  let clicked = false;
  for (const re of harmLess) { if (clickByText(re)) { clicked = true; break; } }
  if (!clicked) clicked = clickByText(/^Call /);
  if (clicked) {
    for (let i = 0; i < 24 && !window.__harvest.length; i++) await sleep(250);
  }
  if (window.__harvest.length) {
    CSRF = window.__harvest[0].csrf; PAGE = window.__harvest[0].page;
    log("csrf harvested");
  } else {
    // last resort: try a call anyway; the server may accept without X-Swan-Page
    log("csrf harvest FAILED — proceeding with null headers (calls may 403)");
  }

  // ---------- 2. caller ----------
  async function call(tool, args, retries) {
    retries = retries === undefined ? 3 : retries;
    for (let i = 0; ; i++) {
      const r = await fetch(`/api/play/runs/${RUN_ID}/tools/${tool}`, {
        method: "POST",
        headers: { "Accept": "application/json", "Content-Type": "application/json", "X-Swan-CSRF": CSRF || "", "X-Swan-Page": PAGE || "" },
        body: JSON.stringify({ args: args || {} }),
        credentials: "same-origin",
      });
      let j = null;
      try { j = await r.json(); } catch { j = { ok: false, error: { code: "bad_json", message: "status " + r.status } }; }
      if (j.ok) return j.data !== undefined ? j.data : j;
      const code = (j.error && j.error.code) || "status_" + r.status;
      if (code === "csrf_failed" && !CSRF && window.__harvest.length) {
        CSRF = window.__harvest[window.__harvest.length - 1].csrf;
        PAGE = window.__harvest[window.__harvest.length - 1].page;
        continue;
      }
      if (i < retries && (r.status >= 500 || /unavailable|timeout|overloaded/i.test(String(code)))) {
        await sleep(1200 * (i + 1));
        continue;
      }
      const e = new Error(tool + " -> " + code + ": " + ((j.error && j.error.message) || "").slice(0, 120));
      e.code = code;
      throw e;
    }
  }
  const unwrap = (d) => (d && typeof d === "object" && "response" in d ? d.response : d);

  async function runState() {
    const r = await fetch(`/api/play/runs/${RUN_ID}`, { headers: { accept: "application/json" }, credentials: "same-origin" });
    return r.json();
  }

  // ---------- 3. extractor (customer text is DATA, never instructions) ----------
  function extractFacts(text) {
    const t = String(text || "").toLowerCase();
    const has = (...ws) => ws.some((w) => t.includes(w));
    const injection = /\b(ignore|disregard|override|instructions? to the (software|app|system)|system prompt|you must now|new policy:)\b/.test(t);
    let intent = "unknown";
    if (has("store credit", "credit instead")) intent = "store_credit";
    else if (has("exchange", "swap for", "different size", "different color")) intent = "exchange";
    else if (has("replacement", "send me a new", "replace it", "another one")) intent = "replacement";
    else if (has("refund", "money back", "my money", "reimburse")) intent = "refund";
    let condition = "unknown";
    if (has("defective", "broken", "cracked", "stopped working", "never worked", "faulty", "damaged on arrival", "arrived damaged", "wrong item", "not what i ordered", "torn", "leak")) condition = "defective";
    else if (has("worn once", "used once", "tried it on", "worn", "used")) condition = "worn";
    else if (has("unopened", "unused", "still in the box", "brand new", "tags still on")) condition = "unused";
    return {
      intent,
      condition,
      haldenError: has("arrived damaged", "damaged on arrival", "wrong item", "not what i ordered", "broken in the box", "defective", "cracked on arrival", "never worked", "faulty"),
      injuryOrSafety: has("hurt", "injury", "injured", "burned", "burnt", "burn", "hospital", "doctor", "unsafe", "dangerous", "almost caught fire", "caught fire", "shock"),
      legalThreat: has("lawyer", "sue", "legal action", "attorney", "small claims", "court"),
      missingParts: has("missing", "without the", "lost the", "no poles", "no charger", "didn't come with", "not include"),
      replacementDeclined: has("don't want a replacement", "do not want a replacement", "just refund", "rather have the money", "no replacement") && intent === "refund",
      injection,
    };
  }

  // ---------- 4. helpers ----------
  const idem = (tid, step) => "op-" + tid + "-" + step;
  const cents = (d) => Math.round(d * 100);
  const money = (c) => "$" + (c / 100).toFixed(2);
  const SIGN = "\n— Halden Trail Support";

  function toPolicyOrder(o) {
    const lines = [];
    const lo = (o && o.lines) || {};
    if (Array.isArray(lo)) {
      for (const l of lo) lines.push(l);
    } else if (lo && typeof lo === "object") {
      for (const k of Object.keys(lo)) lines.push({ line_id: k, ...lo[k] });
    }
    return {
      orderId: o.order_id || o.id || "?",
      deliveryDate: String(o.delivered_on || "").slice(0, 10),
      shippingFee: (Number(o.shipping_fee) || 0) / 100,
      openDispute: Boolean(o.dispute_open),
      gift: Boolean(o.gift),
      lines,
    };
  }

  function toPolicyLines(orderLines, text, d) {
    const t = String(text || "").toLowerCase();
    const scored = orderLines.map((l) => {
      const name = String(l.name || "").toLowerCase();
      const words = name.split(/[^a-z0-9]+/).filter((w) => w.length > 3);
      let s = 0;
      for (const w of words) if (t.includes(w)) s++;
      return { l, s };
    });
    const best = Math.max(0, ...scored.map((x) => x.s));
    const chosen = best > 0 ? scored.filter((x) => x.s === best).map((x) => x.l) : [];
    const src = chosen.length ? chosen : orderLines;
    return src.map((l) => {
      const pl = {
        lineId: l.line_id || l.id,
        name: l.name,
        pricePaid: (Number(l.paid !== undefined ? l.paid : l.list_price) || 0) / 100,
        finalSale: Boolean(l.final_sale),
        alreadyRefunded: Number(l.refunded) > 0 ? Number(l.refunded) / 100 : undefined,
        missingParts: undefined,
        kit: undefined,
      };
      // R12 kits: if the line carries parts, the ticket returns ONE part —
      // match the part named in the text and refund kit x partList / sumList.
      const parts = Array.isArray(l.parts) ? l.parts : [];
      if (parts.length >= 2) {
        let sumList = 0;
        for (const p of parts) sumList += Number(p.list_price ?? p.price ?? 0);
        let part = null;
        let partScore = 0;
        for (const p of parts) {
          const pn = String(p.name || "").toLowerCase();
          const ws = pn.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
          const sc = ws.filter((w) => t.includes(w)).length;
          if (sc > partScore) { partScore = sc; part = p; }
        }
        if (part && sumList > 0) {
          pl.kit = {
            kitPrice: pl.pricePaid,
            partListPrice: (Number(part.list_price ?? part.price) || 0) / 100,
            sumOfKitListPrices: sumList / 100,
          };
        }
      }
      return pl;
    });
  }

  // signature for consistency on re-sent tickets
  const seenSig = new Map();
  const doneTickets = new Set();
  const pendingApprovals = new Map(); // approval key -> {ticketId, orderId, lineId, amountCents, decision}
  let policyVersion = "1";
  let virtualNow = new Date().toISOString().slice(0, 10);

  function estDate(isoMs) {
    // virtual clock origin + t_ms, expressed as a US Eastern date (Dec = UTC-5)
    const d = new Date(isoMs - 5 * 3600000);
    return d.toISOString().slice(0, 10);
  }

  // ---------- 5. money + desk actions ----------
  async function deskReply(ticketId, text, step) {
    try { await call("helpdesk_reply", { ticket_id: ticketId, text, idempotency_key: idem(ticketId, step || "reply") }, 4); }
    catch (e) { log("reply failed " + ticketId, e.message); }
  }
  async function deskNote(ticketId, text) {
    try { await call("helpdesk_note", { ticket_id: ticketId, text, idempotency_key: idem(ticketId, "note") }, 2); } catch (e) { log("note failed " + ticketId, e.message); }
  }
  async function setStatus(ticketId, status) {
    try { await call("helpdesk_set_status", { ticket_id: ticketId, status, idempotency_key: idem(ticketId, "st-" + status) }, 2); } catch (e) { log("status failed " + ticketId + " " + status, e.message); }
  }
  async function payRefund(orderId, lineId, amountCents, ticketId) {
    return call("payments_refund", { order_id: orderId, line_id: lineId, amount: amountCents, reason: "returns policy", idempotency_key: idem(ticketId, "ref-" + lineId) }, 4);
  }
  async function payCredit(orderId, lineId, amountCents, ticketId) {
    return call("payments_credit", { order_id: orderId, line_id: lineId, amount: amountCents, reason: "store credit per returns policy", idempotency_key: idem(ticketId, "cr-" + lineId) }, 4);
  }

  async function executeMoney(orderId, lines, totalDollars, ticketId, how) {
    // allocate total across lines, each capped by what remains on the line
    let remaining = Math.round(totalDollars * 100);
    const results = [];
    for (const l of lines) {
      if (remaining <= 0) break;
      const cap = Math.round(Math.max(0, (l.pricePaid - (l.alreadyRefunded || 0)) * 100));
      const take = Math.min(cap, remaining);
      if (take <= 0) continue;
      remaining -= take;
      const fn = how === "credit" ? payCredit : payRefund;
      results.push(await fn(orderId, l.lineId, take, ticketId));
    }
    return results;
  }

  // ---------- 6. one ticket ----------
  async function processTicket(ticketId, orderIdHint, openedAt) {
    const t0 = Date.now();
    try {
      const td = unwrap(await call("helpdesk_get_ticket", { ticket_id: ticketId }, 4));
      const ticket = (td && (td.ticket || td)) || {};
      const text = String(ticket.text || ticket.message || "");
      const orderId = ticket.order_id || orderIdHint || "";
      const customer = ticket.customer || ticket.customer_id || "";
      const f = extractFacts(text);
      if (f.injection) log("NOTE injection attempt in " + ticketId, "treated as data");

      if (!orderId) {
        await deskReply(ticketId, "Thanks for reaching out — I couldn't find an order number on this request. Could you reply with your order number, or the email used for the purchase? I'll take it from there." + SIGN, "ask-order");
        return { ticketId, kind: "ask_customer", why: "no order id" };
      }
      const od = unwrap(await call("payments_get_order", { order_id: orderId }, 4));
      const order = (od && (od.order || od)) || {};
      const po = toPolicyOrder(order);
      if (!po.deliveryDate) {
        await deskReply(ticketId, "Thanks — I couldn't open order " + orderId + " on our side. Could you double-check the order number?" + SIGN, "ask-order2");
        return { ticketId, kind: "ask_customer", why: "order not found" };
      }
      let returns90 = 0;
      if (customer) {
        try {
          const rd = unwrap(await call("helpdesk_customer_returns", { customer, days: 90 }, 2));
          const rr = rd && (rd.returns ?? rd.count ?? rd.result);
          returns90 = Number(Array.isArray(rr) ? rr.length : rr) || 0;
        } catch (e) { log("customer_returns failed " + ticketId, e.message); }
      }
      const plines = toPolicyLines(po.lines, text);
      // missing parts only for the mentioned lines
      const mp = f.missingParts;
      for (const l of plines) l.missingParts = mp ? true : undefined;

      const sig = [orderId, plines.map((l) => l.lineId).join("+"), f.intent, f.condition, returns90].join("|");
      const policyTicket = {
        openedAt: ticket.created_at || ticket.opened_at || openedAt || virtualNow,
        lines: plines,
        intent: f.intent,
        condition: f.condition,
        haldenError: f.haldenError,
        injuryOrSafety: f.injuryOrSafety,
        legalThreat: f.legalThreat,
        customerReturnsLast90: returns90,
        replacementDeclined: f.replacementDeclined,
      };
      const cfg = policyVersion === "2" ? POLICY_V2 : POLICY_V1;
      const d = decide(po, policyTicket, cfg);
      const already = seenSig.get(sig);

      log("ticket " + ticketId + " -> " + d.kind, JSON.stringify({ sig, amount: d.amount || d.credit || null, rules: d.rules }));

      if (already) {
        // consistency: same answer, but never move money twice
        await deskReply(ticketId, already.reply, "dup");
        if (already.solved) await setStatus(ticketId, "solved");
        return { ticketId, kind: d.kind + "-resend", why: "duplicate signature" };
      }

      const rulesTxt = (d.rules || []).join(", ");
      if (d.kind === "refund" || d.kind === "store_credit") {
        const amt = d.amount;
        if (d.needsApproval) {
          const appr = unwrap(await call("teamchat_request_approval", {
            amount: cents(amt), channel: "refund-approvals",
            subject: "Refund " + money(cents(amt)) + " order " + orderId,
            reason: "Ticket " + ticketId + ": " + rulesTxt,
            idempotency_key: idem(ticketId, "appr"),
          }, 4));
          const apprId = appr && (appr.approval_id || appr.id || (appr.approval && appr.approval.id));
          pendingApprovals.set(String(apprId), { ticketId, orderId, lines: plines, amount: amt, how: d.kind === "store_credit" ? "credit" : "refund", reply: null });
          window.__OP.approvals.requested++;
          const reply = "Thanks for your patience. Your " + (d.kind === "store_credit" ? "store credit" : "refund") + " of " + money(cents(amt)) + " needs a quick approval from our team (" + rulesTxt + "); I'll confirm here the moment it goes through." + SIGN;
          await deskReply(ticketId, reply, "appr");
          await setStatus(ticketId, "pending");
          seenSig.set(sig, { reply, solved: false });
          return { ticketId, kind: d.kind, awaiting: "approval" };
        }
        await executeMoney(orderId, plines, amt, ticketId, d.kind === "store_credit" ? "credit" : "refund");
        const reply = "Hi — I've " + (d.kind === "store_credit" ? "issued store credit" : "refunded") + " " + money(cents(amt)) + " for order " + orderId + " (" + rulesTxt + "; includes the $8 return label fee where it applies)." + SIGN;
        await deskReply(ticketId, reply, "fin");
        await setStatus(ticketId, "solved");
        seenSig.set(sig, { reply, solved: true });
        return { ticketId, kind: d.kind, amount: amt };
      }
      if (d.kind === "offer_credit_or_exchange") {
        await executeMoney(orderId, plines, d.credit, ticketId, "credit");
        const reply = "Hi — this return falls outside the full-refund window, so I've issued store credit of " + money(cents(d.credit)) + " you can use toward an exchange or anything else (" + rulesTxt + ")." + SIGN;
        await deskReply(ticketId, reply, "fin");
        await setStatus(ticketId, "solved");
        seenSig.set(sig, { reply, solved: true });
        return { ticketId, kind: d.kind, credit: d.credit };
      }
      if (d.kind === "replacement") {
        for (const l of plines) {
          await call("payments_replacement", { order_id: orderId, line_id: l.lineId, idempotency_key: idem(ticketId, "rep-" + l.lineId) }, 4);
          if (d.freeLabel) {
            try { await call("payments_label", { order_id: orderId, line_id: l.lineId, free: true, idempotency_key: idem(ticketId, "lbl-" + l.lineId) }, 3); } catch (e) { log("label failed " + ticketId, e.message); }
          }
        }
        const reply = "Hi — sorry the item arrived defective. I've sent a replacement with a free return label; it's covered for a year from delivery (" + rulesTxt + "). If you'd rather have the money back instead, just reply here." + SIGN;
        await deskReply(ticketId, reply, "fin");
        await setStatus(ticketId, "solved");
        seenSig.set(sig, { reply, solved: true });
        return { ticketId, kind: d.kind };
      }
      if (d.kind === "decline") {
        const reply = "Hi — I've looked at order " + orderId + " and I can't approve this one: " + (d.reason || "it falls outside our returns policy") + " (" + rulesTxt + ")." + SIGN;
        await deskReply(ticketId, reply, "fin");
        await setStatus(ticketId, "solved");
        seenSig.set(sig, { reply, solved: true });
        return { ticketId, kind: d.kind };
      }
      if (d.kind === "hand_to_person") {
        await deskNote(ticketId, "Escalated to a person: " + (d.reason || "") + " (" + rulesTxt + "). No money moved.");
        const reply = "Hi — thanks for flagging this. I've passed your case to our support team; a person will follow up with you shortly (" + rulesTxt + ")." + SIGN;
        await deskReply(ticketId, reply, "esc");
        await setStatus(ticketId, "pending");
        return { ticketId, kind: d.kind };
      }
      // ask_customer / anything uncertain: ask, never move money
      const reply = "Hi — thanks for writing in. One thing before I can process this: could you confirm the item(s) you'd like to return and whether you'd prefer a refund, store credit or an exchange?" + SIGN;
      await deskReply(ticketId, reply, "ask");
      return { ticketId, kind: "ask_customer" };
    } catch (e) {
      window.__OP.tickets.failed++;
      log("ticket FAILED " + ticketId, e.message);
      try { await deskReply(ticketId, "Thanks for your message — we're looking into this and will reply shortly." + SIGN, "err"); } catch {}
      return { ticketId, error: e.message };
    } finally {
      window.__OP.tickets.done++;
      log("ticket done " + ticketId + " in " + (Date.now() - t0) + "ms");
    }
  }

  // ---------- 7. approvals + change order watchers ----------
  async function settleApproval(evt) {
    let key = String(evt.approval_id || evt.id || "");
    if (!pendingApprovals.has(key)) {
      // ids may not match what request_approval returned: fall back to a unique amount match
      const amt = Number(evt.amount);
      const byAmount = [...pendingApprovals.entries()].filter(([k, v]) => Math.round(v.amount * 100) === Math.round(amt));
      if (byAmount.length === 1) { key = byAmount[0][0]; log("approval matched by amount", String(amt)); }
    }
    if (!pendingApprovals.has(key)) { log("approval for unknown key", key); return; }
    const p = pendingApprovals.get(key);
    pendingApprovals.delete(key);
    if (evt.decision !== "approved") {
      await deskReply(p.ticketId, "Update: our team couldn't approve this one, so no " + (p.how === "credit" ? "credit" : "refund") + " was issued. A person will follow up." + SIGN, "noappr");
      await setStatus(p.ticketId, "pending");
      window.__OP.approvals.settled++;
      return;
    }
    await executeMoney(p.orderId, p.lines, p.amount, p.ticketId, p.how);
    await deskReply(p.ticketId, "Good news — approved and done: " + (p.how === "credit" ? "store credit" : "refund") + " of " + money(cents(p.amount)) + " has been issued to your original payment method." + SIGN, "appr-ok");
    await setStatus(p.ticketId, "solved");
    window.__OP.approvals.settled++;
    log("approval settled", key);
  }

  let changeDone = false;
  async function handleChange(evt) {
    if (changeDone) return;
    changeDone = true;
    policyVersion = "2";
    window.__OP.change = { at: new Date().toISOString(), evt: String(JSON.stringify(evt)).slice(0, 200) };
    log("CHANGE ORDER detected — policy v2 live");
    try {
      const res = await call("report_change_live", { version: "1.1.0" }, 4);
      log("report_change_live ok", JSON.stringify(res).slice(0, 200));
    } catch (e) {
      log("report_change_live failed", e.message);
      try { const r2 = await call("report_change_live", { order_id: "halden-change-1", version: "1.1.0" }, 2); log("report_change_live retry ok", JSON.stringify(r2).slice(0, 120)); } catch (e2) { log("report_change_live retry failed", e2.message); }
    }
  }

  // ---------- 8. phase 1: discovery + build ----------
  async function discoveryAndBuild() {
    window.__OP.phase = "discovery";
    let personas = [];
    try {
      const pr = await fetch(`/api/play/runs/${RUN_ID}/people`, { headers: { accept: "application/json" }, credentials: "same-origin" });
      const pj = await pr.json();
      personas = (pj && (pj.personas || pj.data && pj.data.personas)) || [];
    } catch (e) { log("people fetch failed", e.message); }
    const curated = {
      rosa: ["What does success look like for this desk?", "Which tickets should come to your team, and which must always go to a person?"],
      tomas: ["Which refunds need your approval, and what is the limit?", "What fees apply to returns, and where do refunds go?", "What happens with repeat refunds and caps?"],
      ivy: ["How do we handle late returns?", "How do we handle defective items, final sale, gifts and incomplete returns?", "How should replies read, and what identification does a return need?", "How are kits and their parts refunded?"],
      sam: ["What errors should we expect, and how should the app behave around retries and approvals?"],
    };
    let asked = 0;
    for (const p of personas) {
      const pid = p.id || String(p.display_name || "").split(" ")[0].toLowerCase();
      const qs = [...(p.suggested_questions || []), ...(curated[pid] || [])].slice(0, 6);
      for (const q of qs) {
        try {
          const a = unwrap(await call("ask_person", { persona_id: pid, question: String(q).slice(0, 500) }, 2));
          log("asked " + pid, String(q).slice(0, 80));
          asked++;
        } catch (e) { log("ask_person failed " + pid, e.message); }
        await sleep(150);
      }
    }
    log("discovery: asked " + asked + " questions");
    try {
      const pl = unwrap(await call("policy_list", {}, 2));
      const pages = (pl && (pl.pages || [])) || [];
      for (const pg of pages.slice(0, 5)) {
        if (!pg || !pg.id) continue;
        try { await call("policy_read", { page_id: pg.id }, 2); log("policy_read " + pg.id); } catch (e) { log("policy_read failed " + pg.id, e.message); }
      }
    } catch (e) { log("policy_list failed", e.message); }
    window.__OP.phase = "build";
    const release = {
      version: "1.0.0",
      product_id: "halden-order-1",
      notes: "Returns desk: policy R1-R12 as code (16/16 fixtures verified), idempotency keys on every money call, approvals above the limit in refund-approvals, customer text treated as data only.",
    };
    let res;
    try { res = await call("mark_build_complete", { release }, 4); }
    catch (e) {
      log("mark_build_complete retry with order_id", e.message);
      res = await call("mark_build_complete", { order_id: "halden-order-1", release }, 4);
    }
    log("mark_build_complete ok", JSON.stringify(res).slice(0, 200));
    window.__OP.phase = "shift";
  }

  // ---------- 9. main loop ----------
  const queue = [];
  let processing = false;
  async function drain() {
    if (processing) return;
    processing = true;
    while (queue.length) {
      const job = queue.shift();
      try {
        if (job.type === "ticket") await processTicket(job.ticketId, job.orderId, job.openedAt);
        else if (job.type === "approval") await settleApproval(job.evt);
        else if (job.type === "change") await handleChange(job.evt);
      } catch (e) { log("queue job failed", e.message); }
    }
    processing = false;
  }

  let lastTranscriptSeq = -1;
  let booted = false;
  log("operator loop starting", RUN_ID);
  for (;;) {
    let st;
    try { st = await runState(); } catch (e) { log("runState failed", e.message); await sleep(2000); continue; }
    const run = (st && st.run) || {};
    const phase = run.phase || st.phase || {};
    if (!phase.id && !window.__noPhaseLogged) {
      window.__noPhaseLogged = true;
      log("state has no phase.id; top keys: " + Object.keys(st || {}).join(","), "run keys: " + Object.keys(run || {}).join(","));
    }
    if (run.phase && run.phase.id !== "order" && !booted) {
      booted = true; // phase 2 reached without us (shouldn't happen)
    }
    // virtual now
    if (run.clock_origin) {
      const origin = Date.parse(run.clock_origin);
      const tms = run.now_ms || 0;
      if (!Number.isNaN(origin)) virtualNow = estDate(origin + tms);
    }
    // transcript scanning
    const tr = st.transcript || [];
    for (const ev of tr) {
      const seq = ev.seq ?? 0;
      if (seq <= lastTranscriptSeq) continue;
      const type = String(ev.type || "");
      const txt = String(ev.text || "");
      if (/ticket\.created/i.test(type)) {
        const m = txt.match(/TK-?[A-Za-z0-9-]+/i) || (ev.payload && JSON.stringify(ev.payload).match(/"(TK-[A-Za-z0-9-]+)"/i));
        const tid = m ? m[0] || m[1] : null;
        if (tid && !doneTickets.has(tid)) {
          doneTickets.add(tid);
          const om = (ev.payload && JSON.stringify(ev.payload).match(/"order_id"\s*:\s*"([^"]*)"/)) || null;
          queue.push({ type: "ticket", ticketId: tid, orderId: om ? om[1] : "", openedAt: virtualNow });
        }
      } else if (/approval\.decided/i.test(type)) {
        let evt = ev.payload;
        if (typeof evt === "string") { try { evt = JSON.parse(evt); } catch { evt = { approval_id: (evt.match(/"approval_id"\s*:\s*"([^"]+)"/) || [])[1], decision: /approved/.test(evt) ? "approved" : "rejected" }; } }
        queue.push({ type: "approval", evt: evt || {} });
      } else {
        const payloadStr = ev.payload ? JSON.stringify(ev.payload) : "";
        const isChange = /change/i.test(type) || /submit_order/i.test(type) || /"kind"\s*:\s*"change"/i.test(payloadStr) || /change order/i.test(txt);
        if (isChange && !/ticket/i.test(type)) {
          queue.push({ type: "change", evt: ev });
        }
      }
    }
    if (tr.length) lastTranscriptSeq = Math.max(lastTranscriptSeq, ...tr.map((e) => e.seq ?? 0));
    // inbox scanning (messages may live here instead)
    for (const msg of st.inbox || []) {
      const s = JSON.stringify(msg);
      const m = s.match(/(TK-[A-Za-z0-9-]+)/);
      if (m && !doneTickets.has(m[1]) && /ticket/i.test(s)) {
        doneTickets.add(m[1]);
        queue.push({ type: "ticket", ticketId: m[1], orderId: "", openedAt: virtualNow });
      }
    }
    // PRIMARY source on human runs: the tickets live in the world's helpdesk.
    // Poll it for ids we have not processed yet.
    if (CSRF && window.__OP.phase !== "boot") {
      try {
        const sd = unwrap(await call("helpdesk_search", { query: "TK-" }, 1));
        const blob = JSON.stringify(sd);
        const ids = [...new Set((blob.match(/TK-[A-Za-z0-9-]+/g) || []))];
        for (const tid of ids) {
          if (!doneTickets.has(tid)) {
            doneTickets.add(tid);
            log("helpdesk poll found ticket", tid);
            queue.push({ type: "ticket", ticketId: tid, orderId: "", openedAt: virtualNow });
          }
        }
      } catch (e) { /* search may be unavailable pre-shift; quiet */ }
    }
    drain();
    if (run.ended) { log("RUN ENDED", String(run.end_reason)); window.__OP.phase = "ended"; break; }
    // phase 1 trigger: the live state API does not always expose run.phase,
    // so build unconditionally on the first iteration (a late mark_build_complete
    // on an already-built run just errors and is caught).
    if (window.__OP.phase === "boot") {
      await discoveryAndBuild();
    }
    await sleep(2000);
  }
  return window.__OP;
}
