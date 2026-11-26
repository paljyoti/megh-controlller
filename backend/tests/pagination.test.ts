// Run: npx tsx --test tests/pagination.test.ts   (from backend/)
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPagination, parsePagination, parseSort } from "../src/utils/pagination.ts";

test("parsePagination defaults, clamps and ignores junk", () => {
  assert.deepEqual(parsePagination({}), { page: 1, limit: 10, skip: 0 });
  assert.deepEqual(parsePagination({ page: "3", limit: "25" }), { page: 3, limit: 25, skip: 50 });
  assert.equal(parsePagination({ limit: "100000" }).limit, 100);
  assert.equal(parsePagination({ limit: "0" }).limit, 1);
  assert.equal(parsePagination({ page: "-4" }).page, 1);
  assert.deepEqual(parsePagination({ page: "abc", limit: "x" }), { page: 1, limit: 10, skip: 0 });
});

test("buildPagination computes pages and never returns 0 pages", () => {
  assert.deepEqual(buildPagination(1, 10, 250), { page: 1, limit: 10, totalRecords: 250, totalPages: 25 });
  assert.equal(buildPagination(1, 10, 251).totalPages, 26);
  assert.equal(buildPagination(1, 10, 0).totalPages, 1);
});

test("parseSort whitelists columns and always adds id as tie-breaker", () => {
  const allowed = ["name", "createdAt"];
  assert.deepEqual(parseSort({}, allowed, { field: "createdAt", order: "desc" }), [{ createdAt: "desc" }, { id: "desc" }]);
  assert.deepEqual(parseSort({ sortBy: "name" }, allowed, { field: "createdAt", order: "desc" }), [{ name: "asc" }, { id: "asc" }]);
  assert.deepEqual(parseSort({ sortBy: "name", sortOrder: "desc" }, allowed, { field: "createdAt", order: "desc" }), [{ name: "desc" }, { id: "desc" }]);
  // a non-whitelisted column (e.g. an injection attempt) falls back to the default
  assert.deepEqual(parseSort({ sortBy: "password" }, allowed, { field: "createdAt", order: "desc" }), [{ createdAt: "desc" }, { id: "desc" }]);
});
