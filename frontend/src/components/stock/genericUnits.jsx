import Icon from "../common/Icon";
import { useToast } from "../ui";
import { formatCount } from "../../utils/formatters";
import { copyText } from "../../utils/clipboard";
import { ClientMarkers } from "../common/ClientMarkers";

// Generic (no-serial) units. A unit received without a typed serial carries an
// auto-made one and `serial_is_generated: true`. The unit pickers offer such
// units per product as one quantity row instead of one row per unit, and record
// pages show them as one line with a count. Real serials stay one row each.
// Submitted payloads are unchanged: a quantity is resolved to unit ids here.
const SERIAL_TYPE_LABELS = { generated: "Generated", real: "Real" };

export function serialTypeLabel(unit) {
  return unit?.serial_is_generated ? SERIAL_TYPE_LABELS.generated : SERIAL_TYPE_LABELS.real;
}

// Generic units merge per product + status (+ client, for Client Return).
export function genericGroupKey(unit) {
  return `${unit.product}:${unit.status || ""}:${unit.status_label || ""}:${unit.client?.id ?? ""}`;
}

// Oldest first: receiving/entry date (undated last), then id. A unit carrying a
// `rank` (Client Return: oldest delivery first, decided by the server) uses that.
export function oldestGenericUnits(units, count) {
  return [...units]
    .sort((left, right) => {
      if (left.rank != null && right.rank != null) return left.rank - right.rank;
      const a = left.purchase_date || "9999-12-31";
      const b = right.purchase_date || "9999-12-31";
      return a < b ? -1 : a > b ? 1 : left.id - right.id;
    })
    .slice(0, Math.max(0, count));
}

// Selected units for display: real units one entry each, generic units of one
// product merged into one entry.
export function groupSelectedUnits(units) {
  const entries = [];
  const byKey = new Map();
  for (const unit of units) {
    if (!unit.serial_is_generated) {
      entries.push({ key: `unit-${unit.id}`, units: [unit], generic: false });
      continue;
    }
    const key = `generic-${genericGroupKey(unit)}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = { key, units: [], generic: true };
      byKey.set(key, entry);
      entries.push(entry);
    }
    entry.units.push(unit);
  }
  return entries;
}

// Record-page item lines: generic items of one product that look identical
// (same status, active flag, notes, price/cost, delivery) merge into one line
// with a count; real serials stay one line each.
export function groupGenericItems(items) {
  const entries = [];
  const byKey = new Map();
  for (const item of items) {
    if (!item.serial_is_generated) {
      entries.push({ key: `item-${item.id}`, item, items: [item], count: 1, generic: false });
      continue;
    }
    const key = JSON.stringify([
      item.product,
      item.product_unit_status ?? "",
      item.isactive,
      item.notes ?? "",
      item.resolution_notes ?? "",
      item.sale_price ?? "",
      item.cost ?? "",
      item.delivery ?? ""
    ]);
    let entry = byKey.get(key);
    if (!entry) {
      entry = { key: `generic-${key}`, item, items: [], count: 0, generic: true };
      byKey.set(key, entry);
      entries.push(entry);
    }
    entry.items.push(item);
    entry.count += 1;
  }
  return entries;
}

// Serial cell for a record-page line: the serial, or "No serial" and the count
// for a merged generic line.
export function ItemSerialText({ entry, fallback = "-" }) {
  if (entry.generic) {
    return (
      <>
        <span className="text-zinc-300">No serial</span>
        <span className="ml-2 text-zinc-500">{formatCount(entry.count)} {entry.count === 1 ? "unit" : "units"}</span>
      </>
    );
  }
  const serial = entry.item.serial_number || entry.item.product_unit_serial_number;
  if (!serial) return <>{fallback}</>;
  return entry.item.product ? (
    <a href={unitProductHref({ product: entry.item.product, serial_number: serial })} className="text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
      {serial}
    </a>
  ) : (
    <>{serial}</>
  );
}

// The unit's product page, opened on its Stock Units tab filtered to it.
export function unitProductHref(unit) {
  return `/inventory/products/${unit.product}/?${new URLSearchParams({ unit: unit.serial_number }).toString()}`;
}

// Where a unit is now, linking to the record that holds it when there is one.
export function UnitWhere({ location }) {
  if (!location) return <span>-</span>;
  const text = location.href ? (
    <a href={location.href} className="min-w-0 hover:text-[var(--bim-orange-text)]">
      {location.text}
    </a>
  ) : (
    <span className="min-w-0">{location.text}</span>
  );
  if (!location.client_id) return text;
  return (
    <>
      {text} <ClientMarkers id={location.client_id} />
    </>
  );
}

// One serial in a unit list: the serial with a copy button, or "No serial" for a
// generic unit, whose made-up serial is not worth showing or copying.
export function UnitSerial({ unit, href }) {
  const { showSuccess, showError } = useToast();
  const generic = Boolean(unit.serial_is_generated);
  const text = generic ? "No serial" : unit.serial_number;
  const title = generic ? "No serial was entered for this unit" : undefined;

  async function copy() {
    try {
      await copyText(unit.serial_number);
      showSuccess("Serial copied");
    } catch {
      showError("Could not copy the serial.");
    }
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      {href ? (
        <a href={href} title={title} className="min-w-0 break-all hover:text-[var(--bim-orange-hover)]">
          {text}
        </a>
      ) : (
        <span title={title} className="min-w-0 break-all">{text}</span>
      )}
      {generic ? null : (
        <button
          type="button"
          onClick={copy}
          aria-label={`Copy serial ${unit.serial_number}`}
          title="Copy serial"
          className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:bg-nexus-panel2 hover:text-[var(--bim-orange-text)]"
        >
          <Icon name="copy" className="h-3.5 w-3.5" />
        </button>
      )}
    </span>
  );
}
