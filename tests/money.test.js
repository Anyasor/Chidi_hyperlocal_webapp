/**
 * LocalPros · tests/money.test.js
 * Unit tests for the single money module (integer kobo).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  KOBO_PER_NAIRA,
  formatNaira,
  formatNairaRange,
  nairaToKobo,
  parseNairaToKobo,
} from "../lib/money.js";

test("KOBO_PER_NAIRA is 100", () => {
  assert.equal(KOBO_PER_NAIRA, 100);
});

test("formatNaira renders integer kobo as a Naira string", () => {
  assert.equal(formatNaira(1800000), "₦18,000");
  assert.equal(formatNaira(50000), "₦500");
  assert.equal(formatNaira(0), "₦0");
  assert.equal(formatNaira(4200000), "₦42,000");
});

test("formatNaira shows kobo remainders as two decimals", () => {
  assert.equal(formatNaira(1800050), "₦18,000.50");
  assert.equal(formatNaira(1), "₦0.01");
});

test("formatNaira handles negatives and invalid input", () => {
  assert.equal(formatNaira(-250000), "-₦2,500");
  assert.equal(formatNaira(null), "");
  assert.equal(formatNaira(undefined), "");
  assert.equal(formatNaira(""), "");
  assert.equal(formatNaira("not-a-number"), "");
});

test("parseNairaToKobo accepts common user inputs", () => {
  assert.equal(parseNairaToKobo("18000"), 1800000);
  assert.equal(parseNairaToKobo("18,000"), 1800000);
  assert.equal(parseNairaToKobo("₦18 000"), 1800000);
  assert.equal(parseNairaToKobo("18000.5"), 1800050);
  assert.equal(parseNairaToKobo("18000.50"), 1800050);
  assert.equal(parseNairaToKobo(18000), 1800000);
});

test("parseNairaToKobo rejects malformed or over-precise input", () => {
  assert.equal(parseNairaToKobo("18.999"), null);
  assert.equal(parseNairaToKobo("12abc"), null);
  assert.equal(parseNairaToKobo(""), null);
  assert.equal(parseNairaToKobo("   "), null);
  assert.equal(parseNairaToKobo(null), null);
  assert.equal(parseNairaToKobo(undefined), null);
});

test("kobo arithmetic is exact (no floating point)", () => {
  assert.equal(parseNairaToKobo("0.1") + parseNairaToKobo("0.2"), 30);
  assert.equal(parseNairaToKobo("0.10") + parseNairaToKobo("0.20"), 30);
});

test("nairaToKobo converts integer Naira to kobo", () => {
  assert.equal(nairaToKobo(500), 50000);
  assert.equal(nairaToKobo(100_000_000), 10_000_000_000);
});

test("parseNairaToKobo round-trips formatNaira output", () => {
  for (const kobo of [0, 1, 50000, 1800000, 2500000, 4200050]) {
    assert.equal(parseNairaToKobo(formatNaira(kobo)), kobo, `round-trip ${kobo}`);
  }
});

test("formatNairaRange formats a range or a flat amount", () => {
  assert.equal(formatNairaRange(1800000, 2500000), "₦18,000 – ₦25,000");
  assert.equal(formatNairaRange(1200000, null), "₦12,000 flat");
  assert.equal(formatNairaRange(1200000, undefined), "₦12,000 flat");
  assert.equal(formatNairaRange(1200000, 1200000), "₦12,000 flat");
});
