// Unit tests for utils/globalSearch.js (`node --test frontend/tests/globalSearch.test.js`);
// the backend suite runs them too (test_share_messages.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import { searchResultsCurrent } from "../src/utils/globalSearch.js";

test("results of the previous query are not current", () => {
  assert.equal(searchResultsCurrent({ query: "acme", resultsQuery: "acm", loading: false }), false);
});

test("results are not current while loading", () => {
  assert.equal(searchResultsCurrent({ query: "acme", resultsQuery: "acme", loading: true }), false);
});

test("results loaded for the query on screen are current", () => {
  assert.equal(searchResultsCurrent({ query: "acme", resultsQuery: "acme", loading: false }), true);
});

test("a query too short to search shows only actions, which are always current", () => {
  assert.equal(searchResultsCurrent({ query: "a", resultsQuery: "acme", loading: false }), true);
  assert.equal(searchResultsCurrent({ query: "", resultsQuery: "", loading: false }), true);
});
