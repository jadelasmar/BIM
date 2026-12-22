// Unit tests for utils/taskloggerExport.js (`node --test frontend/tests/taskloggerExport.test.js`); the
// backend suite runs them too (test_share_messages.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TASKLOGGER_EXPORT_BOOKMARK,
  TASKLOGGER_EXPORT_SOURCE,
  parseCompaniesFile
} from "../src/utils/taskloggerExport.js";

test("the bookmark is a javascript: link whose code is valid and reads only the five fields", () => {
  assert.ok(TASKLOGGER_EXPORT_BOOKMARK.startsWith("javascript:"));
  const code = decodeURIComponent(TASKLOGGER_EXPORT_BOOKMARK.slice("javascript:".length));
  assert.equal(code, TASKLOGGER_EXPORT_SOURCE);
  assert.doesNotThrow(() => new Function(code));
  for (const field of ["id", "client_id", "business_name", "is_closed", "is_black_listed"]) {
    assert.ok(code.includes(field), field);
  }
  assert.ok(code.includes("bimpos.lb"));
  assert.ok(!/phone|contact|password|email/i.test(code));
});

test("a companies file is read into the list to send", () => {
  const text = JSON.stringify([{ id: 1, client_id: "A1", business_name: "Acme", is_closed: false, is_black_listed: false }]);
  assert.deepEqual(parseCompaniesFile(text).length, 1);
});

test("a file that is not a companies list is refused with a plain message", () => {
  assert.throws(() => parseCompaniesFile("not json"), /not a Tasklogger companies file/);
  assert.throws(() => parseCompaniesFile("{}"), /not a Tasklogger companies file/);
  assert.throws(() => parseCompaniesFile("[]"), /no companies/);
});
