import { supplierPoMessage } from "./shareMessages.js";

// A client request can be bought from several suppliers: each line has its own
// (line.supplier, set when the request is ordered). These plain helpers group
// the lines by supplier, build each supplier's order message and read the
// request-level summary fields (suppliers, waiting_suppliers).

export const NO_SUPPLIER_KEY = "none";
export const NO_SUPPLIER_NAME = "No supplier yet";

// The lines grouped by supplier, in the order each supplier first appears; lines
// with no supplier come last. `suppliers` are lookup rows ({ id, name, email,
// phone }) that add the contact details; `choices` ({ line id: supplier id })
// replaces each line's saved supplier, for the order panel before it is saved.
export function groupLinesBySupplier(lines, suppliers = [], choices = null) {
  const groups = new Map();
  for (const line of lines || []) {
    const raw = choices ? choices[line.id] : line.supplier;
    const id = raw ? String(raw) : "";
    const key = id || NO_SUPPLIER_KEY;
    let group = groups.get(key);
    if (!group) {
      const found = id ? suppliers.find((supplier) => String(supplier.id) === id) : null;
      group = {
        key,
        supplierId: id ? raw : null,
        name: id ? found?.name || (!choices && line.supplier_name) || "Supplier" : NO_SUPPLIER_NAME,
        email: found?.email || "",
        phone: found?.phone || "",
        lines: [],
        outstanding: 0
      };
      groups.set(key, group);
    }
    group.lines.push(line);
    group.outstanding += Math.max(Number(line.outstanding) || 0, 0);
  }
  const ordered = [...groups.values()];
  return [...ordered.filter((group) => group.supplierId), ...ordered.filter((group) => !group.supplierId)];
}

// What a supplier is asked for on a line: the quantity still outstanding (the
// full quantity once nothing is).
export function lineOrderQuantity(line) {
  return line.outstanding > 0 ? line.outstanding : line.quantity;
}

// The order message to one supplier: its lines only, the quantity still to
// order (the full quantity once nothing is outstanding), no prices.
export function supplierGroupMessage(group, record) {
  return supplierPoMessage({
    supplierName: group.supplierId ? group.name : "",
    poNumber: record.po_number,
    requestNumber: record.request_number,
    lines: group.lines.map((line) => ({
      product: line.product_name,
      quantity: lineOrderQuantity(line)
    }))
  });
}

// "Waiting: CTNet, ayoubcomputers": the suppliers that still owe lines.
export function waitingSuppliersText(record) {
  const names = record.waiting_suppliers || [];
  return names.length ? `Waiting: ${names.join(", ")}` : "";
}

// The request's supplier(s) in a few words for a card or a detail row.
export function suppliersLabel(record) {
  const suppliers = record.suppliers || [];
  if (suppliers.length > 1) return "Several suppliers";
  return suppliers[0]?.name || record.supplier_name || "";
}

// Who each line is pre-filled with in the order panel: the line's supplier, else
// the one last used for that product, else the request's supplier.
export function defaultLineSuppliers(record) {
  return Object.fromEntries(
    record.lines.map((line) => [line.id, String(line.supplier || line.suggested_supplier || record.supplier || "")])
  );
}

// The `line_suppliers` of the advance request: one entry per line, an existing
// supplier by id and one created in the picker (pending) by name.
export function lineSuppliersPayload(lines, choices, suppliers) {
  return lines.map((line) => {
    const choice = choices[line.id];
    const selected = choice ? suppliers.find((supplier) => String(supplier.id) === String(choice)) : null;
    if (!selected) throw new Error(`Choose the supplier for ${line.product_name}.`);
    return selected.__pending
      ? { line: line.id, supplier_name_input: selected.name }
      : { line: line.id, supplier: selected.id };
  });
}

// The supplier whose delivery is most likely the one that arrived: the first
// supplier (in line order) that still has lines to receive.
export function firstWaitingSupplierId(record) {
  const group = groupLinesBySupplier(record.lines).find((entry) => entry.supplierId && entry.outstanding > 0);
  return group ? String(group.supplierId) : "";
}

// The lines a delivery from this supplier can fill: outstanding ones of that supplier.
export function outstandingLinesFor(record, supplierId) {
  return record.lines.filter((line) => line.outstanding > 0 && String(line.supplier || "") === String(supplierId || ""));
}
