import { useEffect, useState } from "react";
import { Plus } from "../../../constants/icons";
import { Button, EmptyState, SearchBar } from "../../../components/ui";
import { formatCount, formatDate, todayLocal } from "../../../utils/formatters";
import { TableMessage } from "../../../components/common/display";
import { RecordNumberLink, ClickableRow } from "../../../components/common/links";
import { KpiGrid } from "../../../components/dashboard/KpiGrid";
import { Shell } from "../../../components/layout/Shell";

export function RemovalRecordsPage({ data }) {
  const canCreateRemoval = Boolean(data.permissions?.canCreateRemoval);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRemovals() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.removals}?${params.toString()}`
          : data.api.removals;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load removal records.");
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

    loadRemovals();
    return () => controller.abort();
  }, [data.api.removals, query]);

  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const currentMonth = todayLocal().slice(0, 7);
  const thisMonthCount = records.filter(
    (record) => (record.removal_date || "").slice(0, 7) === currentMonth
  ).length;
  const latestRecord = records[0];
  const removalKpis = [
    {
      label: "Removal Records",
      value: formatCount(records.length),
      detail: "permanent removals",
      icon: "package-x",
      tone: records.length > 0 ? "danger" : "neutral"
    },
    {
      label: "Removed Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "This Month",
      value: formatCount(thisMonthCount),
      detail: "removed so far this month",
      icon: "clock-3",
      tone: thisMonthCount > 0 ? "warning" : "neutral"
    },
    {
      label: "Latest Removal",
      value: latestRecord ? formatDate(latestRecord.removal_date) : "-",
      detail: latestRecord?.removal_number || "no removals yet",
      icon: "shield-alert",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Removal Records</h1>
          <p className="bim-page-description">Track units permanently removed from inventory for damage, loss, theft, or write-off.</p>
        </div>
        {canCreateRemoval ? (
          <Button as="a" href={data.routes.createRemoval} variant="primary">
            <Plus className="h-4 w-4" />
            Remove Unit
          </Button>
        ) : null}
      </header>

      <KpiGrid items={removalKpis} />

      <section className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search removal number, reason, notes, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <RemovalRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function RemovalRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="bim-stack min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Removal</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Removal Date</th>
              <th className="px-4 py-3 font-medium">Units</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading removal records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/removals/${record.id}/`} className="border-t border-nexus-line hover:bg-nexus-panel2">
                  <td data-label="Removal" className="px-4 py-4">
                    <RecordNumberLink href={`/operations/removals/${record.id}/`}>
                      {record.removal_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Removed by {record.removed_by_name || "-"}</p>
                  </td>
                  <td data-label="Reason" className="px-4 py-4 font-semibold text-white">{record.reason_label || "-"}</td>
                  <td data-label="Removal Date" className="px-4 py-4 text-zinc-300">{formatDate(record.removal_date)}</td>
                  <td data-label="Units" className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="4">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No removal records yet."
                    description="Remove Unit permanently takes a unit out of inventory for damage, loss, theft, or write-off."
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
