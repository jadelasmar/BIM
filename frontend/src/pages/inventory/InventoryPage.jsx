import { useEffect, useMemo, useState } from "react";
import { Filter } from "../../constants/icons";
import { SearchBar, useToast } from "../../components/ui";
import { formatCount, todayLocal } from "../../utils/formatters";
import { KpiGrid } from "../../components/dashboard/KpiGrid";
import { Shell } from "../../components/layout/Shell";
import { serialTypeLabel } from "../../components/stock/genericUnits";
import {
  InventoryHeader,
  Select,
  buildInventoryRows,
  inventoryRowStock,
  inventoryRowName,
  InventoryTable
} from "./InventoryTable";
import { InventoryUnitsView } from "./InventoryUnitsView";
import { ProductDetail } from "./ProductDetail";
import { productStatusInfo } from "./productDisplay";

// Whether an Inventory URL opens the Stock Units view: ?view=units, or a
// product / group filter, which only that view has.
function isStockUnitsUrl(params) {
  return params.get("view") === "units" || params.has("product") || params.has("group");
}

export function InventoryPage({ data }) {
  const { showError } = useToast();
  const initialInventoryParams = new URLSearchParams(window.location.search);
  const openedOnUnits = isStockUnitsUrl(initialInventoryParams);
  const [products, setProducts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [refs, setRefs] = useState({ categories: [], brands: [] });
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  // In a Stock Units URL, ?status= is that view's chip, not the product filter.
  const [status, setStatus] = useState(() => (openedOnUnits ? "" : initialInventoryParams.get("status") || ""));
  const [stockFilter, setStockFilter] = useState(() => initialInventoryParams.get("stock") || "");
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Products (one row per catalogue item) or Stock Units (one row per serial,
  // with where it is now). Kept in the URL so refresh and links keep it.
  const [view, setView] = useState(() => (openedOnUnits ? "units" : "products"));
  const [sort, setSort] = useState({ key: "", direction: "asc" });
  const [unitRows, setUnitRows] = useState([]);

  // Each view owns the URL parameters while it is open, so one view's ?status=
  // is never read by the other.
  function changeView(nextView) {
    if (nextView === view) return;
    setView(nextView);
    const url = new URL(window.location.href);
    for (const key of ["view", "status", "stock", "product", "group"]) url.searchParams.delete(key);
    if (nextView === "units") {
      url.searchParams.set("view", "units");
    } else {
      if (status) url.searchParams.set("status", status);
      if (stockFilter) url.searchParams.set("stock", stockFilter);
    }
    window.history.replaceState(null, "", url);
  }

  function toggleSort(key) {
    setSort((current) =>
      current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" }
    );
  }

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (category) params.set("category", category);
    if (brand) params.set("brand", brand);
    if (status) params.set("status", status);

    async function loadInventory() {
      setLoading(true);
      setError("");
      try {
        const [productsResponse, summaryResponse, categoriesResponse, brandsResponse] =
          await Promise.all([
            fetch(`${data.api.products}?${params.toString()}`, { signal: controller.signal }),
            fetch(data.api.summary, { signal: controller.signal }),
            fetch(data.api.categories, { signal: controller.signal }),
            fetch(data.api.brands, { signal: controller.signal })
          ]);

        if (!productsResponse.ok || !summaryResponse.ok) {
          throw new Error("Inventory API request failed.");
        }

        const productData = await productsResponse.json();
        const summaryData = await summaryResponse.json();
        const categoryData = categoriesResponse.ok ? await categoriesResponse.json() : [];
        const brandData = brandsResponse.ok ? await brandsResponse.json() : [];

        setProducts(productData);
        setSummary(summaryData);
        setRefs({ categories: categoryData, brands: brandData });
        setSelectedId((current) => current || productData[0]?.id || null);
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadInventory();
    return () => controller.abort();
  }, [brand, category, data.api.brands, data.api.categories, data.api.products, data.api.summary, query, status]);

  // Low / out of stock are judged per group (the server sets the same flags on
  // every member), so a group's members pass or fail this filter together.
  const visibleProducts = useMemo(() => {
    if (stockFilter === "out") {
      return products.filter((product) => product.is_out_of_stock);
    }
    if (stockFilter === "low") {
      return products.filter((product) => product.is_low_stock);
    }
    return products;
  }, [products, stockFilter]);

  // A grouped product joins its group's row; ungrouped products keep their own.
  const inventoryRows = useMemo(() => buildInventoryRows(visibleProducts), [visibleProducts]);

  // Click Product or Stock to sort; click again to reverse. No sort keeps the
  // server's order. A group sorts by its name and its merged available count.
  const sortedRows = useMemo(() => {
    if (!sort.key) return inventoryRows;
    const value = (row) => (sort.key === "stock" ? inventoryRowStock(row) : inventoryRowName(row));
    const sorted = [...inventoryRows].sort((left, right) => {
      const a = value(left);
      const b = value(right);
      return a < b ? -1 : a > b ? 1 : 0;
    });
    return sort.direction === "desc" ? sorted.reverse() : sorted;
  }, [inventoryRows, sort]);

  const selectedProduct = useMemo(
    () => visibleProducts.find((product) => product.id === selectedId) || visibleProducts[0] || null,
    [visibleProducts, selectedId]
  );

  async function exportCurrentView() {
    const stamp = todayLocal();
    if (view === "units") {
      downloadCsv(
        `stock-units-${stamp}.csv`,
        ["Serial Number", "Serial Type", "Product", "SKU", "Status", "Where", "Supplier", "Cost", "Purchase Date", "Notes", "Group"],
        unitRows.map((unit) => [
          unit.serial_number,
          serialTypeLabel(unit),
          unit.product_name,
          unit.product_sku,
          unit.status_label || unit.status,
          unit.location?.text || "",
          unit.supplier_name || "",
          unit.cost,
          unit.purchase_date || "",
          unit.notes || "",
          unit.group_name || ""
        ])
      );
      return;
    }
    // One row per ungrouped product and one per group (the group's merged
    // numbers, its members not listed), in the on-screen order.
    const stockOf = (row) => (row.kind === "group" ? row.summary : row.product);
    // Who holds the reserved / issued / repair units is per-unit data, so it is
    // fetched when exporting (only if some row has such units).
    let holders = new Map();
    if (sortedRows.some((row) => stockOf(row).reserved_units || stockOf(row).issued_units || stockOf(row).repair_units)) {
      try {
        const params = new URLSearchParams({ with_location: "1", exclude_status: "available,sold,removed,inactive" });
        const response = await fetch(`${data.api.productUnits}?${params.toString()}`);
        if (!response.ok) throw new Error("unit locations unavailable");
        holders = inventoryHolders(await response.json());
      } catch {
        showError("Could not load who holds the reserved, issued and repair units, so nothing was exported. Try again.");
        return;
      }
    }
    downloadCsv(
      `inventory-${stamp}.csv`,
      [
        "Product", "Category", "Brand", "Model", "Total In Stock", "Available", "Reserved", "Issued",
        "In Repair", "Reserved For", "Assigned To", "Repair At", "Status"
      ],
      sortedRows.map((row) => {
        const stock = stockOf(row);
        const isGroup = row.kind === "group";
        const held = holders.get(row.key);
        return [
          isGroup ? row.name : stock.display_name,
          // A group mixes products, so it has no single category/brand/model.
          isGroup ? "" : stock.category_name,
          isGroup ? "" : stock.brand_name,
          isGroup ? "" : stock.model_name,
          stock.total_units,
          stock.available_units,
          stock.reserved_units,
          stock.issued_units,
          stock.repair_units,
          held?.reserved || "",
          held?.issued || "",
          held?.repair || "",
          productStatusInfo(stock).label
        ];
      })
    );
  }
  const rowStock = (row) => (row.kind === "group" ? row.summary : row.product);
  const lowStockCount = inventoryRows.filter((row) => rowStock(row).is_low_stock).length;

  // The detail panel only sits beside the table on wide screens; below that it
  // would be under the whole table, so a row opens the product page instead.
  function handleSelectProduct(productId) {
    if (!window.matchMedia("(min-width: 1280px)").matches) {
      window.location.href = `/inventory/products/${productId}/`;
      return;
    }
    setSelectedId(productId);
  }
  const outOfStockCount = inventoryRows.filter((row) => rowStock(row).is_out_of_stock).length;
  const inactiveCount = inventoryRows.filter((row) => !rowStock(row).isactive || rowStock(row).is_out_of_stock).length;
  const inventoryKpis = [
    // First 3 match Command Center's current card order (Command Center has
    // no Total Stock/Available Stock cards of its own -- those two stayed
    // Inventory-only -- and no Pending Actions card here, since that's an
    // Operations concept with no Inventory equivalent).
    {
      label: "Total Products",
      value: formatCount(summary?.total_products ?? 0),
      detail: "catalogue items",
      icon: "package",
      tone: "green",
      href: data.routes.inventory
    },
    {
      label: "Low Stock Alerts",
      value: formatCount(summary?.low_stock_products ?? 0),
      detail: "products or groups at or below threshold",
      icon: "triangle-alert",
      tone: (summary?.low_stock_products ?? 0) > 0 ? "warning" : "neutral",
      href: data.routes.lowStock
    },
    {
      label: "Out of Stock Products",
      value: formatCount(summary?.out_of_stock_products ?? outOfStockCount),
      detail: "products or groups with no available units",
      icon: "package-x",
      tone: (summary?.out_of_stock_products ?? outOfStockCount) > 0 ? "danger" : "neutral",
      href: data.routes.outOfStock
    },
    {
      label: "Total Stock",
      value: formatCount(summary?.total_stock_units ?? 0),
      detail: "available, reserved, issued & repair",
      icon: "layers",
      tone: "purple",
      href: data.routes.inventory
    },
    {
      label: "Available Stock",
      value: formatCount(summary?.available_units ?? 0),
      detail: "units ready to use",
      icon: "check-circle-2",
      tone: "green",
      href: data.routes.availableStock
    },
    {
      label: "Reserved Stock",
      value: formatCount(summary?.reserved_units ?? 0),
      detail: "pending allocation",
      icon: "clock-3",
      tone: "neutral",
      href: `${data.routes.inventory}?status=reserved`
    },
    {
      label: "Issued Stock",
      value: formatCount(summary?.issued_units ?? 0),
      detail: "assigned out",
      icon: "user-check",
      tone: "sky",
      href: `${data.routes.inventory}?status=issued`
    },
    {
      label: "Repair Stock",
      value: formatCount(summary?.repair_units ?? 0),
      detail: "under repair",
      icon: "wrench",
      tone: "yellow",
      href: `${data.routes.inventory}?status=repair`
    }
  ];

  return (
    <Shell data={data}>
      <div className={`grid gap-5 ${view === "products" ? "xl:grid-cols-[minmax(0,1fr)_320px]" : ""}`}>
        <div className="min-w-0">
          <InventoryHeader actions={data.quickActions} onExport={exportCurrentView} />
          <KpiGrid items={inventoryKpis} />

          <nav className="mt-4 flex gap-1 border-b border-nexus-line text-sm font-semibold" aria-label="Inventory view">
            {[
              ["products", "Products"],
              ["units", "Stock Units"]
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => changeView(key)}
                aria-pressed={view === key}
                className={`shrink-0 whitespace-nowrap border-b-2 px-4 py-3 ${
                  view === key ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]" : "border-transparent text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {view === "units" ? (
            <InventoryUnitsView data={data} onRowsChange={setUnitRows} />
          ) : (
          <>

          <section className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel p-3">
            <div className="flex flex-col gap-3 xl:flex-row xl:flex-wrap xl:items-center">
              <SearchBar
                className="flex-1 xl:min-w-[18rem] xl:basis-[18rem]"
                inputClassName="placeholder:text-zinc-500"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={setQuery}
                placeholder="Search by product name, SKU, barcode, or serial..."
              />
              <span className="inline-flex items-center gap-2 text-sm text-zinc-400">
                <Filter className="h-4 w-4" />
                Filter
              </span>
              <div className="grid grid-cols-2 gap-3 xl:flex xl:flex-wrap xl:items-center">
              <Select value={category} onChange={setCategory} options={refs.categories.map((item) => [item.id, item.name])} label="Category" />
              <Select value={brand} onChange={setBrand} options={refs.brands.map((item) => [item.id, item.brandname])} label="Brand" />
              <Select
                value={status}
                onChange={(value) => {
                  setStatus(value);
                  setStockFilter("");
                }}
                options={[
                  ["available", "Available"],
                  ["reserved", "Reserved"],
                  ["issued", "Issued"],
                  ["sold", "Sold"],
                  ["repair", "Repair"],
                  ["inactive", "Inactive"],
                  ["removed", "Removed"]
                ]}
                label="Status"
              />
              <Select
                value={stockFilter}
                onChange={(value) => {
                  setStockFilter(value);
                  if (value) setStatus("");
                }}
                options={[
                  ["low", "Low Stock"],
                  ["out", "Out of Stock"]
                ]}
                label="Stock"
              />
              </div>
              <span className="text-right text-xs text-zinc-500 xl:ml-auto">
                {visibleProducts.length} products
              </span>
            </div>
          </section>

          <InventoryTable
            rows={sortedRows}
            sort={sort}
            onSort={toggleSort}
            selectedId={selectedProduct?.id}
            onSelect={handleSelectProduct}
            loading={loading}
            error={error}
            statusFilter={status}
          />
          <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
            <span>Showing {visibleProducts.length} products</span>
            <span>{lowStockCount} low stock - {inactiveCount} inactive</span>
          </div>
          </>
          )}
        </div>

        {view === "products" ? (
          <div className="hidden xl:block">
            <ProductDetail
              product={selectedProduct}
              canEditProduct={data.permissions?.canEditProduct}
            />
          </div>
        ) : null}
      </div>
    </Shell>
  );
}

// Downloads rows as a CSV file that Excel opens directly. The UTF-8 BOM keeps
// Arabic names readable, and a cell that would start a formula is prefixed so
// Excel shows it as text instead of running it.
function downloadCsv(filename, header, rows) {
  const cell = (value) => {
    let text = value === null || value === undefined ? "" : String(value);
    if (/^[=+@]/.test(text) || /^-[^0-9]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Per product, who holds its reserved / issued / repair units, as
// "Acme Ltd (2); Beta Co (1)", from the name each unit's "where" carries.
// Returns Map(row key -> {reserved, issued, repair}), where the row key is the
// inventory row's (`group-<id>` or `product-<id>`), so a group's parties are
// merged across all its products.
function inventoryHolders(units) {
  const counts = new Map();
  for (const unit of units) {
    if (!["reserved", "issued", "repair"].includes(unit.status)) continue;
    // A repair record without a supplier still counts, under "No supplier".
    const party = unit.location?.holder || (unit.status === "repair" && unit.location?.href ? "No supplier" : "");
    if (!party) continue;
    const rowKey = unit.group ? `group-${unit.group}` : `product-${unit.product}`;
    const byStatus = counts.get(rowKey) || { reserved: new Map(), issued: new Map(), repair: new Map() };
    byStatus[unit.status].set(party, (byStatus[unit.status].get(party) || 0) + 1);
    counts.set(rowKey, byStatus);
  }
  const holders = new Map();
  for (const [rowKey, byStatus] of counts) {
    const cell = (parties) =>
      [...parties]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([party, count]) => `${party} (${count})`)
        .join("; ");
    holders.set(rowKey, {
      reserved: cell(byStatus.reserved),
      issued: cell(byStatus.issued),
      repair: cell(byStatus.repair)
    });
  }
  return holders;
}
