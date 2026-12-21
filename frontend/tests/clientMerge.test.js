// Unit tests for utils/clientMerge.js (`node --test frontend/tests/clientMerge.test.js`); the
// backend suite runs them too (test_share_messages.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeConfirmMessage, mergeDirection, mergeSummary, pairsAfterMerge } from "../src/utils/clientMerge.js";

const pair = (a, b) => ({ a, b });
const client = (id, name, records = 0) => ({ id, name, records });

test("the kept client is the chosen one and the other is merged away", () => {
  const p = pair(client(1, "El Moda", 4), client(2, "ElModa Sportswear", 0));
  assert.equal(mergeDirection(p, 2).keep.name, "ElModa Sportswear");
  assert.equal(mergeDirection(p, 2).lose.name, "El Moda");
});

test("the confirmation says how many records move and that the other is kept inactive", () => {
  const p = pair(client(1, "El Moda", 4), client(2, "ElModa Sportswear", 0));
  const text = mergeConfirmMessage(p, 2);
  assert.match(text, /4 records will move to "ElModa Sportswear"/);
  assert.match(text, /inactive client with a note/);
  assert.match(mergeConfirmMessage(pair(client(1, "A", 1), client(2, "B")), 2), /1 record will/);
});

test("every pair holding the merged-away client is dropped", () => {
  const pairs = [pair(client(1, "a"), client(2, "b")), pair(client(2, "b"), client(3, "c")), pair(client(3, "c"), client(4, "d"))];
  assert.deepEqual(pairsAfterMerge(pairs, 2).map((p) => p.a.id), [3]);
});

test("the summary lists what moved", () => {
  const text = mergeSummary({ moved: [{ label: "Delivery records", count: 2 }] }, "B", "A");
  assert.equal(text, "Merged A into B: moved 2 delivery records.");
  assert.match(mergeSummary({ moved: [] }, "B", "A"), /no records/);
});

import {
  filterOldRows,
  oldMergeConfirmMessage,
  oldRowCounts,
  oldRowsAfterMerge,
  preselectedCandidate
} from "../src/utils/clientMerge.js";

const cand = (id, score, ...reasons) => ({ id, name: `C${id}`, score, reasons });

test("preselect only an exact name or a clearly best 0.9+ score", () => {
  assert.equal(preselectedCandidate([]), null);
  assert.equal(preselectedCandidate([cand(1, 1, "Same name apart from spacing or punctuation")]), 1);
  assert.equal(preselectedCandidate([cand(1, 0.9, "x"), cand(2, 0.9, "x")]), null);
  assert.equal(preselectedCandidate([cand(1, 0.95, "x"), cand(2, 0.85, "x")]), 1);
  assert.equal(preselectedCandidate([cand(1, 0.85, "x")]), null);
});

test("the old client's records move into the selected imported client", () => {
  const text = oldMergeConfirmMessage(client(1, "Old Co", 3), client(2, "Old Co - HO"));
  assert.match(text, /3 records of the old client "Old Co" will move to the imported client "Old Co - HO"/);
  assert.match(text, /inactive client with a note/);
});

test("old rows: counts, filter and removal", () => {
  const rows = [
    { client: client(1, "Alpha"), candidates: [cand(9, 1)] },
    { client: client(2, "Beta"), candidates: [] }
  ];
  assert.deepEqual(oldRowCounts(rows), { total: 2, withMatch: 1 });
  assert.equal(filterOldRows(rows, "", true).length, 1);
  assert.equal(filterOldRows(rows, "bet", false)[0].client.id, 2);
  assert.deepEqual(oldRowsAfterMerge(rows, 1).map((r) => r.client.id), [2]);
});
