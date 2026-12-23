import { useState } from "react";
import { Plus, X } from "../../constants/icons";
import { formatCount } from "../../utils/formatters";
import { Status } from "../common/display";
import { genericGroupKey, oldestGenericUnits, groupSelectedUnits } from "./genericUnits";
import { ClientMarkers } from "../common/ClientMarkers";

// Scanning a label in a unit picker: a code that is exactly one offered unit's
// serial number adds that unit straight away; anything else (a product barcode, a
// partial serial) just fills the search so the matching units are listed.
export function findUnitBySerial(units, code) {
  const wanted = code.trim().toLowerCase();
  const matches = units.filter(
    (unit) => !unit.blocked_reason && String(unit.serial_number || "").trim().toLowerCase() === wanted
  );
  return matches.length === 1 ? matches[0] : null;
}

// Rows for a picker's search results: real units one row each (as before),
// generic units of one product merged into one row. The row cap applies after
// merging. A generic unit is found by product fields, never by its made-up serial.
export function buildUnitPickerRows(units, selectedIds, query, { limit = 8, requireQuery = true, groupGeneric = true } = {}) {
  const needle = query.trim().toLowerCase();
  const rows = [];
  const generic = new Map();
  // Each product's available count, shown beside its name on a real-serial row
  // (a generic row already shows its own count).
  const availableByProduct = new Map();
  for (const unit of units) {
    if (unit.status !== "available") continue;
    availableByProduct.set(unit.product, (availableByProduct.get(unit.product) || 0) + 1);
  }
  for (const unit of units) {
    if (selectedIds.has(unit.id)) continue;
    const isGeneric = groupGeneric && Boolean(unit.serial_is_generated);
    if (requireQuery) {
      if (!needle) continue;
      const fields = `${unit.product_name} ${unit.product_sku} ${unit.product_barcode || ""} ${unit.group_name || ""}`;
      const text = isGeneric ? fields : `${fields} ${unit.serial_number}`;
      if (!text.toLowerCase().includes(needle)) continue;
    }
    if (!isGeneric) {
      rows.push({ kind: "unit", key: `unit-${unit.id}`, unit, available: availableByProduct.get(unit.product) || 0 });
      continue;
    }
    const key = genericGroupKey(unit);
    let row = generic.get(key);
    if (!row) {
      row = {
        kind: "generic",
        key,
        product_name: unit.product_name,
        product_sku: unit.product_sku,
        status: unit.status,
        status_label: unit.status_label,
        client: unit.client || null,
        countLabel: unit.countLabel,
        units: []
      };
      generic.set(key, row);
      rows.push(row);
    }
    row.units.push(unit);
  }
  return rows.slice(0, limit);
}

function genericCountLabel(row) {
  if (row.countLabel) return row.countLabel;
  if (row.status === "available" || !row.status) return "available";
  if (row.status === "repair") return "in repair";
  return String(row.status_label || row.status).toLowerCase();
}

// One search-result row for a product's generic units: "N available" and a
// quantity to add. Adds the oldest units first.
function GenericUnitRow({ row, onAdd }) {
  const [quantity, setQuantity] = useState("1");
  const available = row.units.length;
  const wanted = Math.min(Math.max(parseInt(quantity, 10) || 1, 1), available);

  function add() {
    onAdd(oldestGenericUnits(row.units, wanted));
    setQuantity("1");
  }

  return (
    <div className="flex items-center justify-between gap-3 border-b border-nexus-line px-4 py-3 last:border-b-0">
      <span className="min-w-0">
        <span className="block text-sm font-bold text-white">{row.product_name}</span>
        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{row.product_sku}</span>
        <span className="mt-1 block text-xs text-zinc-500">
          No serial &middot; {formatCount(available)} {genericCountLabel(row)}
          {row.client ? <> &middot; {row.client.name} <ClientMarkers id={row.client.id} /></> : ""}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <input
          type="number"
          min="1"
          max={available}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
          aria-label={`Quantity of ${row.product_name}`}
          className="h-9 w-20 rounded-md border border-nexus-line bg-nexus-page px-2 text-sm text-zinc-200 outline-none"
        />
        <button
          type="button"
          onClick={add}
          className="inline-flex h-9 items-center gap-1 rounded-md bg-nexus-orange px-3 text-sm font-semibold text-black"
        >
          <Plus className="h-4 w-4" />
          Add
        </button>
      </span>
    </div>
  );
}

// The picker's result list. `renderUnit(unit, available)` draws a real-serial
// unit, with its product's available count; generic rows are drawn here.
export function UnitPickerResults({ rows, renderUnit, onAddGeneric, className }) {
  if (!rows.length) return null;
  return (
    <div className={className}>
      {rows.map((row) =>
        row.kind === "generic" ? (
          <GenericUnitRow key={row.key} row={row} onAdd={onAddGeneric} />
        ) : (
          renderUnit(row.unit, row.available)
        )
      )}
    </div>
  );
}

export function SelectedUnitsTable({ units, onRemove, emptyText }) {
  const entries = groupSelectedUnits(units);
  return (
    <div className="mt-4 overflow-x-auto rounded-lg border border-dashed border-nexus-line bg-nexus-panel2">
      {entries.length ? (
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">SKU</th>
              <th className="px-4 py-3 font-medium">Serial</th>
              <th className="px-4 py-3 font-medium">Status</th>
              {onRemove ? <th className="px-4 py-3 font-medium">Remove</th> : null}
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const unit = entry.units[0];
              return (
                <tr key={entry.key} className="border-t border-nexus-line">
                  <td className="px-4 py-3 font-semibold text-white">{unit.product_name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{unit.product_sku || "-"}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300">
                    {entry.generic ? (
                      <>
                        No serial
                        <span className="ml-2 font-sans text-zinc-500">
                          {formatCount(entry.units.length)} {entry.units.length === 1 ? "unit" : "units"}
                        </span>
                      </>
                    ) : (
                      unit.serial_number
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Status status={unit.status_label || unit.status} statusClass={unit.status} />
                  </td>
                  {onRemove ? (
                    <td className="px-4 py-3">
                      <button
                        onClick={() => entry.units.forEach((member) => onRemove(member.id))}
                        type="button"
                        className="text-zinc-500 hover:text-nexus-red"
                        aria-label={entry.generic ? `Remove ${unit.product_name} (no serial)` : `Remove ${unit.serial_number}`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className="grid min-h-32 place-items-center text-center text-sm text-zinc-600">
          {emptyText}
        </div>
      )}
    </div>
  );
}
