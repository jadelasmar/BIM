import { useEffect, useState } from "react";
import { Plus } from "../../../constants/icons";
import { Button, EmptyState, SearchBar } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { TableMessage, Status } from "../../../components/common/display";
import { EntityLink, RecordNumberLink, ClickableRow } from "../../../components/common/links";
import { KpiGrid } from "../../../components/dashboard/KpiGrid";
import { Shell } from "../../../components/layout/Shell";
import { receivingStatus } from "../../../utils/recordStatus";

export function ReceivingRecordsPage({ data }) {
  const canReceiveStock = Boolean(data.permissions?.canReceiveStock);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());

    async function loadReceivingRecords() {
      setLoading(true);
      setError("");
      try {
        const endpoint = params.toString()
          ? `${data.api.receivingRecords}?${params.toString()}`
          : data.api.receivingRecords;
        const response = await fetch(endpoint, { signal: controller.signal });

        if (!response.ok) {
          throw new Error("Could not load receiving records.");
        }

        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadReceivingRecords();
    return () => controller.abort();
  }, [data.api.receivingRecords, query]);

  const totalQuantity = records.reduce((sum, record) => sum + Number(record.total_quantity || 0), 0);
  const manualCount = records.filter((record) => !record.supplier_name).length;
  const recentRecord = records[0];
  const receivingKpis = [
    {
      label: "Receiving Records",
      value: formatCount(records.length),
      detail: "stock entry records",
      icon: "download",
      tone: "green"
    },
    {
      label: "Received Quantity",
      value: formatCount(totalQuantity),
      detail: "items recorded",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Supplier Sources",
      value: formatCount(records.length - manualCount),
      detail: `${formatCount(manualCount)} manual entries`,
      icon: "suppliers",
      tone: "purple"
    },
    {
      label: "Latest Receipt",
      value: recentRecord ? formatDate(recentRecord.received_date) : "-",
      detail: recentRecord?.receiving_number || "no receiving yet",
      icon: "clock",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Receiving Records</h1>
          <p className="bim-page-description">Review operational stock-entry records.</p>
        </div>
        {canReceiveStock ? (
          <Button as="a" href={data.routes.receiveStock} variant="primary">
            <Plus className="h-4 w-4" />
            Receive Stock
          </Button>
        ) : null}
      </header>

      <KpiGrid items={receivingKpis} />

      <section className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search receiving number, supplier, purchase order, invoice, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <ReceivingRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function ReceivingRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="bim-stack min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Receiving</th>
              <th className="px-4 py-3 font-medium">Source</th>
              <th className="px-4 py-3 font-medium">Received Date</th>
              <th className="px-4 py-3 font-medium">Purchase Order # / Supplier Invoice #</th>
              <th className="px-4 py-3 font-medium">Items</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading receiving records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/receiving/${record.id}/`} className="border-t border-nexus-line hover:bg-nexus-panel2">
                  <td data-label="Receiving" className="px-4 py-4">
                    <RecordNumberLink href={`/operations/receiving/${record.id}/`}>{record.receiving_number}</RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Created by {record.created_by_name || "-"}</p>
                  </td>
                  <td data-label="Source" className="px-4 py-4">
                    <p className="font-semibold text-white">
                      {record.supplier_name ? <EntityLink href={record.supplier ? `/suppliers/${record.supplier}/` : null}>{record.supplier_name}</EntityLink> : "Manual source"}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {record.supplier_name ? "Supplier receiving" : "Direct stock entry"}
                    </p>
                  </td>
                  <td data-label="Received Date" className="px-4 py-4 text-zinc-300">{formatDate(record.received_date)}</td>
                  <td data-label="Purchase Order # / Supplier Invoice #" className="px-4 py-4 font-mono text-xs text-zinc-400">
                    {record.po_number ? <p>Purchase Order #: {record.po_number}</p> : null}
                    {record.supplier_invoice_number ? <p className="mt-1 text-zinc-500">Supplier Invoice #: {record.supplier_invoice_number}</p> : null}
                    {!record.po_number && !record.supplier_invoice_number ? <p>-</p> : null}
                  </td>
                  <td data-label="Items" className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_quantity || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td data-label="Status" className="px-4 py-4">
                    <Status {...receivingStatus(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No receiving records yet."
                    description="Use Receive Stock to create the first operational receiving record."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
