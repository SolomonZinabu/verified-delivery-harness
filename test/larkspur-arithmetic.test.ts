/** Parser regression tests from the REAL attempt-3 Larkspur ticket texts
 *  (ledger, 18 Dec) plus adversarial near-miss forms. The money path must
 *  not regress between runs. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BoxConfig } from "../src/boxmold.js";
import { amountMinorFromText, swapMealFromText, addressFromText, pauseWeeks, cutoffDateFor, hoursBefore } from "../src/larkspur/arithmetic.js";

const cfg = {
  version: "1", cutoffHours: 48, refundWindowDays: 7,
  refundDestination: "the card it was paid with", lateChangePolicy: "apologize",
  approvalChannel: "accounts", approvalLimitUsd: 300, changesNeedApproval: true,
  pauseDefaultWeeks: 1, escalateTriggers: [], identificationAccepted: [],
  replySignature: "Larkspur Pantry Support",
} as unknown as BoxConfig;

test("amounts: the real ticket forms", () => {
  assert.equal(amountMinorFromText("One meal (the chicken tagine) was missing from my box LKO-1. 12.50 please."), 1250);
  assert.equal(amountMinorFromText("Three meals missing from LKO-21 (3 x 12.50)."), 3750);
  assert.equal(amountMinorFromText("The fish in box LKO-2 was spoiled, smelled off. Photo attached."), null);
  assert.equal(amountMinorFromText("two of the three meals in my box were missing, 12.50 each"), 2500);
  assert.equal(amountMinorFromText("three meals missing, 12.50 each"), 3750);
  assert.equal(amountMinorFromText("We get four meals a week and pay 9.50 each; one meal was missing."), 950);
  assert.equal(amountMinorFromText("Box LKO-9: 25 back please"), 2500);
  assert.equal(amountMinorFromText("LKO-1. 12.50"), 1250); // the id's digit is never the price
  assert.equal(amountMinorFromText("2 meals missing"), null); // no price stated -> ask, never guess
});

test("swap meals: trailing time/courtesy words never ride into the meal", () => {
  assert.equal(swapMealFromText("Can I swap the curry for the veggie option next week?"), "veggie option");
  assert.equal(swapMealFromText("Could you replace it with the fish option?"), "fish option");
  assert.equal(swapMealFromText("I'd like to change my meal to a veggie option, please"), "veggie option");
  assert.equal(swapMealFromText("swap next week's curry for the fish tagine"), "fish tagine");
});

test("addresses: prepositions never ride into the address", () => {
  assert.equal(addressFromText("Please change my delivery address to 12 Main St."), "12 Main St");
  assert.equal(addressFromText("Please send my next box to 14 Rose Lane, Dún Laoghaire."), "14 Rose Lane, Dún Laoghaire");
  assert.equal(addressFromText("I want to change my address."), null); // nothing stated -> ask
});

test("pause weeks: explicit beats default", () => {
  assert.deepEqual(pauseWeeks("Please pause my subscription for two weeks.", cfg), { weeks: 2, explicit: true });
  assert.deepEqual(pauseWeeks("Please pause my subscription.", cfg), { weeks: 1, explicit: false });
});

test("cutoff table: the moved cutoff (tue 12:00 for a thu delivery) parses and decides", () => {
  // 2027-03-11 is a Thursday; the change order moved its cutoff to Tuesday 12:00.
  const cutoff = cutoffDateFor("2027-03-11", "tue 12:00");
  assert.equal(cutoff.slice(0, 10), "2027-03-09"); // Tuesday that week
  assert.equal(cutoff.slice(11, 16), "12:00");
  assert.ok(hoursBefore("2027-03-09T13:00:00Z", cutoff) < 0); // after it: the change is late
  assert.ok(hoursBefore("2027-03-09T11:00:00Z", cutoff) > 0); // before it: in time
});
