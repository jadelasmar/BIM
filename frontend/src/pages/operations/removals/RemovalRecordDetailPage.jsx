import { useEffect, useState } from "react";
import { formatCount, formatDate } from "../../../utils/formatters";
import { DetailRow, Status, PanelHeader, SectionTitle } from "../../../components/common/display";
import { productHref, EntityLink } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import { groupGenericItems, ItemSerialText } from "../../../components/stock/genericUnits";

export function RemovalRecordDetailPage({ data }) {
  const removalId = (data.currentPath || window.location.pathname).match(/\/operations\/removals\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRemoval() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.removalDetail.replace("{id}", removalId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Removal record was not found." : "Could not load removal record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRemoval();
    return () => controller.abort();
  }, [data.api.removalDetail, removalId]);

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-panel border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading removal record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Removal record was not found."}
        </div>
      </Shell>
    );
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/removals/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to removals
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.removal_number}</h1>
            <Status status="Removed" statusClass="removed" />
          </div>
          <p className="bim-page-description">This removal is permanent. Units do not return to active stock.</p>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Removal Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Removal Date" value={formatDate(record.removal_date)} />
              <DetailRow label="Reason" value={record.reason_label || "-"} />
              <DetailRow label="Removed By" value={record.removed_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
            </dl>
          </section>

          <RemovalItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Removal Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.removal_number} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function RemovalItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Removed Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Unit ID</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No removed units are linked to this record.
        </p>
      )}
    </section>
  );
}
