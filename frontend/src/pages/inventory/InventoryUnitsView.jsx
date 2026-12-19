import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronRight, Edit3, X } from "../../constants/icons";
import Icon from "../../components/common/Icon";
import { SearchBar } from "../../components/ui";
import { workflowMeta } from "../../constants/uiRegistry";
import { formatCount, formatDate } from "../../utils/formatters";
import { Status } from "../../components/common/display";
import { productHref, EntityLink, ClickableRow } from "../../components/common/links";
import { serialTypeLabel, unitProductHref, UnitWhere, UnitSerial } from "../../components/stock/genericUnits";
import { EditUnitModal } from "./EditUnitModal";
import { buildInventoryRows } from "./InventoryTable";
import {
  INVENTORY_UNIT_ROW_LIMIT,
  STOCK_UNIT_CHIPS,
  filterStockUnits,
  StockStatusChips,
  NoUnitsUnderFilter
} from "./stockUnitFilters";

// The Stock Units filter held in the URL: ?status=<chip or status>, plus an
// optional ?product=<id> or ?group=<id>. Anything unknown falls back to the default.
function readStockUnitParams() {
  const params = new URLSearchParams(window.location.search);
  const status = params.get("status");
  const known = STOCK_UNIT_CHIPS.map((chip) => chip.key);
  const id = (key) => (/^\d+$/.test(params.get(key) || "") ? params.get(key) : "");
  return {
    filter: known.includes(status) ? status : "available",
    product: id("product"),
    group: id("product") ? "" : id("group")
  };
}

function writeStockUnitParams({ filter, product, group }) {
  const url = new URL(window.location.href);
  url.searchParams.set("view", "units");
  url.searchParams.set("status", filter);
  for (const [key, value] of [["product", product], ["group", group]]) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(null, "", url);
}

// Inventory > Stock Units: every serial across all products (or of the one
// product / group in the URL), with where it is now (computed by the server:
// ?with_location=1), searchable and scannable, each editable with the same form
// as the product page. The status chips filter the loaded units, so their counts
// follow the search. Units of grouped products sit under their group's row
// (merged numbers, expand arrow); a search or a non-default filter opens them so
// a scanned serial is never hidden.
export function InventoryUnitsView({ data, onRowsChange }) {
  const [query, setQuery] = useState("");
  const [params, setParams] = useState(readStockUnitParams);
  const [units, setUnits] = useState([]);
  const [products, setProducts] = useState([]);
  const [groups, setGroups] = useState({});
  const [expanded, setExpanded] = useState(() => new Set());
  const [showEmpty, setShowEmpty] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editingUnit, setEditingUnit] = useState(null);
  const canEdit = Boolean(data.permissions?.canEditStockUnit);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const search = new URLSearchParams({ with_location: "1" });
      if (query.trim()) search.set("q", query.trim());
      if (params.product) search.set("product", params.product);
      if (params.group) search.set("group", params.group);
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`${data.api.productUnits}?${search.toString()}`, { signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          throw new Error("Stock-unit details require stock-unit access.");
        }
        if (!response.ok) throw new Error("Could not load stock units.");
        setUnits(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setUnits([]);
          setError(loadError.message);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [data.api.productUnits, query, params.product, params.group]);

  // Merged numbers and the member breakdown of every group, from the product list.
  useEffect(() => {
    const controller = new AbortController();
    fetch(data.api.products, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : []))
      .then((productList) => {
        const next = {};
        for (const row of buildInventoryRows(productList)) {
          if (row.kind === "group") next[row.groupId] = row;
        }
        setProducts(productList);
        setGroups(next);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [data.api.products]);

  const listedUnits = useMemo(() => filterStockUnits(units, params.filter), [units, params.filter]);

  useEffect(() => {
    onRowsChange?.(listedUnits);
  }, [listedUnits, onRowsChange]);

  function changeParams(changes) {
    const next = { ...params, ...changes };
    setParams(next);
    writeStockUnitParams(next);
  }

  // The product or group the list is limited to, named for the removable label.
  const scopeName = params.product
    ? products.find((product) => String(product.id) === params.product)?.display_name || `Product #${params.product}`
    : params.group
      ? groups[params.group]?.name || `Group #${params.group}`
      : "";

  const visibleUnits = useMemo(() => listedUnits.slice(0, INVENTORY_UNIT_ROW_LIMIT), [listedUnits]);

  // Ungrouped units stay one row each; a group's units gather under one row,
  // placed where its first unit would have been.
  const entries = useMemo(() => {
    const list = [];
    const byGroup = new Map();
    for (const unit of visibleUnits) {
      if (!unit.group) {
        list.push({ key: `unit-${unit.id}`, unit });
        continue;
      }
      let entry = byGroup.get(unit.group);
      if (!entry) {
        entry = { key: `group-${unit.group}`, groupId: unit.group, name: unit.group_name, units: [] };
        byGroup.set(unit.group, entry);
        list.push(entry);
      }
      entry.units.push(unit);
    }
    return list;
  }, [visibleUnits]);

  const filtering = Boolean(query.trim() || scopeName || !["available", "all"].includes(params.filter));
  const isOpen = (groupId) => filtering || expanded.has(groupId);

  function toggleIn(setter, id) {
    setter((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const groupSummaryText = (entry) => {
    const summary = groups[entry.groupId]?.summary;
    if (!summary) return `${entry.units.length} ${entry.units.length === 1 ? "unit" : "units"}`;
    return `${summary.total_units} in stock - ${summary.available_units} available - ${summary.reserved_units} reserved - ${summary.issued_units} issued - ${summary.repair_units} in repair`;
  };

  // Each member's own numbers; members with nothing in stock stay hidden until
  // "Show empty" is on.
  const renderGroupMembers = (entry) => {
    const members = groups[entry.groupId]?.members || [];
    const empty = members.filter((member) => member.total_units === 0);
    const shown = showEmpty.has(entry.groupId) ? members : members.filter((member) => member.total_units > 0);
    if (!members.length) return null;
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
        {shown.map((member) => (
          <span key={member.id}>
            <span className="font-semibold text-zinc-200">{member.display_name}</span>: {member.available_units} available / {member.total_units} in stock
          </span>
        ))}
        {empty.length ? (
          <button
            type="button"
            onClick={() => toggleIn(setShowEmpty, entry.groupId)}
            className="font-semibold text-[var(--bim-orange-text)] hover:text-white"
          >
            {showEmpty.has(entry.groupId) ? "Hide empty" : `Show empty (${empty.length})`}
          </button>
        ) : null}
      </div>
    );
  };

  const renderGroupToggle = (entry) => (
    <button
      type="button"
      aria-expanded={isOpen(entry.groupId)}
      aria-label={`${isOpen(entry.groupId) ? "Collapse" : "Expand"} ${entry.name}`}
      onClick={(event) => {
        event.stopPropagation();
        toggleIn(setExpanded, entry.groupId);
      }}
      className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:text-white"
    >
      <ChevronRight className={`h-4 w-4 transition-transform ${isOpen(entry.groupId) ? "rotate-90" : ""}`} />
    </button>
  );

  const renderMobileUnit = (unit, nested = false) => (
    <ClickableRow as="li" key={unit.id} href={unitProductHref(unit)} className={`py-3 ${nested ? "bg-nexus-panel2 pl-8 pr-4" : "px-4"}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 font-mono text-sm font-semibold text-[var(--bim-orange-text)]">
          <UnitSerial unit={unit} href={unitProductHref(unit)} />
        </span>
        <Status status={unit.status_label || unit.status} statusClass={unit.status} />
      </div>
      <p className="mt-1 text-sm font-semibold text-white">
        <EntityLink href={productHref(unit.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{unit.product_name}</EntityLink>
      </p>
      <p className="mt-0.5 text-xs text-zinc-500">{serialTypeLabel(unit)} serial</p>
      <div className="mt-1 flex items-center justify-between gap-3 text-sm text-zinc-400">
        <UnitWhere location={unit.location} />
        {canEdit ? (
          <button
            type="button"
            onClick={() => setEditingUnit(unit)}
            className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--bim-orange-text)]"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit
          </button>
        ) : null}
      </div>
    </ClickableRow>
  );

  const renderDesktopUnit = (unit, nested = false) => (
    <ClickableRow key={unit.id} href={unitProductHref(unit)} className={`border-t border-nexus-line hover:bg-nexus-panel2/60 ${nested ? "bg-nexus-panel2" : ""}`}>
      <td className={`py-3 font-mono text-xs font-semibold text-[var(--bim-orange-text)] ${nested ? "pl-12 pr-4" : "px-4"}`}>
        <UnitSerial unit={unit} href={unitProductHref(unit)} />
      </td>
      <td className="px-4 py-3 text-zinc-400">{serialTypeLabel(unit)}</td>
      <td className="px-4 py-3">
        <p className="font-semibold text-white">
          <EntityLink href={productHref(unit.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{unit.product_name}</EntityLink>
        </p>
        <p className="mt-0.5 font-mono text-xs text-zinc-500">{unit.product_sku}</p>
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
      <td className="px-4 py-3 text-zinc-400">{formatDate(unit.purchase_date)}</td>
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
    </ClickableRow>
  );

  const columnCount = canEdit ? 8 : 7;

  return (
    <>
      <section className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search serial, product, client, employee, supplier, group, SKU, or barcode..."
          />
          <span className="text-right text-xs text-zinc-500 md:ml-auto">
            {loading ? "Loading..." : `${formatCount(listedUnits.length)} units`}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StockStatusChips
            units={units}
            value={params.filter}
            onChange={(filter) => changeParams({ filter })}
            pending={loading && !units.length}
          />
          {scopeName ? (
            <span className="inline-flex h-9 max-w-full items-center gap-2 rounded-control border border-[var(--bim-orange-focus)] pl-3 pr-1 text-sm text-zinc-200">
              <span className="truncate">
                {params.product ? "Product" : "Group"}: <span className="font-semibold">{scopeName}</span>
              </span>
              <button
                type="button"
                onClick={() => changeParams({ product: "", group: "" })}
                aria-label="Show all products"
                title="Show all products"
                className="grid h-7 w-7 shrink-0 place-items-center rounded text-zinc-400 hover:bg-nexus-panel2 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </span>
          ) : null}
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
        {error ? (
          <p className="px-4 py-5 text-sm text-[var(--tone-red-text)]">{error}</p>
        ) : !loading && !listedUnits.length ? (
          <p className="px-4 py-5 text-sm text-zinc-400">
            {units.length ? (
              <NoUnitsUnderFilter filter={params.filter} total={units.length} onShowAll={() => changeParams({ filter: "all" })} />
            ) : (
              "No stock unit matches this search."
            )}
          </p>
        ) : (
          <>
          <ul className="divide-y divide-nexus-line md:hidden">
            {entries.map((entry) =>
              entry.unit ? (
                renderMobileUnit(entry.unit)
              ) : (
                <Fragment key={entry.key}>
                  <li className="bg-nexus-panel2/40 px-4 py-3" onClick={() => toggleIn(setExpanded, entry.groupId)}>
                    <div className="flex items-center gap-2">
                      {renderGroupToggle(entry)}
                      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{entry.name}</p>
                      <span className="text-xs text-zinc-500">Group</span>
                    </div>
                    <p className="mt-1 pl-8 text-xs text-zinc-400">{groupSummaryText(entry)}</p>
                    {isOpen(entry.groupId) ? <div className="mt-2 pl-8">{renderGroupMembers(entry)}</div> : null}
                  </li>
                  {isOpen(entry.groupId) ? entry.units.map((unit) => renderMobileUnit(unit, true)) : null}
                </Fragment>
              )
            )}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-zinc-800/80 text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Serial Number</th>
                  <th className="px-4 py-3 font-medium">Serial Type</th>
                  <th className="px-4 py-3 font-medium">Product</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Where</th>
                  <th className="px-4 py-3 font-medium">Supplier</th>
                  <th className="px-4 py-3 font-medium">Purchased</th>
                  {canEdit ? <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th> : null}
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) =>
                  entry.unit ? (
                    renderDesktopUnit(entry.unit)
                  ) : (
                    <Fragment key={entry.key}>
                      <tr
                        className="cursor-pointer border-t border-nexus-line bg-nexus-panel2/40 hover:bg-[var(--bim-hover-surface)]"
                        onClick={() => toggleIn(setExpanded, entry.groupId)}
                      >
                        <td className="px-4 py-3" colSpan={columnCount}>
                          <div className="flex items-center gap-3">
                            {renderGroupToggle(entry)}
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-zinc-800 text-[var(--bim-orange-text)]">
                              <Icon name={workflowMeta.product_groups.icon} className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-white">
                                {entry.name} <span className="ml-1 text-xs font-normal text-zinc-500">Group</span>
                              </p>
                              <p className="mt-0.5 text-xs text-zinc-400">{groupSummaryText(entry)}</p>
                            </div>
                          </div>
                          {isOpen(entry.groupId) ? (
                            <div className="mt-2 pl-[3.75rem]" onClick={(event) => event.stopPropagation()}>
                              {renderGroupMembers(entry)}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                      {isOpen(entry.groupId) ? entry.units.map((unit) => renderDesktopUnit(unit, true)) : null}
                    </Fragment>
                  )
                )}
              </tbody>
            </table>
          </div>
          </>
        )}
        {listedUnits.length > visibleUnits.length ? (
          <p className="border-t border-nexus-line px-4 py-3 text-xs text-zinc-500">
            Showing {visibleUnits.length} of {formatCount(listedUnits.length)} units. Search or filter by status to find others; Export includes all of them.
          </p>
        ) : null}
      </section>

      {editingUnit ? (
        <EditUnitModal
          data={data}
          unit={editingUnit}
          onClose={() => setEditingUnit(null)}
          onSaved={(updated) => {
            // The edit response has no "where"; the unit has not moved, so keep it.
            setUnits((current) =>
              current.map((unit) => (unit.id === updated.id ? { ...updated, location: unit.location } : unit))
            );
            setEditingUnit(null);
          }}
        />
      ) : null}
    </>
  );
}
