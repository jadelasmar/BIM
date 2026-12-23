import { useEffect, useState } from "react";
import { Plus } from "../../../constants/icons";
import { Button, EmptyState, SearchBar } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { TableMessage, Status } from "../../../components/common/display";
import { EntityLink, RecordNumberLink, ClickableRow } from "../../../components/common/links";
import { KpiGrid } from "../../../components/dashboard/KpiGrid";
import { Shell } from "../../../components/layout/Shell";
import {
  clientReturnStatusLabel,
  clientReturnStatusClass,
  clientReturnResolutionLabel
} from "../../../utils/recordStatus";

export function ClientReturnRecordsPage({ data }) {
  const canCreateClientReturn = Boolean(data.permissions?.canCreateClientReturn);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadClientReturns() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.clientReturns}?${params.toString()}`
          : data.api.clientReturns;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load client return records.");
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

    loadClientReturns();
    return () => controller.abort();
  }, [data.api.clientReturns, query]);

  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const repairCount = records.filter((record) => record.resolution === "repair").length;
  const latestRecord = records[0];
  const returnKpis = [
    {
      label: "Client Returns",
      value: formatCount(records.length),
      detail: "operational return records",
      icon: "reset",
      tone: "green"
    },
    {
      label: "Returned Units",
      value: formatCount(totalUnits),
      detail: "sold units brought back",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Sent To Repair",
      value: formatCount(repairCount),
      detail: "records resolved to repair",
      icon: "wrench",
      tone: repairCount > 0 ? "warning" : "neutral"
    },
    {
      label: "Latest Return",
      value: latestRecord ? formatDate(latestRecord.return_date) : "-",
      detail: latestRecord?.return_number || "no returns yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Client Returns</h1>
          <p className="bim-page-description">Record sold units that came back from a client.</p>
        </div>
        {canCreateClientReturn ? (
          <Button as="a" href={data.routes.createClientReturn} variant="primary">
            <Plus className="h-4 w-4" />
            Create Client Return
          </Button>
        ) : null}
      </header>

      <KpiGrid items={returnKpis} />

      <section className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search return number, delivery, client, received from, reason, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <ClientReturnRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function ClientReturnRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="bim-stack min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Return</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Received From</th>
              <th className="px-4 py-3 font-medium">Return Date</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Resolution</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading client return records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/client-returns/${record.id}/`} className="border-t border-nexus-line hover:bg-nexus-panel2">
                  <td data-label="Return" className="px-4 py-4">
                    <RecordNumberLink href={`/operations/client-returns/${record.id}/`}>
                      {record.return_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">
                      {record.delivery_number ? <EntityLink href={record.delivery ? `/operations/deliveries/${record.delivery}/` : null} className="font-normal">{record.delivery_number}</EntityLink> : "delivery linked by item"}
                    </p>
                  </td>
                  <td data-label="Client" className="px-4 py-4 font-semibold text-white">
                    <EntityLink href={record.client_id ? `/clients/${record.client_id}/` : null}>{record.client_name || record.customer_name || "-"}</EntityLink>
                  </td>
                  <td data-label="Received From" className="px-4 py-4 text-zinc-300">{record.received_from || "-"}</td>
                  <td data-label="Return Date" className="px-4 py-4 text-zinc-300">{formatDate(record.return_date)}</td>
                  <td data-label="Units" className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td data-label="Resolution" className="px-4 py-4">
                    <Status status={clientReturnResolutionLabel(record.resolution)} statusClass={record.resolution} />
                  </td>
                  <td data-label="Status" className="px-4 py-4">
                    <Status status={clientReturnStatusLabel(record)} statusClass={clientReturnStatusClass(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="7">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No client returns yet."
                    description="Create Client Return records sold stock that came back without changing the original delivery."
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
