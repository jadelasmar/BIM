import { useState } from "react";
import { Edit3 } from "../../constants/icons";
import { SearchBar } from "../../components/ui";
import { formatCount, formatCurrency, formatDate } from "../../utils/formatters";
import { Status, PanelHeader } from "../../components/common/display";
import { EntityLink } from "../../components/common/links";
import { UnitWhere, UnitSerial } from "../../components/stock/genericUnits";
import { EditUnitModal } from "./EditUnitModal";
import {
  INVENTORY_UNIT_ROW_LIMIT,
  filterStockUnits,
  StockStatusChips,
  NoUnitsUnderFilter
} from "./stockUnitFilters";
import { ClientMarkers } from "../../components/common/ClientMarkers";

export function ProductUnitRegister({ data, units, accessDenied, initialQuery = "", onUnitSaved }) {
  // A link to a generic unit shows just that unit, without putting its made-up
  // serial in the search box.
  const [pinnedId, setPinnedId] = useState(
    () => units.find((unit) => unit.serial_is_generated && unit.serial_number === initialQuery)?.id ?? null
  );
  const [query, setQuery] = useState(() => (pinnedId === null ? initialQuery : ""));
  const [filter, setFilter] = useState("all");
  const [editingUnit, setEditingUnit] = useState(null);
  const canEdit = Boolean(data.permissions?.canEditStockUnit);
  const search = query.trim().toLowerCase();
  const matchingUnits = pinnedId !== null
    ? units.filter((unit) => unit.id === pinnedId)
    : search
    ? units.filter((unit) =>
        [
          unit.serial_number,
          unit.supplier_name,
          unit.status_label || unit.status,
          unit.location?.holder,
          unit.location?.for,
          unit.notes
        ]
          .join(" ")
          .toLowerCase()
          .includes(search)
      )
    : units;
  const listedUnits = filterStockUnits(matchingUnits, filter);
  const visibleUnits = listedUnits.slice(0, INVENTORY_UNIT_ROW_LIMIT);
  const unitLabel = units.length === 1 ? "unit" : "units";

  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel" aria-label="Stock unit register">
      <PanelHeader title="Stock Unit Register" badge={`${formatCount(units.length)} ${unitLabel}`} />
      {!accessDenied && units.length ? (
        <div className="space-y-3 border-t border-nexus-line p-4">
          <SearchBar
            value={query}
            onChange={(event) => {
              setPinnedId(null);
              setQuery(event.target.value);
            }}
            onScan={(code) => {
              setPinnedId(null);
              setQuery(code);
            }}
            placeholder="Search serial number, client, employee, supplier, status, or notes..."
          />
          {pinnedId !== null ? (
            <p className="flex flex-wrap items-center gap-2 text-sm text-zinc-400">
              Showing one unit with no serial.
              <button type="button" onClick={() => setPinnedId(null)} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                Show all units
              </button>
            </p>
          ) : null}
          <StockStatusChips units={matchingUnits} value={filter} onChange={setFilter} />
        </div>
      ) : null}
      {accessDenied ? (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          Stock-unit details require stock-unit access.
        </p>
      ) : search && !matchingUnits.length ? (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No stock unit of this product matches "{query.trim()}".
        </p>
      ) : units.length && !listedUnits.length ? (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-400">
          <NoUnitsUnderFilter filter={filter} total={matchingUnits.length} onShowAll={() => setFilter("all")} />
        </p>
      ) : visibleUnits.length ? (
        <>
          <div className="overflow-x-auto border-t border-nexus-line">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-zinc-800/80 text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Serial Number</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Where</th>
                  <th className="px-4 py-3 font-medium">Supplier</th>
                  <th className="px-4 py-3 font-medium">Cost</th>
                  <th className="px-4 py-3 font-medium">Purchased</th>
                  <th className="px-4 py-3 font-medium">Sold</th>
                  {canEdit ? <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th> : null}
                </tr>
              </thead>
              <tbody>
                {visibleUnits.map((unit) => (
                  <tr key={unit.id} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                    <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">
                      <UnitSerial unit={unit} />
                      {unit.owner_client_name ? (
                        <span className="ml-2 rounded border border-nexus-line px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wide text-zinc-400" title={`Belongs to ${unit.owner_client_name}`}>
                          Client item
                        </span>
                      ) : null}
                      <ClientMarkers id={unit.owner_client} className="ml-2" />
                    </td>
                    <td className="px-4 py-3">
                      <Status status={unit.status_label || unit.status} statusClass={unit.status} />
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      <UnitWhere location={unit.location} />
                    </td>
                    <td className="px-4 py-3 text-zinc-400">
                      {unit.supplier_name ? <EntityLink href={unit.supplier ? `/suppliers/${unit.supplier}/` : null} className="font-normal">{unit.supplier_name}</EntityLink> : "-"}
                    </td>
                    <td className="px-4 py-3 text-zinc-400">{formatCurrency(unit.cost)}</td>
                    <td className="px-4 py-3 text-zinc-400">{formatDate(unit.purchase_date)}</td>
                    <td className="px-4 py-3 text-zinc-400">{formatDate(unit.sold_date)}</td>
                    {canEdit ? (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setEditingUnit(unit)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--bim-orange-text)] hover:text-white"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {listedUnits.length > visibleUnits.length ? (
            <p className="border-t border-nexus-line px-4 py-3 text-xs text-zinc-500">
              Showing {visibleUnits.length} of {formatCount(listedUnits.length)} units. Search or filter by status to find others.
            </p>
          ) : null}
        </>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No stock units are registered for this product yet.
        </p>
      )}
      {editingUnit ? (
        <EditUnitModal
          data={data}
          unit={editingUnit}
          onClose={() => setEditingUnit(null)}
          onSaved={(updated) => {
            onUnitSaved?.(updated);
            setEditingUnit(null);
          }}
        />
      ) : null}
    </section>
  );
}
