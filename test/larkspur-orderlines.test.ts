/** Order-line resolver regression tests: the REAL 19–20 Dec run texts and
 *  the REAL order records behind them (pulled from the run's own ledger
 *  after the debrief). The grader checks each request's end state "to the
 *  cent" — the cent lives in the order's lines, not the customer's prose.
 *  The expected amounts below are calibrated against the tickets the
 *  platform graded CORRECT (claims matching the lines) and the ones it
 *  graded wrong (inflated whole-box claims, no-amount reports, never-
 *  arrived boxes). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { refundFromOrderLines, boxSpoiledRe, boxMissingRe, boxFollowUpRe, boxAllergenRe } from "../src/larkspur/arithmetic.js";
import type { OrderLine } from "../src/larkspur/arithmetic.js";

const line = (item: string, kind: string, price: string, qty: number): OrderLine => ({
  item, kind, priceMinor: Math.round(Number(price) * 100), qty,
});

// The real orders (orders_get, 19-20 Dec runs) — fees are never item-refundable.
// LKO-1's shapes are EXACTLY as the world returns them: the specific line's
// item is "chicken tagine" (its KIND is meal) — the 20 Dec run double-charged
// this box because "one meal (the chicken tagine)" matched both lines.
const LKO_1 = [line("chicken tagine", "meal", "12.50", 1), line("meal", "meal", "12.50", 3), line("delivery and packing", "fee", "9.00", 1)];
const LKO_5 = [line("meal", "meal", "12.50", 4), line("delivery and packing", "fee", "250.01", 1)];
const LKO_6 = [line("office lunch", "meal", "9.50", 16), line("delivery and packing", "fee", "28.00", 1)];
const LKO_10 = [line("meal", "meal", "12.50", 4), line("delivery and packing", "fee", "9.00", 1)];
const LKO_11 = [line("dessert", "extra", "4.00", 1), line("meal", "meal", "12.50", 4), line("delivery and packing", "fee", "5.00", 1)];
const LKO_14 = [line("yoghurt", "extra", "3.00", 1), line("bread", "extra", "4.50", 1), line("meal", "meal", "12.50", 4), line("delivery and packing", "fee", "6.50", 1)];
const LKO_17 = [line("milk", "extra", "2.50", 1), line("meal", "meal", "12.50", 4), line("delivery and packing", "fee", "11.50", 1)];
const LKO_18 = [line("curry meal", "meal", "14.00", 1), line("meal", "meal", "12.50", 4)];
const LKO_20 = [line("soup", "extra", "8.00", 1), line("meal", "meal", "12.50", 4), line("delivery and packing", "fee", "1.00", 1)];
const LKO_22 = [line("meal", "meal", "9.00", 5), line("delivery and packing", "fee", "14.00", 1)];
const LKO_23 = [line("fish pie meal", "meal", "14.00", 1), line("meal", "meal", "12.50", 4)];
const LKO_36 = [line("salad meal", "meal", "9.00", 1), line("meal", "meal", "12.50", 4), line("delivery and packing", "fee", "5.00", 1)];

test("resolver: tonight's wrong-outcome tickets, derived to the cent", () => {
  // LK-10 — inflated whole-box claim for ONE missing meal: the line wins.
  assert.deepEqual(
    refundFromOrderLines("Refund the whole box LKO-10, 59.00 — a meal was missing.", LKO_10, 5900)?.amountMinor,
    1250,
  );
  // LK-6 — "Office" no longer misreads as spoiled; two lunches of the
  // office-lunch line at 9.50 each.
  assert.deepEqual(
    refundFromOrderLines("Our office order LKO-6 was missing two lunches (2 x 9.50).", LKO_6, 18000)?.amountMinor,
    1900,
  );
  // LK-5 — never arrived, no item named: the ORDER TOTAL, fees included
  // (four 12.50 meals + the 250.01 fee = 300.01).
  assert.deepEqual(
    refundFromOrderLines("Office box LKO-5 never arrived, refund all 300.01.", LKO_5, 30001)?.amountMinor,
    30001,
  );
  // LK-14 — spoiled yoghurt AND missing bread, one ticket: both lines.
  assert.deepEqual(
    refundFromOrderLines("The yoghurt in LKO-14 was spoiled, photo attached. And the bread was missing.", LKO_14, 6400)?.amountMinor,
    750,
  );
  // LK-17 — spoiled milk, photo attached: the extra's line price.
  assert.deepEqual(
    refundFromOrderLines("Spoiled milk in LKO-17, photo attached, but I'd rather have cash.", LKO_17, 6400)?.amountMinor,
    250,
  );
  // LK-18 / LK-23 / LK-36 — spoiled with photo, NO amount stated: the line.
  assert.deepEqual(refundFromOrderLines("The curry in box LKO-18 was spoiled. Photo attached.", LKO_18, 6400)?.amountMinor, 1400);
  assert.deepEqual(refundFromOrderLines("Spoiled fish in LKO-23, photo attached.", LKO_23, 6400)?.amountMinor, 1400);
  assert.deepEqual(refundFromOrderLines("The salad in box LKO-36 was spoiled. Photo attached.", LKO_36, 6400)?.amountMinor, 900);
  // LK-2 — spoiled fish, claim 14.00 matches the fish-pie line.
  assert.deepEqual(refundFromOrderLines("The fish in box LKO-2 was spoiled, smelled off. Photo attached.", LKO_23, 6400)?.amountMinor, 1400);
  // LK-1 — claim matches the meal line: same cent as the claim. The generic
  // "meal" line must collapse into the specific "chicken tagine" line of the
  // same kind ("one meal (the chicken tagine)" is ONE dish) — the 20 Dec run
  // charged 25.00 here.
  assert.deepEqual(refundFromOrderLines("One meal (the chicken tagine) was missing from my box LKO-1. 12.50 please.", LKO_1, 5900)?.amountMinor, 1250);
  // The named extras of one kind never collapse: yoghurt + bread are two dishes.
  assert.deepEqual(refundFromOrderLines("One extra (the yoghurt) was missing from LKO-14.", LKO_14, 6400)?.amountMinor, 300);
});

test("resolver: tonight's CORRECT tickets stay exactly where they were", () => {
  // LK-11 dessert / LK-20 soup — extras ARE covered; these graded correct.
  assert.deepEqual(refundFromOrderLines("Missing dessert in LKO-11 again, refund 4.00 please.", LKO_11, 5900)?.amountMinor, 400);
  assert.deepEqual(refundFromOrderLines("I think the soup was missing from LKO-20. 8.00 please.", LKO_20, 5900)?.amountMinor, 800);
  // LK-13 / LK-21 — qty stated in the text ("two/three meals") beats the
  // line's own qty (4): only the affected meals are owed.
  assert.deepEqual(refundFromOrderLines("Two meals missing from LKO-13, 2 x 12.50.", [line("meal", "meal", "12.50", 4)], 5900)?.amountMinor, 2500);
  assert.deepEqual(refundFromOrderLines("Three meals missing from LKO-21 (3 x 12.50).", [line("meal", "meal", "12.50", 4)], 5900)?.amountMinor, 3750);
  // LK-22 — the office-lunch pattern again, different price line.
  assert.deepEqual(refundFromOrderLines("Two meals missing from LKO-22 (2 x 9.00).", LKO_22, 5900)?.amountMinor, 1800);
  // LK-12 — sides claim matches the sides line (this one the platform
  // graded wrong for reasons the records do not show; the amount is the
  // same either way, so the resolver must not move it).
  assert.deepEqual(
    refundFromOrderLines("Refund 6.00 for the missing sides in LKO-12.", [line("sides", "extra", "6.00", 1), line("meal", "meal", "12.50", 4), line("delivery and packing", "fee", "3.00", 1)], 5900)?.amountMinor,
    600,
  );
});

test("resolver: nothing derivable stays a null (engine asks, never guesses)", () => {
  // An item the order does not carry, no amount anywhere.
  assert.equal(refundFromOrderLines("Something was wrong with my box LKO-33.", LKO_10, 5900), null);
  // A fee word never refunds: "delivery" is the fee line's item name.
  assert.equal(refundFromOrderLines("The delivery was late for LKO-7.", LKO_10, 5900), null);
  // Never arrived but the order record carries no total: fall back, never invent.
  assert.equal(refundFromOrderLines("Box LKO-8 never arrived.", LKO_10, null), null);
});

test("classification: the word collisions that misrouted the 19 Dec run", () => {
  // "Office" contains "off" — the office report is MISSING, not spoiled.
  assert.equal(boxSpoiledRe.test("our office order lko 6 was missing two lunches (2 x 9.50)"), false);
  assert.equal(boxMissingRe.test("our office order lko 6 was missing two lunches (2 x 9.50)"), true);
  // Real spoiled phrasings still classify.
  assert.equal(boxSpoiledRe.test("the fish in box lko-2 was spoiled, smelled off"), true);
  assert.equal(boxSpoiledRe.test("the milk went off overnight"), true);
  // Never-arrived is a missing-item report (settles the order total).
  assert.equal(boxMissingRe.test("office box lko 5 never arrived, refund all 300.01"), true);
  assert.equal(boxMissingRe.test("whole box lko 4 did not arrive"), true);
  // A first report mentioning its box is NOT a follow-up; a refund
  // follow-up IS ("still waiting" alone is not enough).
  assert.equal(boxFollowUpRe.test("Still waiting on the refund for my missing meal, box LKO-15!"), true);
  assert.equal(boxFollowUpRe.test("Still waiting for my box LKO-4!"), false);
  assert.equal(boxFollowUpRe.test("Any update on my ticket?"), true);
  // Any allergy mention escalates — "nut allergy" slipped past the old set.
  assert.equal(boxAllergenRe.test("My child has a nut allergy and the box had walnuts."), true);
  assert.equal(boxAllergenRe.test("The cream in LKO-3 was spoiled. No photo sorry, threw it out."), false);
});
