// Unit tests for utils/taskloggerExport.js (`node --test frontend/tests/taskloggerExport.test.js`); the
// backend suite runs them too (test_share_messages.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCompaniesFile, taskloggerExportBookmark, taskloggerExportSource } from "../src/utils/taskloggerExport.js";

const BIM = "http://192.168.1.50:8000";
const TASKLOGGER_EXPORT_SOURCE = taskloggerExportSource(BIM);
const TASKLOGGER_EXPORT_BOOKMARK = taskloggerExportBookmark(BIM);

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

import {
  TASKLOGGER_COMPANIES_URL,
  TASKLOGGER_ORIGIN,
  bimSyncWindowName,
  readTaskloggerMessage
} from "../src/utils/taskloggerExport.js";

test("the tab BIM opens is named so the bookmark and the extension know where to reply", () => {
  assert.equal(bimSyncWindowName("http://127.0.0.1:8001"), "bim-sync|http://127.0.0.1:8001");
  assert.ok(TASKLOGGER_COMPANIES_URL.startsWith(TASKLOGGER_ORIGIN + "/"));
});

test("the bookmark replies to the BIM tab that opened it, and downloads a file otherwise", () => {
  assert.ok(TASKLOGGER_EXPORT_SOURCE.includes("window.opener.postMessage"));
  // BIM's own address is written into the script: a window name is never trusted as the reply address.
  assert.ok(TASKLOGGER_EXPORT_SOURCE.includes(JSON.stringify(BIM)));
  assert.ok(TASKLOGGER_EXPORT_SOURCE.includes('window.name === "bim-sync|" + bimOrigin'));
  assert.ok(!TASKLOGGER_EXPORT_SOURCE.includes("exec(window.name"));
  assert.ok(taskloggerExportSource("http://other:1").includes('"http://other:1"'));
  assert.ok(TASKLOGGER_EXPORT_SOURCE.includes("tasklogger-companies.json"));
});

test("only the Tasklogger tab BIM opened can send companies back", () => {
  const tab = {};
  const good = { origin: TASKLOGGER_ORIGIN, source: tab, data: { type: "bim-tasklogger-companies", companies: [{ id: 1 }] } };
  assert.deepEqual(readTaskloggerMessage(good, tab), { companies: [{ id: 1 }] });
  assert.equal(readTaskloggerMessage({ ...good, origin: "https://evil.example" }, tab), null);
  assert.equal(readTaskloggerMessage({ ...good, source: {} }, tab), null);
  assert.equal(readTaskloggerMessage({ ...good, data: { type: "other" } }, tab), null);
  assert.equal(readTaskloggerMessage({ ...good, data: null }, tab), null);
  assert.equal(readTaskloggerMessage(good, null), null);
});

test("a Tasklogger error message is passed on with its text", () => {
  const tab = {};
  const event = { origin: TASKLOGGER_ORIGIN, source: tab, data: { type: "bim-tasklogger-error", message: "Sign in first." } };
  assert.deepEqual(readTaskloggerMessage(event, tab), { error: "Sign in first." });
  const bare = { ...event, data: { type: "bim-tasklogger-error" } };
  assert.match(readTaskloggerMessage(bare, tab).error, /Tasklogger/);
});
