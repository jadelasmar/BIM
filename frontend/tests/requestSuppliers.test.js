// Unit tests for utils/requestSuppliers.js, run with Node's built-in runner
// (`node --test frontend/tests/requestSuppliers.test.js`); the backend suite runs them too
// (test_request_suppliers.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaultLineSuppliers,
  firstWaitingSupplierId,
  groupLinesBySupplier,
  lineSuppliersPayload,
  outstandingLinesFor,
  supplierGroupMessage,
  suppliersLabel,
  waitingSuppliersText
} from "../src/utils/requestSuppliers.js";

const suppliers = [
  { id: 1, name: "CTNet", email: "ct@example.com", phone: "+961 1 111" },
  { id: 2, name: "ayoubcomputers", email: "", phone: "" }
];
const record = {
  request_number: "REQ-2026-0001",
  po_number: "PO-7",
  supplier: null,
  supplier_name: "",
  suppliers: [
    { id: 1, name: "CTNet" },
    { id: 2, name: "ayoubcomputers" }
  ],
  waiting_suppliers: ["CTNet", "ayoubcomputers"],
  lines: [
    { id: 10, product: 100, product_name: "Sunmi POS", quantity: 1, outstanding: 1, supplier: 1, supplier_name: "CTNet", suggested_supplier: null },
    { id: 11, product: 101, product_name: "Xprinter", quantity: 2, outstanding: 2, supplier: 2, supplier_name: "ayoubcomputers", suggested_supplier: null },
    { id: 12, product: 102, product_name: "Cash drawer", quantity: 1, outstanding: 1, supplier: 1, supplier_name: "CTNet", suggested_supplier: null }
  ]
};

test("groups lines by supplier in first-seen order with contact details", () => {
  const groups = groupLinesBySupplier(record.lines, suppliers);
  assert.deepEqual(groups.map((group) => group.name), ["CTNet", "ayoubcomputers"]);
  assert.deepEqual(groups[0].lines.map((line) => line.product_name), ["Sunmi POS", "Cash drawer"]);
  assert.equal(groups[0].email, "ct@example.com");
  assert.equal(groups[1].phone, "");
  assert.equal(groups[0].outstanding, 2);
});

test("lines without a supplier form a last group; choices replace saved suppliers", () => {
  const lines = [{ ...record.lines[0], supplier: null }, record.lines[1]];
  const groups = groupLinesBySupplier(lines, suppliers);
  assert.deepEqual(groups.map((group) => group.key), ["2", "none"]);
  const chosen = groupLinesBySupplier(lines, suppliers, { 10: "2", 11: "2" });
  assert.equal(chosen.length, 1);
  assert.equal(chosen[0].lines.length, 2);
});

test("a supplier's message lists only its lines, with the PO number and no prices", () => {
  const [ctnet, ayoub] = groupLinesBySupplier(record.lines, suppliers);
  const message = supplierGroupMessage(ctnet, record);
  assert.match(message.body, /Hello CTNet,/);
  assert.match(message.body, /- 1 × Sunmi POS/);
  assert.match(message.body, /- 1 × Cash drawer/);
  assert.doesNotMatch(message.body, /Xprinter/);
  assert.match(message.body, /PO number: PO-7/);
  assert.doesNotMatch(message.body, /\$|price|cost/i);
  assert.match(supplierGroupMessage(ayoub, record).body, /- 2 × Xprinter/);
});

test("waiting text and supplier label", () => {
  assert.equal(waitingSuppliersText(record), "Waiting: CTNet, ayoubcomputers");
  assert.equal(waitingSuppliersText({ waiting_suppliers: [] }), "");
  assert.equal(suppliersLabel(record), "Several suppliers");
  assert.equal(suppliersLabel({ suppliers: [{ id: 1, name: "CTNet" }] }), "CTNet");
  assert.equal(suppliersLabel({ suppliers: [], supplier_name: "Old Co" }), "Old Co");
});

test("order panel defaults: own supplier, then last used, then the request's", () => {
  const lines = [
    { id: 1, supplier: 5, suggested_supplier: 6 },
    { id: 2, supplier: null, suggested_supplier: 6 },
    { id: 3, supplier: null, suggested_supplier: null }
  ];
  assert.deepEqual(defaultLineSuppliers({ supplier: 9, lines }), { 1: "5", 2: "6", 3: "9" });
  assert.deepEqual(defaultLineSuppliers({ supplier: null, lines }), { 1: "5", 2: "6", 3: "" });
});

test("line_suppliers payload: ids for saved suppliers, names for new ones, error when missing", () => {
  const lines = record.lines.slice(0, 2);
  const list = [...suppliers, { id: "pending-1", name: "New Vendor", __pending: true }];
  assert.deepEqual(lineSuppliersPayload(lines, { 10: "1", 11: "pending-1" }, list), [
    { line: 10, supplier: 1 },
    { line: 11, supplier_name_input: "New Vendor" }
  ]);
  assert.throws(() => lineSuppliersPayload(lines, { 10: "1", 11: "" }, list), /Choose the supplier for Xprinter\./);
});

test("receiving picks the first supplier that still owes lines and only its lines", () => {
  assert.equal(firstWaitingSupplierId(record), "1");
  const partly = {
    ...record,
    lines: record.lines.map((line) => (line.supplier === 1 ? { ...line, outstanding: 0 } : line))
  };
  assert.equal(firstWaitingSupplierId(partly), "2");
  assert.deepEqual(outstandingLinesFor(partly, "2").map((line) => line.id), [11]);
  assert.deepEqual(outstandingLinesFor(partly, "1"), []);
  assert.equal(firstWaitingSupplierId({ lines: [] }), "");
});
