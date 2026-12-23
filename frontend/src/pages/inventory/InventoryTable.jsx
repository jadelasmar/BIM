import { useState } from "react";
import { ChevronDown, ChevronRight, Plus } from "../../constants/icons";
import Icon from "../../components/common/Icon";
import { workflowMeta } from "../../constants/uiRegistry";
import { TableMessage } from "../../components/common/display";
import { Avatar, STOCK_COLUMN_STATUS_FIELD, StockBar, ProductStatus } from "./productDisplay";

export function InventoryHeader({ actions, onExport }) {
  const addProduct = actions.find((action) => action.label === "Add Product");
  const groupsLink = actions.find((action) => action.label === "Product Groups");
  return (
    <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div>
        <h1 className="bim-page-title">Inventory</h1>
        <p className="bim-page-description">Manage products and stock availability.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button
          type="button"
          onClick={onExport}
          title="Download what is listed below as a CSV file (opens in Excel)"
          className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel"
        >
          <Icon name="upload" className="h-4 w-4" />
          Export
        </button>
        {groupsLink?.enabled && groupsLink.href ? (
          <a
            href={groupsLink.href}
            title="Interchangeable products counted and alerted on as one"
            className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel"
          >
            <Icon name={workflowMeta.product_groups.icon} className="h-4 w-4" />
            Groups
          </a>
        ) : null}
        {addProduct?.enabled && addProduct.href ? (
          <a className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-nexus-orange px-4 font-semibold text-black" href={addProduct.href}>
            <Plus className="h-4 w-4" />
            Add Product
          </a>
        ) : null}
      </div>
    </header>
  );
}

export function Select({ value, onChange, options, label }) {
  return (
    <select
      aria-label={label}
      className="h-10 rounded-md border border-nexus-line bg-nexus-panel2 px-3 text-sm text-zinc-300 outline-none"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{label}</option>
      {options.map(([optionValue, optionLabel]) => (
        <option key={optionValue} value={optionValue}>
          {optionLabel}
        </option>
      ))}
    </select>
  );
}

function SortableHeader({ label, sortKey, sort, onSort }) {
  const active = sort?.key === sortKey;
  return (
    <button type="button" onClick={() => onSort?.(sortKey)} className="inline-flex items-center gap-1 font-medium hover:text-white">
      {label}
      <ChevronDown
        className={`h-3.5 w-3.5 transition-transform ${active ? "text-[var(--bim-orange-text)]" : "opacity-40"} ${
          active && sort.direction === "desc" ? "rotate-180" : ""
        }`}
      />
    </button>
  );
}

// A product's group, only while that group is active (the API leaves the group
// stock out otherwise).
function groupIdOf(product) {
  return product.group_stock ? product.group : null;
}

// Inventory rows: one per ungrouped product and one per group, the group's
// members nested inside it. Built from the products the API returned, so a
// filter that hides a member just leaves it out of the expansion; the group's
// own numbers are always the merged ones for the whole group.
export function buildInventoryRows(products) {
  const rows = [];
  const groups = new Map();
  for (const product of products) {
    const groupId = groupIdOf(product);
    if (!groupId) {
      rows.push({ key: `product-${product.id}`, kind: "product", product });
      continue;
    }
    let row = groups.get(groupId);
    if (!row) {
      row = {
        key: `group-${groupId}`,
        kind: "group",
        groupId,
        name: product.group_name,
        // Same field names as a product, so StockBar and ProductStatus take it as is.
        summary: {
          ...product.group_stock,
          isactive: true,
          display_name: product.group_name,
          is_low_stock: product.is_low_stock,
          is_out_of_stock: product.is_out_of_stock
        },
        members: []
      };
      groups.set(groupId, row);
      rows.push(row);
    }
    row.members.push(product);
  }
  return rows;
}

export function inventoryRowStock(row) {
  return Number((row.kind === "group" ? row.summary : row.product).available_units) || 0;
}

export function inventoryRowName(row) {
  return String(row.kind === "group" ? row.name : row.product.display_name || "").toLowerCase();
}

// A member with nothing in stock (and nothing under the Status filter, if one
// is set). Hidden in a group's expansion until "Show empty" is pressed.
function isEmptyMember(product, statusFilter) {
  const field = STOCK_COLUMN_STATUS_FIELD[statusFilter];
  return product.total_units === 0 && (!field || (product[field] ?? 0) === 0);
}

export function InventoryTable({ rows, sort, onSort, selectedId, onSelect, loading, error, statusFilter }) {
  const [expanded, setExpanded] = useState(() => new Set());
  const [showEmpty, setShowEmpty] = useState(() => new Set());

  function toggleIn(setter, id) {
    setter((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="w-[52%] px-4 py-3 font-medium md:w-[30%]" aria-sort={sort?.key === "name" ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>
                <SortableHeader label="Product" sortKey="name" sort={sort} onSort={onSort} />
              </th>
              <th className="hidden w-[12%] px-4 py-3 font-medium md:table-cell">Category</th>
              <th className="hidden w-[16%] px-4 py-3 font-medium md:table-cell">Brand / Model</th>
              <th className="hidden w-[14%] px-4 py-3 font-medium md:table-cell">SKU</th>
              <th className="w-[24%] px-4 py-3 font-medium md:w-[16%]" aria-sort={sort?.key === "stock" ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>
                <SortableHeader label="Stock" sortKey="stock" sort={sort} onSort={onSort} />
              </th>
              <th className="w-[24%] px-4 py-3 font-medium md:w-[12%]">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading Inventory..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : rows.length ? (
              rows.map((row) =>
                row.kind === "group" ? (
                  <InventoryGroupRows
                    key={row.key}
                    row={row}
                    expanded={expanded.has(row.groupId)}
                    onToggle={() => toggleIn(setExpanded, row.groupId)}
                    showEmpty={showEmpty.has(row.groupId)}
                    onToggleEmpty={() => toggleIn(setShowEmpty, row.groupId)}
                    selectedId={selectedId}
                    onSelect={onSelect}
                    statusFilter={statusFilter}
                  />
                ) : (
                  <InventoryProductRow
                    key={row.key}
                    product={row.product}
                    selected={selectedId === row.product.id}
                    onSelect={onSelect}
                    statusFilter={statusFilter}
                  />
                )
              )
            ) : (
              <TableMessage message="No products found." />
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function InventoryProductRow({ product, selected, onSelect, statusFilter, nested = false }) {
  return (
    <tr
      className={`cursor-pointer border-t border-nexus-line hover:bg-[var(--bim-hover-surface)] ${nested ? "bg-nexus-panel2" : ""} ${
        selected ? "bg-amber-950/20 outline outline-1 outline-[rgb(var(--bim-orange-focus-rgb)/50%)]" : ""
      }`}
      onClick={() => onSelect(product.id)}
    >
      <td className={`py-4 ${nested ? "pl-9 pr-3 md:pl-12 md:pr-4" : "px-3 md:px-4"}`}>
        <div className="flex min-w-0 items-center gap-3">
          <Avatar product={product} />
          <div className="min-w-0">
            <p className="truncate font-semibold text-white">{product.display_name}</p>
            <p className="mt-1 truncate font-mono text-xs text-zinc-500">{product.sku}</p>
          </div>
        </div>
      </td>
      <td className="hidden truncate px-4 py-4 text-zinc-400 md:table-cell">{product.category_name}</td>
      <td className="hidden px-4 py-4 md:table-cell">
        <p className="truncate text-zinc-200">{product.brand_name}</p>
        <p className="mt-1 truncate font-mono text-xs text-zinc-500">{product.model_name}</p>
      </td>
      <td className="hidden truncate px-4 py-4 font-mono text-xs text-[var(--bim-orange-text)] md:table-cell">{product.sku}</td>
      <td className="px-3 py-4 md:px-4">
        <StockBar product={product} statusFilter={statusFilter} />
      </td>
      <td className="px-3 py-4 md:px-4">
        <ProductStatus product={product} />
      </td>
    </tr>
  );
}

// A group's row (merged numbers, expand arrow) and, when open, its members with
// their own numbers. Members with nothing in stock stay hidden unless "Show
// empty" is on.
function InventoryGroupRows({ row, expanded, onToggle, showEmpty, onToggleEmpty, selectedId, onSelect, statusFilter }) {
  const summary = row.summary;
  const emptyMembers = row.members.filter((member) => isEmptyMember(member, statusFilter));
  const visibleMembers = showEmpty ? row.members : row.members.filter((member) => !isEmptyMember(member, statusFilter));
  const categories = [...new Set(row.members.map((member) => member.category_name))];

  return (
    <>
      <tr className="cursor-pointer border-t border-nexus-line bg-nexus-panel2/40 hover:bg-[var(--bim-hover-surface)]" onClick={onToggle}>
        <td className="px-3 py-4 md:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={`${expanded ? "Collapse" : "Expand"} ${row.name}`}
              onClick={(event) => {
                event.stopPropagation();
                onToggle();
              }}
              className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:text-white"
            >
              <ChevronRight className={`h-4 w-4 transition-transform ${expanded ? "rotate-90" : ""}`} />
            </button>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-zinc-800 text-[var(--bim-orange-text)]">
              <Icon name={workflowMeta.product_groups.icon} className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold text-white">{row.name}</p>
              <p className="mt-1 truncate text-xs text-zinc-500">
                Group - {summary.member_count} {summary.member_count === 1 ? "product" : "products"}
              </p>
            </div>
          </div>
        </td>
        <td className="hidden truncate px-4 py-4 text-zinc-400 md:table-cell">{categories.length === 1 ? categories[0] : "Various"}</td>
        <td className="hidden px-4 py-4 text-zinc-500 md:table-cell">-</td>
        <td className="hidden px-4 py-4 text-zinc-500 md:table-cell">-</td>
        <td className="px-3 py-4 md:px-4">
          <StockBar product={summary} statusFilter={statusFilter} />
        </td>
        <td className="px-3 py-4 md:px-4">
          <ProductStatus product={summary} />
        </td>
      </tr>
      {expanded ? (
        <>
          {visibleMembers.map((member) => (
            <InventoryProductRow
              key={member.id}
              product={member}
              nested
              selected={selectedId === member.id}
              onSelect={onSelect}
              statusFilter={statusFilter}
            />
          ))}
          {emptyMembers.length || !visibleMembers.length ? (
            <tr className="border-t border-nexus-line bg-nexus-panel2">
              <td colSpan="6" className="px-4 py-2.5 pl-9 text-xs text-zinc-500 md:pl-12">
                {!visibleMembers.length ? "No member has stock. " : null}
                {emptyMembers.length ? (
                  <>
                    {showEmpty
                      ? `Showing ${emptyMembers.length} empty ${emptyMembers.length === 1 ? "member" : "members"}. `
                      : `${emptyMembers.length} empty ${emptyMembers.length === 1 ? "member" : "members"} hidden. `}
                    <button
                      type="button"
                      onClick={onToggleEmpty}
                      className="font-semibold text-[var(--bim-orange-text)] hover:text-white"
                    >
                      {showEmpty ? "Hide empty" : "Show empty"}
                    </button>
                  </>
                ) : null}
              </td>
            </tr>
          ) : null}
        </>
      ) : null}
    </>
  );
}
