import { useEffect, useState } from "react";
import { Plus } from "../../../constants/icons";
import { Button, EmptyState, SearchBar } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { TableMessage, Status } from "../../../components/common/display";
import { EntityLink, RecordNumberLink, ClickableRow, partyHref } from "../../../components/common/links";
import { KpiGrid } from "../../../components/dashboard/KpiGrid";
import { Shell } from "../../../components/layout/Shell";
import { repairStatusLabel } from "../../../utils/recordStatus";

export function RepairRecordsPage({ data }) {
  const canCreateRepair = Boolean(data.permissions?.canCreateRepair);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRepairs() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.repairs}?${params.toString()}`
          : data.api.repairs;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load repair records.");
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

    loadRepairs();
    return () => controller.abort();
  }, [data.api.repairs, query]);

  const activeCount = records.filter((record) => record.status === "active").length;
  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const latestRecord = records[0];
  const repairKpis = [
    {
      label: "Repair Records",
      value: formatCount(records.length),
      detail: "repair or testing records",
      icon: "wrench",
      tone: records.length > 0 ? "warning" : "neutral"
    },
    {
      label: "Active Repairs",
      value: formatCount(activeCount),
      detail: "not yet resolved",
      icon: "box",
      tone: activeCount > 0 ? "warning" : "neutral"
    },
    {
      label: "Repair Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Latest Repair",
      value: latestRecord ? formatDate(latestRecord.repair_date) : "-",
      detail: latestRecord?.repair_number || "no repairs yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Repair Records</h1>
          <p className="bim-page-description">Track available stock moved into repair, testing, or diagnosis.</p>
        </div>
        {canCreateRepair ? (
          <Button as="a" href={data.routes.createRepair} variant="primary">
            <Plus className="h-4 w-4" />
            Create Repair
          </Button>
        ) : null}
      </header>

      <KpiGrid items={repairKpis} />

      <section className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search repair number, reason, supplier, client, employee, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <RepairRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

export function RepairRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="bim-stack min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Repair</th>
              <th className="px-4 py-3 font-medium">Supplier</th>
              <th className="px-4 py-3 font-medium">Repair Date</th>
              <th className="px-4 py-3 font-medium">Source</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading repair records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/repairs/${record.id}/`} className="border-t border-nexus-line hover:bg-nexus-panel2">
                  <td data-label="Repair" className="px-4 py-4">
                    <RecordNumberLink href={`/operations/repairs/${record.id}/`}>
                      {record.repair_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Sent by {record.sent_by_name || "-"}</p>
                  </td>
                  <td data-label="Supplier" className="px-4 py-4 font-semibold text-white">
                    {record.vendor ? (
                      <a href={`/suppliers/${record.vendor}/`} className="text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                        {record.vendor_name}
                      </a>
                    ) : record.status === "active" ? (
                      <Status status="No supplier assigned" statusClass="no_vendor" />
                    ) : (
                      "-"
                    )}
                  </td>
                  <td data-label="Repair Date" className="px-4 py-4 text-zinc-300">{formatDate(record.repair_date)}</td>
                  <td data-label="Source" className="px-4 py-4 text-zinc-300">
                    <p>{record.source_label || "-"}</p>
                    {record.source_party ? <p className="mt-1 text-xs text-zinc-500"><EntityLink href={partyHref(record.source_party)} className="font-normal">{record.source_party.name}</EntityLink></p> : null}
                  </td>
                  <td data-label="Reason" className="px-4 py-4 text-zinc-300">{record.repair_reason || "-"}</td>
                  <td data-label="Units" className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td data-label="Status" className="px-4 py-4">
                    <Status status={repairStatusLabel(record)} statusClass={record.status === "resolved" ? record.resolution || "available" : "repair"} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="7">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No repair records yet."
                    description="Create Repair moves active available units into repair without changing delivery, assignment, or reservation records."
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
