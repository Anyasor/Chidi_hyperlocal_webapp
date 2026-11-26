/** LocalPros · tests/phone.test.js — Nigerian phone → wa.me normalization. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeNigerianPhone,
  toTelUrl,
  toWhatsAppUrl,
} from "../lib/phone.js";

test("080... numbers gain the 234 country code", () => {
  assert.equal(normalizeNigerianPhone("08012345678"), "2348012345678");
  assert.equal(toWhatsAppUrl("08012345678"), "https://wa.me/2348012345678");
});

test("formatted and international numbers normalize to the same digits", () => {
  assert.equal(normalizeNigerianPhone("+234 801 234 5678"), "2348012345678");
  assert.equal(normalizeNigerianPhone("2348012345678"), "2348012345678");
  assert.equal(normalizeNigerianPhone("801 234 5678"), "2348012345678");
});

test("tel links use the normalized international number", () => {
  assert.equal(toTelUrl("08012345678"), "tel:+2348012345678");
  assert.equal(toTelUrl("+234 801 234 5678"), "tel:+2348012345678");
  assert.equal(toTelUrl("not-a-phone"), null);
});

test("blank or non-Nigerian values produce no link", () => {
  assert.equal(normalizeNigerianPhone(null), null);
  assert.equal(normalizeNigerianPhone(""), null);
  assert.equal(normalizeNigerianPhone("12345"), null);
  assert.equal(toWhatsAppUrl("not-a-phone"), null);
});
