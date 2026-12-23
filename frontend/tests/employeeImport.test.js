// Unit tests for utils/employeeImport.js and the users message of utils/taskloggerExport.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { looksLikeSharedAccount, sortUsersForImport } from "../src/utils/employeeImport.js";
import { bimUsersWindowName, readTaskloggerMessage, TASKLOGGER_ORIGIN } from "../src/utils/taskloggerExport.js";

test("shared and test logins are spotted by name; people are not", () => {
  for (const name of ["BIM  Supervisor", "BIM Upgrade", "Coderaas Tester", "Default Admin", "Jean Test Licensing"]) {
    assert.equal(looksLikeSharedAccount({ full_name: name }), true, name);
  }
  for (const name of ["Ann Lee", "Mira ", "Hussein Hodroj", "Rita Francis"]) {
    assert.equal(looksLikeSharedAccount({ full_name: name }), false, name);
  }
});

test("the import list puts people first, then shared logins, each by name", () => {
  const sorted = sortUsersForImport([
    { id: 1, full_name: "Zed Test" },
    { id: 2, full_name: "Bob" },
    { id: 3, full_name: "Ann" }
  ]);
  assert.deepEqual(sorted.map((u) => u.id), [3, 2, 1]);
});

test("a users message is believed only from the opened Tasklogger tab", () => {
  const tab = {};
  const event = { source: tab, origin: TASKLOGGER_ORIGIN, data: { type: "bim-tasklogger-users", users: [{ id: 1 }] } };
  assert.deepEqual(readTaskloggerMessage(event, tab), { users: [{ id: 1 }] });
  assert.equal(readTaskloggerMessage({ ...event, origin: "https://evil.example" }, tab), null);
  assert.equal(readTaskloggerMessage(event, {}), null);
  assert.equal(bimUsersWindowName("http://x:1"), "bim-sync-users|http://x:1");
});
