import { useEffect, useState } from "react";
import { Edit3 } from "../../constants/icons";
import Icon from "../../components/common/Icon";
import { Button, EmptyState, useToast } from "../../components/ui";
import { workflowMeta } from "../../constants/uiRegistry";
import { formatCount, formatCurrency, formatDate } from "../../utils/formatters";
import { DetailRow, PanelHeader, SectionTitle } from "../../components/common/display";
import { PartyLink } from "../../components/common/links";
import { Shell } from "../../components/layout/Shell";
import { ProductUnitRegister } from "./ProductUnitRegister";
import {
  useProductRecords,
  ProductRecordsPanel,
  UnitJourneyPanel,
  MOVEMENTS_PAGE_SIZE,
  ProductMovementHistory
} from "./productActivity";
import { Avatar, ProductStatus } from "./productDisplay";

// "Part of <group>" on a product page: the group's merged stock and Low Stock
// Alert, and the other products counted with it.
function ProductGroupPanel({ product, groupDetail, canViewGroups, data }) {
  const stock = product.group_stock;
  const others = (groupDetail?.members || []).filter((member) => member.id !== product.id);
  const tiles = [
    ["Available", stock.available_units],
    ["Reserved", stock.reserved_units],
    ["Issued", stock.issued_units],
    ["Repair", stock.repair_units],
    ["Total", stock.total_units],
    ["Low Stock Alert", product.group_low_stock_alert]
  ];

  return (
    <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5" aria-label="Product group">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle title={`Part of ${product.group_name}`} />
        {canViewGroups ? (
          <a
            href={`${data.routes.productGroups}?open=${product.group}`}
            className="text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
          >
            Open group
          </a>
        ) : null}
      </div>
      <p className="-mt-1 text-xs text-zinc-500">
        Stock is counted with the group. Low and out-of-stock alerts use the merged available count and the group's own alert.
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-3 md:grid-cols-6">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-md border border-nexus-line bg-nexus-panel2 px-3 py-2">
            <dt className="text-xs text-zinc-400">{label}</dt>
            <dd className="mt-1 text-lg font-semibold text-white">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4">
        <h3 className="bim-label">Other products in this group</h3>
        {others.length ? (
          <ul className="mt-2 divide-y divide-nexus-line rounded-md border border-nexus-line">
            {others.map((member) => (
              <li key={member.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <a href={`/inventory/products/${member.id}/`} className="min-w-0 truncate font-semibold text-white hover:text-[var(--bim-orange-hover)]">
                  {member.display_name}
                </a>
                <span className="shrink-0 text-xs text-zinc-400">
                  {member.available_units} available / {member.total_units} in stock
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-zinc-500">
            {stock.member_count > 1 && !canViewGroups ? "Member list needs group access." : "No other products in this group."}
          </p>
        )}
      </div>
    </section>
  );
}

export function ProductDetailsPage({ data }) {
  const productId = data.currentPath?.match(/\/inventory\/products\/(\d+)\//)?.[1];
  const [product, setProduct] = useState(null);
  const [units, setUnits] = useState([]);
  const [movements, setMovements] = useState([]);
  const [movementsTotal, setMovementsTotal] = useState(0);
  const [loadingMoreMovements, setLoadingMoreMovements] = useState(false);
  const { showError } = useToast();
  const [unitsAccessDenied, setUnitsAccessDenied] = useState(false);
  const [movementsAccessDenied, setMovementsAccessDenied] = useState(false);
  const [groupDetail, setGroupDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // ?unit=<serial> (from global search) opens the Stock Units tab on that unit.
  const [unitQuery] = useState(() => new URLSearchParams(window.location.search).get("unit") || "");
  const [activeTab, setActiveTab] = useState(unitQuery ? "Stock Units" : "Overview");
  const receivingRecords = useProductRecords(data.api.receivingRecords, productId);
  const deliveryRecords = useProductRecords(data.api.deliveries, productId);

  function handleUnitSaved(updated) {
    // The edit response has no "where"; the unit has not moved, so keep it.
    setUnits((current) =>
      current.map((unit) => (unit.id === updated.id ? { ...updated, location: unit.location } : unit))
    );
    fetch(`${data.api.productMovements.replace("{id}", productId)}?limit=${MOVEMENTS_PAGE_SIZE}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((page) => {
        if (!page) return;
        setMovements(page.results);
        setMovementsTotal(page.count);
      })
      .catch(() => {});
  }

  async function loadMoreMovements() {
    setLoadingMoreMovements(true);
    try {
      const response = await fetch(
        `${data.api.productMovements.replace("{id}", productId)}?limit=${MOVEMENTS_PAGE_SIZE}&offset=${movements.length}`
      );
      if (!response.ok) throw new Error("Could not load more movements.");
      const page = await response.json();
      setMovements((current) => {
        const seen = new Set(current.map((movement) => movement.id));
        return [...current, ...page.results.filter((movement) => !seen.has(movement.id))];
      });
      setMovementsTotal(page.count);
    } catch (loadError) {
      showError(loadError.message);
    } finally {
      setLoadingMoreMovements(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadProduct() {
      setLoading(true);
      setError("");
      try {
        const [productResponse, unitsResponse, movementsResponse] = await Promise.all([
          fetch(data.api.productDetail.replace("{id}", productId), {
            signal: controller.signal
          }),
          fetch(`${data.api.productUnits}?product=${productId}&with_location=1`, {
            signal: controller.signal
          }),
          fetch(`${data.api.productMovements.replace("{id}", productId)}?limit=${MOVEMENTS_PAGE_SIZE}`, {
            signal: controller.signal
          })
        ]);

        if (!productResponse.ok) {
          throw new Error("Could not load product details.");
        }

        setProduct(await productResponse.json());
        setUnits(unitsResponse.ok ? await unitsResponse.json() : []);
        const movementsPage = movementsResponse.ok ? await movementsResponse.json() : null;
        setMovements(movementsPage?.results ?? []);
        setMovementsTotal(movementsPage?.count ?? 0);
        setUnitsAccessDenied(unitsResponse.status === 401 || unitsResponse.status === 403);
        setMovementsAccessDenied(movementsResponse.status === 401 || movementsResponse.status === 403);
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadProduct();
    return () => controller.abort();
  }, [data.api.productDetail, data.api.productMovements, data.api.productUnits, productId]);

  // The group's member list, for "Part of <group>" (needs group access; without
  // it the merged numbers from the product itself are still shown).
  const productGroupId = product?.group_stock ? product.group : null;
  const canViewGroups = Boolean(data.permissions?.canViewProductGroups);
  useEffect(() => {
    if (!productGroupId || !canViewGroups) {
      setGroupDetail(null);
      return undefined;
    }
    const controller = new AbortController();
    fetch(`${data.api.productGroups}${productGroupId}/`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then(setGroupDetail)
      .catch(() => {});
    return () => controller.abort();
  }, [canViewGroups, data.api.productGroups, productGroupId]);

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-panel border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading product details...
        </div>
      </Shell>
    );
  }

  if (error || !product) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Product was not found."}
        </div>
      </Shell>
    );
  }

  const supplierUnit = units.find((unit) => unit.supplier_name);
  const stockPercent = product.total_units
    ? Math.round((product.available_units / product.total_units) * 100)
    : 0;
  // Every stock operation is available from a product, in the same order as
  // the Operations page: stock in first, then the ways stock leaves or changes.
  const detailActions = PRODUCT_DETAIL_ACTION_LABELS.map((label) =>
    data.quickActions.find((action) => action.label === label)
  ).filter((action) => action?.enabled && action.href);
  const recentActivity = movements.slice(0, 6);

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex items-start gap-4">
            <Avatar product={product} />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="bim-page-title">{product.display_name}</h1>
                <ProductStatus product={product} />
                {product.group_stock ? (
                  <a
                    href={canViewGroups ? `${data.routes.productGroups}?open=${product.group}` : undefined}
                    className="inline-flex items-center gap-1.5 rounded-md bg-zinc-800 px-2 py-1 text-xs font-semibold text-zinc-200 hover:text-white"
                  >
                    <Icon name={workflowMeta.product_groups.icon} className="h-3.5 w-3.5" />
                    Part of {product.group_name}
                  </a>
                ) : null}
              </div>
              <p className="mt-2 text-sm text-zinc-400">
                <span className="font-mono font-bold text-[var(--bim-orange-text)]">{product.sku}</span>
                <span className="mx-2">•</span>
                {product.category_name}
                <span className="mx-2">•</span>
                {product.brand_name} {product.model_name}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            {data.permissions?.canEditProduct ? (
              <a href={`/inventory/products/${product.id}/edit/`} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <Edit3 className="h-4 w-4" />
                Edit Product
              </a>
            ) : null}
            {detailActions.map((action) => (
              <ProductDetailActionLink key={action.label} action={action} />
            ))}
          </div>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 2xl:grid-cols-6">
        <ProductDetailMetric label="Total Stock" value={product.total_units} detail="registered units" />
        <ProductDetailMetric
          label="Available"
          value={product.available_units}
          detail={`${stockPercent}% in stock`}
          warning={product.is_low_stock}
          danger={product.is_out_of_stock}
        />
        <ProductDetailMetric label="Reserved" value={product.reserved_units} detail="pending allocation" />
        <ProductDetailMetric
          label="Low Stock Alert"
          value={product.effective_low_stock_alert ?? product.reorder_stock_level}
          detail={product.group_stock ? "group alert threshold" : "alert threshold"}
          info
        />
      </section>

      <nav className="mt-5 flex gap-1 overflow-x-auto border-b border-nexus-line text-sm font-semibold">
        {[
          ["Overview", ""],
          ["Stock Units", units.length],
          ["Movements", movementsTotal],
          ["Receiving", receivingRecords.count],
          ["Deliveries", deliveryRecords.count],
          ["Documents", 0]
        ].map(([label, count]) => (
          <button
            key={label}
            onClick={() => setActiveTab(label)}
            className={`shrink-0 whitespace-nowrap border-b-2 px-4 py-3 ${activeTab === label ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]" : "border-transparent text-zinc-400 hover:text-zinc-200"}`}
          >
            {label} {count !== "" ? <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">{count}</span> : null}
          </button>
        ))}
      </nav>

      {activeTab === "Overview" ? (
        <div className="mt-4 grid gap-5 xl:grid-cols-[minmax(0,1fr)_280px]">
          <div className="space-y-5">
            {product.group_stock ? (
              <ProductGroupPanel product={product} groupDetail={groupDetail} canViewGroups={canViewGroups} data={data} />
            ) : null}
            <div className="grid gap-5 xl:grid-cols-2">
              <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
                  <SectionTitle title="Product Information" />
                  <dl className="mt-4 divide-y divide-nexus-line">
                    <DetailRow label="Product Name" value={product.descript} />
                    <DetailRow label="SKU" value={product.sku} />
                  <DetailRow label="Barcode" value={product.barcode || "-"} />
                  <DetailRow label="Category" value={product.category_name} />
                  <DetailRow label="Brand" value={product.brand_name} />
                  <DetailRow label="Model" value={product.model_name} />
                  <DetailRow label="Unit of Measure" value="Each" />
                </dl>
              </section>

              <div className="space-y-5">
                <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
                  <SectionTitle title="Supplier Information" />
                  <dl className="mt-4 divide-y divide-nexus-line">
                    <DetailRow label="Default Supplier" value={supplierUnit?.supplier_name || "-"} />
                    <DetailRow label="Last Purchase" value={formatDate(supplierUnit?.purchase_date || supplierUnit?.crdate)} />
                    <DetailRow label="Last Cost" value={product.last_cost ? formatCurrency(product.last_cost) : "-"} />
                    <DetailRow label="Last Sale Price" value={product.last_sale_price ? formatCurrency(product.last_sale_price) : "-"} />
                  </dl>
                </section>

                <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
                  <SectionTitle title="Stock Availability" />
                  <div className="mt-4">
                    <div className="flex justify-between text-sm">
                      <span className="text-zinc-400">In-stock rate</span>
                      <span className="font-bold text-[var(--bim-orange-text)]">{stockPercent}%</span>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-zinc-800">
                      <div className="h-1.5 rounded-full bg-nexus-orange" style={{ width: `${stockPercent}%` }} />
                    </div>
                  </div>
                  <dl className="mt-4 divide-y divide-nexus-line">
                    <DetailRow label="Available" value={product.available_units} highlight />
                    <DetailRow label="Reserved" value={product.reserved_units} />
                    <DetailRow label="Total" value={product.total_units} strong />
                    <DetailRow label="Low Stock Alert" value={product.effective_low_stock_alert ?? product.reorder_stock_level} />
                  </dl>
                </section>
              </div>
            </div>
          </div>

          <aside className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Recent Activity" />
            {recentActivity.length ? (
              recentActivity.map((movement) => (
                <div key={movement.id} className="border-t border-nexus-line px-4 py-4">
                  <p className="text-sm font-bold text-white">{movement.movement_type_label || movement.movement_type}</p>
                  {movement.party ? (
                    <p className="mt-1 text-xs text-zinc-300"><PartyLink party={movement.party} /></p>
                  ) : null}
                  <p className="mt-1 text-xs text-zinc-500">
                    {movement.reference ||
                      (movement.serial_is_generated ? `No serial · ${movement.product_name}` : movement.serial_number) ||
                      "-"}
                  </p>
                  <p className="mt-1 text-xs text-zinc-600">{formatDate(movement.movement_date || movement.crdate)}</p>
                </div>
              ))
            ) : movementsAccessDenied ? (
              <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
                Movement history requires stock movement access.
              </p>
            ) : (
              <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
                No stock movements recorded yet.
              </p>
            )}
            <button
              onClick={() => setActiveTab("Movements")}
              className="block w-full border-t border-nexus-line px-4 py-4 text-center text-sm font-semibold text-[var(--bim-orange-text)] hover:bg-nexus-panel2"
            >
              View all movements
            </button>
          </aside>
        </div>
      ) : null}

      {activeTab === "Stock Units" ? (
        <div className="mt-4">
          <ProductUnitRegister
            data={data}
            units={units}
            accessDenied={unitsAccessDenied}
            initialQuery={unitQuery}
            onUnitSaved={handleUnitSaved}
          />
        </div>
      ) : null}

      {activeTab === "Movements" ? (
        <div className="mt-4">
          <UnitJourneyPanel data={data} units={units} accessDenied={movementsAccessDenied} />
          <div className="mt-4">
            <ProductMovementHistory
              movements={movements}
              total={movementsTotal}
              loadingMore={loadingMoreMovements}
              onLoadMore={loadMoreMovements}
              accessDenied={movementsAccessDenied}
              limit={movements.length}
            />
          </div>
        </div>
      ) : null}

      {activeTab === "Receiving" ? (
        <ProductRecordsPanel kind="receiving" productId={product.id} state={receivingRecords} />
      ) : null}

      {activeTab === "Deliveries" ? (
        <ProductRecordsPanel kind="deliveries" productId={product.id} state={deliveryRecords} />
      ) : null}

      {activeTab === "Documents" ? (
        <div className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel">
          <EmptyState
            icon="clock-3"
            title="Documents - Coming later"
            description="Per-product documents history isn't available yet."
          />
        </div>
      ) : null}
    </Shell>
  );
}

const PRODUCT_DETAIL_ACTION_LABELS = [
  "Receive Stock",
  "Add Unit",
  "Create Delivery",
  "Create Reservation",
  "Create Assignment",
  "Create Repair",
  "Create Client Return",
  "Remove Unit"
];

// All operation buttons share one style: none is more important than another.
function ProductDetailActionLink({ action }) {
  return (
    <Button as="a" href={action.href} variant="secondary">
      <Icon name={action.icon} className="h-4 w-4" />
      {action.label}
    </Button>
  );
}

function ProductDetailMetric({ label, value, detail, warning = false, danger = false, info = false }) {
  const color = danger ? "text-nexus-red" : warning ? "text-[var(--bim-orange-text)]" : info ? "text-nexus-blue" : "text-white";
  return (
    <article className={`rounded-lg border bg-nexus-panel p-4 ${danger ? "border-[rgb(var(--bim-red-rgb)/70%)]" : warning ? "border-[rgb(var(--bim-orange-focus-rgb)/70%)]" : "border-nexus-line"}`}>
      <p className="text-sm text-zinc-400">{label}</p>
      <p className={`mt-4 text-2xl font-bold ${color}`}>{formatCount(value)}</p>
      <p className="mt-1 text-sm text-zinc-500">{detail}</p>
    </article>
  );
}
