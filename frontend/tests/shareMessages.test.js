// Unit tests for utils/shareMessages.js, run with Node's built-in runner
// (`node --test frontend/tests/shareMessages.test.js`); the backend suite runs them too
// (test_share_messages.py). No extra dependency.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAILTO_MAX_LENGTH,
  askAccountingForPoMessage,
  replySubject,
  WHATSAPP_MAX_LENGTH,
  clientSerialsMessage,
  phoneDigits,
  shareLinks,
  supplierPoMessage
} from "../src/utils/shareMessages.js";

test("phoneDigits keeps digits only and drops a leading 00", () => {
  assert.equal(phoneDigits("+961 3 123-456"), "9613123456");
  assert.equal(phoneDigits("00961 (3) 123 456"), "9613123456");
  assert.equal(phoneDigits(""), "");
  assert.equal(phoneDigits(null), "");
  assert.equal(phoneDigits("ext. 12"), "", "too short to be a phone number");
});

test("shareLinks builds an encoded mailto with recipient and subject", () => {
  const links = shareLinks({ email: " sales@supplier.com ", subject: "PO 12 & more", body: "Line 1\nLine 2 ×" });
  assert.equal(
    links.mailto,
    "mailto:sales@supplier.com?subject=PO%2012%20%26%20more&body=Line%201%0ALine%202%20%C3%97"
  );
  assert.equal(links.mailTruncated, false);
});

test("shareLinks builds a wa.me click-to-chat link from the phone digits", () => {
  const links = shareLinks({ phone: "+961 3 123 456", subject: "S", body: "Hi & bye?" });
  assert.equal(links.whatsapp, "https://wa.me/9613123456?text=Hi%20%26%20bye%3F");
  assert.equal(links.whatsappTruncated, false);
});

test("without a recipient the links still open a draft to choose one", () => {
  const links = shareLinks({ subject: "S", body: "B" });
  assert.equal(links.mailto, "mailto:?subject=S&body=B");
  assert.equal(links.whatsapp, "https://wa.me/?text=B");
  assert.equal(links.hasEmail, false);
  assert.equal(links.hasPhone, false);
});

test("an email with odd characters is encoded, the @ stays readable", () => {
  const links = shareLinks({ email: "a b@x.com?cc=evil@x.com", subject: "", body: "" });
  assert.ok(links.mailto.startsWith("mailto:a%20b@x.com%3Fcc%3Devil@x.com?"));
});

test("a very long body is cut on whole lines to fit, and says so", () => {
  const lines = Array.from({ length: 2000 }, (_, index) => `Product ${index}: SERIAL-${String(index).padStart(6, "0")}`);
  const body = lines.join("\n");
  const links = shareLinks({ email: "a@b.com", phone: "96170000000", subject: "Serials", body });
  assert.ok(links.mailto.length <= MAILTO_MAX_LENGTH, `mailto is ${links.mailto.length}`);
  assert.ok(links.whatsapp.length <= WHATSAPP_MAX_LENGTH, `whatsapp is ${links.whatsapp.length}`);
  assert.equal(links.mailTruncated, true);
  assert.equal(links.whatsappTruncated, true);
  const mailBody = decodeURIComponent(links.mailto.split("&body=")[1]);
  assert.ok(mailBody.startsWith("Product 0: SERIAL-000000\n"));
  assert.match(mailBody, /more lines are on your clipboard/);
  assert.ok(!mailBody.includes("Product 1999"));
});

test("supplierPoMessage lists quantities and the PO number, never money", () => {
  const message = supplierPoMessage({
    supplierName: "Acme Supplies",
    poNumber: "PO-77",
    requestNumber: "CR-0001",
    lines: [
      { product: "Receipt printer", quantity: 2 },
      { product: "Cash drawer", quantity: 1 },
      { product: "Skipped", quantity: 0 }
    ]
  });
  assert.equal(message.subject, "Purchase order PO-77");
  assert.match(message.body, /^Hello Acme Supplies,/);
  assert.match(message.body, /PO number: PO-77/);
  assert.match(message.body, /- 2 × Receipt printer\n- 1 × Cash drawer/);
  assert.ok(!message.body.includes("Skipped"));
  assert.doesNotMatch(message.body, /price|cost|\$|USD|LBP|total/i);
});

test("supplierPoMessage without a PO falls back to our reference", () => {
  const message = supplierPoMessage({ supplierName: "", poNumber: "", requestNumber: "CR-0002", lines: [{ product: "X", quantity: 1 }] });
  assert.equal(message.subject, "Order request CR-0002");
  assert.match(message.body, /^Hello,/);
  assert.doesNotMatch(message.body, /PO number/);
});

test("clientSerialsMessage lists serials, generic counts, date and references", () => {
  const message = clientSerialsMessage({
    clientName: "Cafe Beirut",
    requestNumber: "CR-0003",
    deliveryDate: "2026-12-19",
    invoiceNumber: "INV-9",
    poNumber: "",
    lines: [
      { product: "Terminal", serial: "SN-1", count: 1 },
      { product: "Cable", serial: "", count: 3 }
    ]
  });
  assert.equal(message.subject, "Delivered items and serial numbers - CR-0003");
  assert.match(message.body, /^Hello Cafe Beirut,/);
  assert.match(message.body, /Delivery date: 19 Dec 2026/);
  assert.match(message.body, /Reference: CR-0003/);
  assert.match(message.body, /Invoice \/ Quotation #: INV-9/);
  assert.doesNotMatch(message.body, /PO number/);
  assert.match(message.body, /- Terminal: SN-1\n- Cable: no serial × 3/);
  assert.doesNotMatch(message.body, /price|cost/i);
});

test("replySubject adds RE: once", () => {
  assert.equal(replySubject("Quotation Q-1"), "RE: Quotation Q-1");
  assert.equal(replySubject("RE: Quotation Q-1"), "RE: Quotation Q-1");
  assert.equal(replySubject("re: x"), "re: x");
  assert.equal(replySubject(""), "RE: Quotation");
});

test("askAccountingForPoMessage asks for the PO grouped by supplier", () => {
  const message = askAccountingForPoMessage({
    sourceEmail: { sender: "tania@bim.test", subject: "Quotation Q-9" },
    clientName: "Makhlouf",
    groups: [
      { supplier: "CTNet", lines: [{ product: "POS Terminal", quantity: 2, price: "450$" }, { product: "Skipped", quantity: 0 }] },
      { supplier: "Ayoub", lines: [{ product: "Printer", quantity: 1 }] }
    ]
  });
  assert.equal(message.to, "tania@bim.test");
  assert.equal(message.subject, "RE: Quotation Q-9");
  assert.equal(
    message.body,
    "Dear Angie,\n\nKindly prepare the following PO for Makhlouf:\n1-CTNet:\n\u2022\t2*POS Terminal | 450$+\n2-Ayoub:\n\u2022\t1*Printer\n\nBest Regards,"
  );
  assert.equal(askAccountingForPoMessage({ clientName: "Makhlouf" }).subject, "PO for Makhlouf");
});
