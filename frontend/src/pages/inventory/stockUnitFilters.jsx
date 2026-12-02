import { formatCount } from "../../utils/formatters";

export const INVENTORY_UNIT_ROW_LIMIT = 100;

// Status filter chips shared by Inventory > Stock Units and the product page's
// unit register; `statuses: null` lists everything.
export const STOCK_UNIT_CHIPS = [
  { key: "available", label: "Available", statuses: ["available"] },
  { key: "in_stock", label: "In stock", statuses: ["available", "reserved", "issued", "repair"] },
  { key: "reserved", label: "Reserved", statuses: ["reserved"] },
  { key: "issued", label: "Assigned", statuses: ["issued"] },
  { key: "repair", label: "Repair", statuses: ["repair"] },
  { key: "sold", label: "Sold", statuses: ["sold"] },
  { key: "removed", label: "Removed", statuses: ["removed"] },
  // Deactivated units are rarely listed, so the chip shows only when there are some.
  { key: "inactive", label: "Inactive", statuses: ["inactive"], onlyWhenPresent: true },
  { key: "all", label: "All", statuses: null }
];

export function filterStockUnits(units, filter) {
  const statuses = STOCK_UNIT_CHIPS.find((chip) => chip.key === filter)?.statuses;
  return statuses ? units.filter((unit) => statuses.includes(unit.status)) : units;
}

function stockFilterLabel(filter) {
  return STOCK_UNIT_CHIPS.find((chip) => chip.key === filter)?.label.toLowerCase() || "";
}

// `units` are the ones the counts are taken from (after any search).
export function StockStatusChips({ units, value, onChange, pending = false }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
      {STOCK_UNIT_CHIPS.map((chip) => {
        const count = filterStockUnits(units, chip.key).length;
        if (chip.onlyWhenPresent && !count && value !== chip.key) return null;
        return (
          <button
            key={chip.key}
            type="button"
            aria-pressed={value === chip.key}
            onClick={() => onChange(chip.key)}
            className={`inline-flex h-9 items-center gap-2 rounded-control border px-3 text-sm font-semibold ${
              value === chip.key
                ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]"
                : "border-nexus-line text-zinc-400 hover:bg-nexus-panel2 hover:text-zinc-200"
            }`}
          >
            {chip.label}
            <span className="rounded bg-nexus-panel2 px-1.5 py-0.5 text-xs text-zinc-300">
              {pending ? "-" : formatCount(count)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// Shown when the chosen status has nothing but other statuses do.
export function NoUnitsUnderFilter({ filter, total, onShowAll }) {
  return (
    <>
      No {stockFilterLabel(filter)} unit matches. {formatCount(total)} {total === 1 ? "unit is" : "units are"} listed under All.{" "}
      <button
        type="button"
        onClick={onShowAll}
        className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
      >
        Show all
      </button>
    </>
  );
}
