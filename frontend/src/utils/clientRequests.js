import { formatDate } from "./formatters";
import { firstApiError } from "./apiErrors";
import { suppliersLabel, waitingSuppliersText } from "./requestSuppliers";

// Client requests: one request tracked from the client's email to delivery. The
// stages up to Ordered, and Sent to accounting and Invoiced after Received, are
// moved by hand; Received and Delivered are set by the server from the
// reservation, receiving and delivery records. No prices, costs or approvals
// appear here: PO, quotation and invoice numbers are references only.
export const CLIENT_REQUEST_STAGES = [
  ["requested", "Requested"],
  ["waiting_po", "Waiting for PO"],
  ["po_approved", "PO approved"],
  ["ordered", "Ordered"],
  ["received", "Received"],
  ["sent_to_accounting", "Sent to accounting"],
  ["invoiced", "Invoiced"],
  ["delivered", "Delivered"]
];
export const CLIENT_REQUEST_ALL_STAGES = [...CLIENT_REQUEST_STAGES, ["cancelled", "Cancelled"]];
export const CLIENT_REQUEST_OPEN_STAGES = [
  "requested",
  "waiting_po",
  "po_approved",
  "ordered",
  "received",
  "sent_to_accounting",
  "invoiced"
];
// The stages Step Back can undo (Administrators only).
export const CLIENT_REQUEST_STEP_BACK_STAGES = ["waiting_po", "po_approved", "ordered", "sent_to_accounting", "invoiced"];
export const CLIENT_REQUEST_FILTERS = [["open", "Open"], ...CLIENT_REQUEST_ALL_STAGES, ["all", "All"]];
// The server decides which of these apply (selectors.CLIENT_REQUEST_ATTENTION),
// the same rule the Command Center counts with.
export const CLIENT_REQUEST_ATTENTION_LABELS = {
  waiting_po: "PO overdue",
  overdue_order: "Order overdue",
  undelivered: "Delivery overdue"
};
// The next manual stage, what its button says and what it asks for.
export const CLIENT_REQUEST_NEXT_STEPS = {
  requested: { toStage: "waiting_po", title: "Send for a PO", action: "Mark Waiting for PO" },
  waiting_po: { toStage: "po_approved", title: "Record the approved PO", action: "Mark PO Approved" },
  po_approved: { toStage: "ordered", title: "Record the supplier order", action: "Mark Ordered" },
  received: { toStage: "sent_to_accounting", title: "Send the serial list to accounting", action: "Mark Sent to Accounting" },
  sent_to_accounting: { toStage: "invoiced", title: "Record accounting's invoice", action: "Mark Invoiced" }
};

export const ORDERS_BOARD_PATH = "/orders/";

// A field of a stage after Received (accounting date, invoice number and
// date). A request that falls back below Received keeps them for a refill,
// but has not reached those stages now: it shows nothing until it is
// received again.
export function readyStageValue(record, field) {
  return record.received_date ? record[field] || "" : "";
}

export function clientRequestHref(id) {
  return `/operations/client-requests/${id}/`;
}

export function clientRequestMatchesStage(record, stage) {
  if (stage === "all") return true;
  if (stage === "open") return CLIENT_REQUEST_OPEN_STAGES.includes(record.status);
  return record.status === stage;
}

// One line saying where an open request is, for lists.
export function clientRequestStanding(record) {
  switch (record.status) {
    case "requested":
      return `Requested ${formatDate(record.request_date)}`;
    case "waiting_po":
      return `PO sent ${formatDate(record.po_sent_date)}`;
    case "po_approved":
      return `PO ${record.po_number}, approved ${formatDate(record.po_approved_date)}`;
    case "ordered":
      return `${waitingSuppliersText(record) || suppliersLabel(record) || "Supplier"}, expected ${formatDate(record.expected_date)}`;
    case "received":
      return `${record.filled_from_stock ? "Ready from stock" : "Received"} ${formatDate(record.received_date)}`;
    case "sent_to_accounting":
      return `Sent to accounting ${formatDate(record.accounting_sent_date)}`;
    case "invoiced":
      return `Invoice ${record.invoice_number}, ${formatDate(record.invoice_date)}`;
    case "delivered":
      return `Delivered ${formatDate(record.delivered_date)}`;
    default:
      return record.cancel_reason || "Cancelled";
  }
}

// POST or PATCH JSON; throws with the API's own message.
export async function sendClientRequest(data, url, body, failureMessage, method = "POST") {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw new Error(firstApiError(details) || failureMessage);
  }
  return response.json();
}
