import { Edit3, Eye, X } from "../../constants/icons";
import { Button, CardFooter } from "../../components/ui";
import { DetailRow } from "../../components/common/display";
import { Avatar } from "./productDisplay";

export function ProductDetail({ product, canEditProduct = false }) {
  if (!product) {
    return (
      <aside className="rounded-panel border border-nexus-line bg-nexus-panel p-4 text-sm text-zinc-500">
        No product selected.
      </aside>
    );
  }

  const availability = product.total_units
    ? Math.round((product.available_units / product.total_units) * 100)
    : 0;
  const optionalFields = [];

  return (
    <aside className="rounded-panel border border-nexus-line bg-nexus-panel xl:sticky xl:top-5 xl:h-[calc(100vh-2.5rem)]">
      <div className="flex items-center justify-between border-b border-nexus-line px-4 py-4">
        <h2 className="bim-section-title">Product Detail</h2>
        <button
          aria-label="Close product detail panel coming later"
          className="cursor-not-allowed text-zinc-600"
          disabled
          title="Panel close coming later"
          type="button"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-5 p-4">
        <Avatar product={product} />
        <div>
          <h3 className="text-base font-bold text-white">{product.display_name}</h3>
          <p className="text-sm text-zinc-500">{product.brand_name} - {product.model_name}</p>
        </div>

        <dl className="space-y-3 text-sm">
          <DetailRow label="SKU" value={product.sku} />
          <DetailRow label="Barcode" value={product.barcode || "-"} />
          <DetailRow label="Category" value={product.category_name} />
          <DetailRow label="Brand" value={product.brand_name} />
          <DetailRow label="Model" value={product.model_name} />
          {product.group_stock ? <DetailRow label="Group" value={product.group_name} /> : null}
        </dl>

        <div className="border-t border-nexus-line pt-5">
          <h3 className="bim-section-title">Stock Summary</h3>
          <div className="mt-4">
            <div className="flex justify-between text-sm">
              <span className="text-zinc-400">Stock Availability</span>
              <span className="font-bold text-[var(--bim-orange-text)]">{availability}%</span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-zinc-800">
              <div className="h-1.5 rounded-full bg-nexus-orange" style={{ width: `${availability}%` }} />
            </div>
          </div>
          <DetailRow label="Available Stock" value={product.available_units} highlight />
          <DetailRow label="Reserved Stock" value={product.reserved_units} />
          <DetailRow label="Total Stock" value={product.total_units} strong />
          <DetailRow label="Sold Stock" value={product.sold_units} />
          {product.group_stock ? (
            <DetailRow label="Group Available" value={product.group_stock.available_units} highlight />
          ) : null}
          <DetailRow label="Low Stock Alert" value={product.effective_low_stock_alert ?? product.reorder_stock_level} />
          {product.group_stock ? (
            <p className="mt-2 text-xs text-zinc-500">The group's alert applies; this product's own is ignored.</p>
          ) : null}
        </div>

      </div>
      <CardFooter className={`mt-auto grid gap-2 p-4 ${canEditProduct ? "grid-cols-2" : "grid-cols-1"}`}>
        {canEditProduct ? (
          <Button as="a" href={`/inventory/products/${product.id}/edit/`} variant="outline">
            <Edit3 className="h-4 w-4" />
            Edit
          </Button>
        ) : null}
        <Button as="a" href={`/inventory/products/${product.id}/`} variant="primary">
          <Eye className="h-4 w-4" />
          Full View
        </Button>
        <div className="hidden">
          <h3 className="bim-label">Optional</h3>
          {optionalFields.map(([label, done]) => (
            <p key={label} className={`text-sm ${done ? "text-zinc-300" : "text-zinc-600"}`}>
              {done ? "âœ“" : "â—‹"} {label}
            </p>
          ))}
        </div>

        <div className="hidden">
          <h3 className="bim-label">Optional</h3>
          {optionalFields.map(([label, done]) => (
            <p key={label} className={`text-sm ${done ? "text-zinc-300" : "text-zinc-600"}`}>
              {done ? "âœ“" : "â—‹"} {label}
            </p>
          ))}
        </div>
      </CardFooter>
    </aside>
  );
}
