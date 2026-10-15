/**
 * Search query validation + pagination (pure function, no DB).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSearchParams } from "../controllers/searchController.js";

test("defaults: page 1, limit 10, offset 0, radius 3, no coords", () => {
  const p = parseSearchParams({});
  assert.equal(p.page, 1);
  assert.equal(p.limit, 10);
  assert.equal(p.offset, 0);
  assert.equal(p.radiusKm, 3);
  assert.equal(p.hasCoords, false);
  assert.equal(p.categoryInput, "");
});

test("limit is capped at 20 (max page size)", () => {
  assert.equal(parseSearchParams({ limit: "100" }).limit, 20);
  assert.equal(parseSearchParams({ limit: "9999" }).limit, 20);
});

test("limit and page below 1 are clamped to 1", () => {
  assert.equal(parseSearchParams({ limit: "0" }).limit, 1);
  assert.equal(parseSearchParams({ limit: "-5" }).limit, 1);
  assert.equal(parseSearchParams({ page: "0" }).page, 1);
  assert.equal(parseSearchParams({ page: "-3" }).page, 1);
});

test("offset is derived from page and limit", () => {
  const p = parseSearchParams({ page: "3", limit: "5" });
  assert.equal(p.page, 3);
  assert.equal(p.limit, 5);
  assert.equal(p.offset, 10);
});

test("non-numeric page/limit fall back to defaults", () => {
  const p = parseSearchParams({ page: "abc", limit: "xyz" });
  assert.equal(p.page, 1);
  assert.equal(p.limit, 10);
});

test("radius is clamped to 1..50 km", () => {
  assert.equal(parseSearchParams({ radius: "999" }).radiusKm, 50);
  assert.equal(parseSearchParams({ radius: "0" }).radiusKm, 1);
  assert.equal(parseSearchParams({ radius: "12" }).radiusKm, 12);
});

test("coords are only accepted when lat/lng are valid", () => {
  assert.equal(parseSearchParams({ lat: "9.05", lng: "7.49" }).hasCoords, true);
  assert.equal(parseSearchParams({ lat: "91", lng: "7.49" }).hasCoords, false);
  assert.equal(parseSearchParams({ lat: "9.05", lng: "181" }).hasCoords, false);
  assert.equal(parseSearchParams({ lat: "9.05" }).hasCoords, false);
  assert.equal(parseSearchParams({ lat: "abc", lng: "7.49" }).hasCoords, false);
});

test("category is trimmed", () => {
  assert.equal(parseSearchParams({ category: "  Plumbing  " }).categoryInput, "Plumbing");
});
