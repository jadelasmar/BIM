import { useState } from "react";
import { X } from "../../constants/icons";
import Icon from "../../components/common/Icon";
import { statusMeta } from "../../constants/statusStyles";

export function Avatar({ product }) {
  const [enlarged, setEnlarged] = useState(false);

  if (product.image) {
    return (
      <>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setEnlarged(true);
          }}
          className="grid h-9 w-9 shrink-0 cursor-zoom-in place-items-center overflow-hidden rounded-lg bg-nexus-panel2"
          title="View full image"
        >
          <img
            src={product.image}
            alt={product.display_name}
            className="h-full w-full object-contain"
          />
        </button>
        {enlarged ? (
          <div
            role="dialog"
            aria-modal="true"
            onClick={(event) => {
              event.stopPropagation();
              setEnlarged(false);
            }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
          >
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setEnlarged(false);
              }}
              aria-label="Close image preview"
              className="absolute right-5 top-5 grid h-9 w-9 place-items-center rounded-full border border-nexus-line bg-nexus-panel text-zinc-200 hover:bg-nexus-panel2"
            >
              <X className="h-6 w-6" />
            </button>
            <img
              src={product.image}
              alt={product.display_name}
              onClick={(event) => event.stopPropagation()}
              className="max-h-[85vh] max-w-[85vw] rounded-lg object-contain shadow-2xl"
            />
          </div>
        ) : null}
      </>
    );
  }
  const letters = (product.brand_name || product.display_name || "?").slice(0, 2).toUpperCase();
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[rgb(var(--bim-blue-rgb)/15%)] text-xs font-bold text-[var(--tone-blue-text)]">
      {letters}
    </span>
  );
}

// Which per-status unit count backs the Inventory table's Stock column when
// a Status filter is active, and the label appended after the total. Sold
// and Removed sit outside total_units entirely (ProductUnit.IN_STOCK_STATUSES
// excludes them -- they've permanently left inventory), so those two show a
// bare count with no "/total" fraction, which would otherwise wrongly imply
// they're a slice of the current in-stock total.
export const STOCK_COLUMN_STATUS_FIELD = {
  available: "available_units",
  reserved: "reserved_units",
  issued: "issued_units",
  repair: "repair_units",
  sold: "sold_units",
  removed: "removed_units"
};
const STOCK_COLUMN_STATUS_LABEL = {
  available: "available",
  reserved: "reserved",
  issued: "issued",
  repair: "in repair",
  sold: "sold",
  removed: "removed"
};
const STOCK_COLUMN_NO_TOTAL_STATUSES = new Set(["sold", "removed"]);
// Same tones as each status's KPI card icon/accent (Reserved Stock =
// indigo, Issued Stock = sky, Repair Stock = yellow -- see
// FIXED_CARD_TONES) so the Stock column's color always matches the card a
// reader would cross-reference it against.
const STOCK_COLUMN_STATUS_ACCENT = {
  reserved: { text: "text-[var(--tone-indigo-text)]", bar: "bg-indigo-500" },
  issued: { text: "text-[var(--tone-sky-text)]", bar: "bg-sky-500" },
  repair: { text: "text-[var(--tone-yellow-text)]", bar: "bg-yellow-500" }
};

export function StockBar({ product, statusFilter }) {
  const total = Math.max(product.total_units, 1);
  const low = product.is_low_stock;
  const outOfStock = product.is_out_of_stock;
  const field = STOCK_COLUMN_STATUS_FIELD[statusFilter];

  if (field && STOCK_COLUMN_NO_TOTAL_STATUSES.has(statusFilter)) {
    const count = product[field] ?? 0;
    return (
      <div className="w-full">
        <p className="truncate text-xs font-semibold text-white">
          {count} <span className="text-zinc-500">{STOCK_COLUMN_STATUS_LABEL[statusFilter]}</span>
        </p>
      </div>
    );
  }

  const isAvailableView = !field || field === "available_units";
  const count = isAvailableView ? product.available_units : product[field] ?? 0;
  const percent = Math.min(100, Math.round((count / total) * 100));
  const suffixLabel = field ? ` ${STOCK_COLUMN_STATUS_LABEL[statusFilter]}` : "";
  const accent = !isAvailableView ? STOCK_COLUMN_STATUS_ACCENT[statusFilter] : null;
  const countClass = isAvailableView
    ? outOfStock
      ? "text-nexus-red"
      : low
        ? "text-[var(--bim-orange-text)]"
        : "text-white"
    : accent?.text || "text-white";
  const barClass = isAvailableView
    ? outOfStock
      ? "bg-nexus-red"
      : low
        ? "bg-nexus-orange"
        : "bg-nexus-green"
    : accent?.bar || "bg-nexus-blue";

  return (
    <div className="w-full">
      <p className="truncate text-xs font-semibold text-white">
        <span className={countClass}>{count}</span>
        <span className="text-zinc-500"> / {product.total_units}{suffixLabel}</span>
      </p>
      <div className="mt-2 h-1 rounded-full bg-zinc-800">
        <div className={`h-1 rounded-full ${barClass}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function productStatusInfo(product) {
  if (!product.isactive) return { label: "Inactive", statusKey: "inactive" };
  if (product.is_out_of_stock) return { label: "Out of Stock", statusKey: "out_of_stock" };
  if (product.is_low_stock) return { label: "Low Stock", statusKey: "low_stock" };
  return { label: "Active", statusKey: "active" };
}

export function ProductStatus({ product }) {
  const { label, statusKey } = productStatusInfo(product);
  const meta = statusMeta[statusKey] || statusMeta.active;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-bold ${meta.className}`}>
      <Icon name={meta.icon} className="h-3.5 w-3.5" />
      {label}
    </span>
  );
}
