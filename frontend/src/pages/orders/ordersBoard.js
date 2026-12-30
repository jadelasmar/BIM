import { formatDate } from "../../utils/formatters";
import { firstApiError } from "../../utils/apiErrors";
import { oldestGenericUnits } from "../../components/stock/genericUnits";

// The Orders board: every open client request in the column that says what it
// waits for. The server decides the column (board_column) and how long the
// request has been in it (days_in_stage); these keys match
// selectors.CLIENT_REQUEST_BOARD_COLUMNS.
export const ORDER_COLUMNS = [
  { key: "waiting_po", label: "Waiting for PO" },
  { key: "to_order", label: "To order" },
  { key: "waiting_supplier", label: "Waiting for supplier" },
  { key: "to_accounting", label: "To send to accounting" },
  { key: "waiting_invoice", label: "Waiting for invoice" },
  { key: "to_deliver", label: "To deliver" }
];

// Documents read from email that could not become an order on their own wait in
// a column before the others. They are not client requests yet, so this column
// is not in ORDER_COLUMNS.
export const REVIEW_COLUMN = { key: "to_review", label: "To review" };

export function reviewDocuments(documents, { client, query }, today = new Date()) {
  const wanted = query.trim().toLowerCase();
  const day = (value) => new Date(value).setHours(0, 0, 0, 0);
  return (documents || [])
    .filter((document) => !client || String(document.client) === String(client))
    .filter((document) => {
      if (!wanted) return true;
      const text = [
        document.quote_number,
        document.client_name,
        document.client_label,
        document.subject,
        ...document.lines.map((line) => line.description)
      ];
      return text.filter(Boolean).join(" ").toLowerCase().includes(wanted);
    })
    .map((document) => {
      const since = document.received_at || document.created_at;
      return { ...document, days_in_stage: since ? Math.max(0, Math.round((day(today) - day(since)) / 86400000)) : null };
    })
    .sort((left, right) => (right.days_in_stage ?? 0) - (left.days_in_stage ?? 0));
}

// The card's one next step per request stage: the button text, the panel it
// opens and the permission flag that shows it.
export const ORDER_STEPS = {
  requested: { label: "Ask for PO", panel: "askPo", permission: "canEditClientRequest" },
  waiting_po: { label: "Record PO", panel: "recordPo", permission: "canEditClientRequest" },
  po_approved: { label: "Order", panel: "order", permission: "canEditClientRequest" },
  ordered: { label: "Receive", panel: "receive", permission: "canReceiveFromRequest" },
  received: { label: "Send to accounting", panel: "accounting", permission: "canEditClientRequest" },
  sent_to_accounting: { label: "Record invoice", panel: "invoice", permission: "canEditClientRequest" },
  invoiced: { label: "Deliver", panel: "deliver", permission: "canCreateDelivery" }
};

// Reserving from stock is offered until the units are all held.
const RESERVABLE_STAGES = ["requested", "waiting_po", "po_approved", "ordered"];

// Days in a column before the card's edge warns, then turns red.
const AGE_WARNING_DAYS = 3;
const AGE_DANGER_DAYS = 7;

export function ageTone(days) {
  if (days == null) return "neutral";
  if (days >= AGE_DANGER_DAYS) return "danger";
  if (days >= AGE_WARNING_DAYS) return "warning";
  return "neutral";
}

export function ageText(days) {
  if (days == null) return "";
  if (days === 0) return "Since today";
  return days === 1 ? "1 day here" : `${days} days here`;
}

export function canReserveFromStock(record) {
  return (
    RESERVABLE_STAGES.includes(record.status) &&
    record.lines.some((line) => line.outstanding > 0 && line.available_units > 0)
  );
}

// The lines a step applies to, split by where their units are: still to
// order, held for the client, or already delivered.
const READY_STAGES = ["received", "sent_to_accounting", "invoiced"];

export function orderLineParts(record) {
  const ready = READY_STAGES.includes(record.status);
  const parts = [];
  for (const line of record.lines) {
    const add = (kind, count, note) => {
      if (count > 0) parts.push({ key: `${line.id}-${kind}`, count, product: line.product_name, note });
    };
    add("open", line.outstanding, ready ? "still needed" : "to order");
    add("held", line.reserved_count, ready ? "reserved" : "already reserved");
    add("delivered", line.delivered_count, "already delivered");
  }
  return parts;
}

export function itemSummary(record) {
  return record.lines.map((line) => `${line.quantity} × ${line.product_name}`).join(", ");
}

export function orderMatchesSearch(record, query) {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return true;
  const text = [
    record.request_number,
    record.client_name,
    record.quotation_number,
    record.reference,
    record.po_number,
    record.invoice_number,
    record.supplier_name,
    ...(record.suppliers || []).map((supplier) => supplier.name),
    ...record.lines.map((line) => line.supplier_name),
    ...record.lines.map((line) => line.product_name),
    ...(record.units || []).map((unit) => unit.serial_number)
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return text.includes(wanted);
}

// Filters live in the URL so a refresh or a shared link keeps them.
export function readBoardFilters() {
  const params = new URLSearchParams(window.location.search);
  const column = params.get("col");
  return {
    client: params.get("client") || "",
    query: params.get("q") || "",
    column: [REVIEW_COLUMN, ...ORDER_COLUMNS].some((entry) => entry.key === column) ? column : ORDER_COLUMNS[0].key,
    newOrder: params.get("new") === "1"
  };
}

export function writeBoardFilters({ client, query, column, newOrder }) {
  const params = new URLSearchParams();
  if (client) params.set("client", client);
  if (query) params.set("q", query);
  if (column && column !== ORDER_COLUMNS[0].key) params.set("col", column);
  if (newOrder) params.set("new", "1");
  const search = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
}

// The units held for the request, as lines: a real serial one line each, the
// generic (no-serial) units of one product one line with a count.
export function heldUnitLines(units) {
  const lines = [];
  const generic = new Map();
  for (const unit of units || []) {
    if (!unit.serial_is_generated) {
      lines.push({ key: `unit-${unit.id}`, product: unit.product_name, serial: unit.serial_number, count: 1 });
      continue;
    }
    let line = generic.get(unit.product);
    if (!line) {
      line = { key: `generic-${unit.product}`, product: unit.product_name, serial: "", count: 0 };
      generic.set(unit.product, line);
      lines.push(line);
    }
    line.count += 1;
  }
  return lines;
}

// The serial list accounting invoices from: reference numbers only, never money.
export function accountingListText(record) {
  const header = [
    `Serial list for ${record.client_name}`,
    `Request: ${record.request_number}`,
    `Number: ${record.quotation_number || "-"}`,
    `PO number: ${record.po_number || "-"}`,
    `Received: ${record.received_date ? formatDate(record.received_date) : "-"}`
  ];
  const lines = heldUnitLines(record.units).map((line) =>
    line.serial ? `${line.product}: ${line.serial}` : `${line.product}: no serial × ${line.count}`
  );
  return [...header, "", ...lines].join("\n");
}

export function accountingSubject(record) {
  return `Serial list ${record.request_number} - ${record.client_name}`;
}

// The reservations holding the request's units, each with its unit ids: a
// delivery from a reservation must take all of them.
export function heldReservations(record) {
  const byReservation = new Map();
  for (const unit of record.units || []) {
    let entry = byReservation.get(unit.reservation);
    if (!entry) {
      entry = { id: unit.reservation, number: unit.reservation_number, units: [] };
      byReservation.set(unit.reservation, entry);
    }
    entry.units.push(unit);
  }
  return [...byReservation.values()];
}

export async function postJson(data, url, body, failureMessage) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw new Error(firstApiError(details) || failureMessage);
  }
  return response.json();
}

async function availableUnitsFor(data, productId) {
  const response = await fetch(`${data.api.productUnits}?status=available&product=${productId}`);
  if (!response.ok) throw new Error("Could not load available stock units.");
  return response.json();
}

// Reserve the oldest available units for each line (quantities: {line id: n})
// through the request's own reserve endpoint. Returns the number reserved.
export async function reserveOldestUnits(data, record, quantities) {
  const selections = [];
  for (const line of record.lines) {
    const wanted = Number(quantities[line.id]) || 0;
    if (wanted < 1) continue;
    const units = await availableUnitsFor(data, line.product);
    const picked = oldestGenericUnits(units, Math.min(wanted, line.outstanding));
    if (picked.length) selections.push({ line: line.id, unit_ids: picked.map((unit) => unit.id) });
  }
  if (!selections.length) throw new Error("Nothing is available to reserve.");
  await postJson(
    data,
    `${data.api.clientRequestDetail.replace("{id}", record.id)}reserve/`,
    { lines: selections },
    "Could not reserve the units."
  );
  return selections.reduce((total, selection) => total + selection.unit_ids.length, 0);
}
