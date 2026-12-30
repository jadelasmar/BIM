import { formatDate } from "./formatters.js";

// Message drafts for email and WhatsApp click-to-chat. Pure: text in, text
// and links out. BIM Nexus never sends anything; each link opens a draft the
// user reviews and sends. Reference numbers and quantities only, never money.
// Unit tests: frontend/tests/shareMessages.test.js.

// Long links break: Windows mail handlers cut mailto links near 2,000
// characters, and very long wa.me links fail to open. A longer body is cut on
// whole lines and the full text goes to the clipboard instead.
export const MAILTO_MAX_LENGTH = 1900;
export const WHATSAPP_MAX_LENGTH = 6000;

const CUT_NOTE = (count) => `...${count} more ${count === 1 ? "line is" : "lines are"} on your clipboard: paste them here.`;

// wa.me wants the full international number as digits only: no +, spaces,
// dashes or brackets, and no leading 00.
export function phoneDigits(phone) {
  const digits = String(phone || "").replace(/\D/g, "").replace(/^00/, "");
  return digits.length >= 6 ? digits : "";
}

function encodeAddress(email) {
  return encodeURIComponent(String(email || "").trim()).replace(/%40/g, "@");
}

// Keeps as many whole lines as fit within maxLength once encoded after prefix.
function fitBody(prefix, body, maxLength) {
  if ((prefix + encodeURIComponent(body)).length <= maxLength) return { text: body, truncated: false };
  const lines = body.split("\n");
  let kept = 0;
  let text = "";
  for (; kept < lines.length; kept += 1) {
    const next = [...lines.slice(0, kept + 1), CUT_NOTE(lines.length - kept - 1)].join("\n");
    if ((prefix + encodeURIComponent(next)).length > maxLength) break;
    text = next;
  }
  return { text: text || CUT_NOTE(lines.length), truncated: true };
}

// The draft links for one message. Without an email or phone the links still
// open, letting the user pick the recipient; hasEmail / hasPhone tell the
// caller whether a known contact was filled in.
export function shareLinks({ email = "", phone = "", subject = "", body = "" }) {
  const address = encodeAddress(email);
  const digits = phoneDigits(phone);
  const mailPrefix = `mailto:${address}?subject=${encodeURIComponent(subject)}&body=`;
  const mail = fitBody(mailPrefix, body, MAILTO_MAX_LENGTH);
  const chatPrefix = `https://wa.me/${digits}?text=`;
  const chat = fitBody(chatPrefix, body, WHATSAPP_MAX_LENGTH);
  return {
    mailto: mailPrefix + encodeURIComponent(mail.text),
    whatsapp: chatPrefix + encodeURIComponent(chat.text),
    mailTruncated: mail.truncated,
    whatsappTruncated: chat.truncated,
    hasEmail: Boolean(address),
    hasPhone: Boolean(digits)
  };
}

function greeting(name) {
  return name ? `Hello ${name},` : "Hello,";
}

// The order to a supplier: what and how many, with the PO number. Lines are
// { product, quantity }; a line with nothing to order is left out.
export function supplierPoMessage({ supplierName = "", poNumber = "", requestNumber = "", lines = [] }) {
  const items = lines.filter((line) => Number(line.quantity) > 0).map((line) => `- ${line.quantity} × ${line.product}`);
  const body = [
    greeting(supplierName),
    "",
    "Please supply the following items:",
    "",
    ...items,
    "",
    ...(poNumber ? [`PO number: ${poNumber}`, ""] : []),
    "Please confirm availability and the expected delivery date.",
    "",
    "Thank you."
  ].join("\n");
  return { subject: poNumber ? `Purchase order ${poNumber}` : `Order request ${requestNumber}`, body };
}

// The serials of what was delivered to a client. Lines are { product, serial,
// count }: a real serial one line each, generic units one line with a count.
export function clientSerialsMessage({
  clientName = "",
  requestNumber = "",
  deliveryDate = "",
  invoiceNumber = "",
  poNumber = "",
  lines = []
}) {
  const references = [
    `Delivery date: ${formatDate(deliveryDate)}`,
    `Reference: ${requestNumber}`,
    ...(invoiceNumber ? [`Invoice / Quotation #: ${invoiceNumber}`] : []),
    ...(poNumber ? [`PO number: ${poNumber}`] : [])
  ];
  const items = lines.map((line) =>
    line.serial ? `- ${line.product}: ${line.serial}` : `- ${line.product}: no serial × ${line.count}`
  );
  const body = [
    greeting(clientName),
    "",
    "Here are the items we delivered and their serial numbers.",
    "",
    ...references,
    "",
    ...items,
    "",
    "Thank you."
  ].join("\n");
  return { subject: `Delivered items and serial numbers - ${requestNumber}`, body };
}

// "RE: subject" for a reply, without doubling an existing RE:.
export function replySubject(subject) {
  const text = String(subject || "").trim();
  if (!text) return "RE: Quotation";
  return /^re:/i.test(text) ? text : `RE: ${text}`;
}

// The request to accounting to prepare the PO, grouped by supplier. `groups` are
// { supplier, lines: [{ product, quantity, price? }] }. A price is typed for
// this message only: client requests never store amounts.
export function askAccountingForPoMessage({ sourceEmail = null, clientName = "", groups = [] }) {
  const blocks = groups.map((group, index) => [
    `${index + 1}-${group.supplier}:`,
    ...group.lines
      .filter((line) => Number(line.quantity) > 0)
      .map((line) => {
        const price = String(line.price || "").replace(/[$+\s]/g, "");
        return `\u2022\t${line.quantity}*${line.product}${price ? ` | ${price}$+` : ""}`;
      })
  ]);
  const body = [
    "Dear Angie,",
    "",
    `Kindly prepare the following PO for ${clientName || "(client)"}:`,
    ...blocks.flat(),
    "",
    "Best Regards,"
  ].join("\n");
  const subject = sourceEmail ? replySubject(sourceEmail.subject) : `PO for ${clientName || "client"}`;
  return { to: sourceEmail?.sender || "", subject, body };
}
