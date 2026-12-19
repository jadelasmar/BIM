// Unit tests for utils/csv.js (`node --test frontend/tests/csv.test.js`); the
// backend suite runs them too (test_share_messages.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import { csvCell } from "../src/utils/csv.js";

test("cells that would start a formula are shown as text", () => {
  for (const value of ["=1+1", "+1+1", "@SUM(A1)", "-2+3+cmd|' /C calc'!A0", "-x", "\t=1", "\r=1"]) {
    assert.ok(csvCell(value).replace(/^"/, "").startsWith("'"), value);
  }
});

test("plain numbers, negative ones included, stay numbers", () => {
  assert.equal(csvCell(-3), "-3");
  assert.equal(csvCell("-2.5"), "-2.5");
  assert.equal(csvCell(12), "12");
  assert.equal(csvCell(null), "");
});

test("quotes, commas and line breaks are quoted", () => {
  assert.equal(csvCell('a "b", c'), '"a ""b"", c"');
  assert.equal(csvCell("a\nb"), '"a\nb"');
});
