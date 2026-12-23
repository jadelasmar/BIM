import { useEffect, useState } from "react";
import { Plus } from "../../../constants/icons";
import { Button, EmptyState, SearchBar } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { TableMessage, Status } from "../../../components/common/display";
import { RecordNumberLink, ClickableRow, PartyLink } from "../../../components/common/links";
import { KpiGrid } from "../../../components/dashboard/KpiGrid";
import { Shell } from "../../../components/layout/Shell";
import { isTemporaryAssignment, issueStatusLabel } from "../../../utils/recordStatus";

export function IssueRecordsPage({ data }) {
  const canCreateIssue = Boolean(data.permissions?.canCreateIssue);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadIssues() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.issues}?${params.toString()}`
          : data.api.issues;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load assignment records.");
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

    loadIssues();
    return () => controller.abort();
  }, [data.api.issues, query]);

  const temporaryCount = records.filter(isTemporaryAssignment).length;
  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const latestRecord = records[0];
  const issueKpis = [
    {
      label: "Assignments",
      value: formatCount(records.length),
      detail: "assignment records",
      icon: "user-check",
      tone: "indigo"
    },
    {
      label: "Temporary Assignments",
      value: formatCount(temporaryCount),
      detail: "dated, not yet returned",
      icon: "box",
      tone: "warning"
    },
    {
      label: "Assigned Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Latest Assignment",
      value: latestRecord ? formatDate(latestRecord.issue_date) : "-",
      detail: latestRecord?.issue_number || "no assignments yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Assignments</h1>
          <p className="bim-page-description">Stock assigned to employees. Assignments with an expected return date are temporary.</p>
        </div>
        {canCreateIssue ? (
          <Button as="a" href={data.routes.createIssue} variant="primary">
            <Plus className="h-4 w-4" />
            Create Assignment
          </Button>
        ) : null}
      </header>

      <KpiGrid items={issueKpis} />

      <section className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search assignment number, assigned to, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <IssueRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

export function IssueRecordsTable({
  records,
  loading,
  error,
  emptyTitle = "No assignment records yet.",
  emptyDescription = "Create Assignment will assign available stock to an employee without delivering it."
}) {
  return (
    <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="bim-stack min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Assignment</th>
              <th className="px-4 py-3 font-medium">Assigned To</th>
              <th className="px-4 py-3 font-medium">Assignment Date</th>
              <th className="px-4 py-3 font-medium">Expected Return</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading assignment records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/issues/${record.id}/`} className="border-t border-nexus-line hover:bg-nexus-panel2">
                  <td data-label="Assignment" className="px-4 py-4">
                    <RecordNumberLink href={`/operations/issues/${record.id}/`}>
                      {record.issue_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Assigned by {record.issued_by_name || "-"}</p>
                  </td>
                  <td data-label="Assigned To" className="px-4 py-4 font-semibold text-white">
                    <PartyLink party={record.assigned_to_party} />
                  </td>
                  <td data-label="Assignment Date" className="px-4 py-4 text-zinc-300">{formatDate(record.issue_date)}</td>
                  <td data-label="Expected Return" className="px-4 py-4 text-zinc-300">{formatDate(record.expected_return_date)}</td>
                  <td data-label="Units" className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td data-label="Status" className="px-4 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Status status={issueStatusLabel(record)} statusClass={record.status} />
                      {record.is_overdue ? <Status status="Overdue" statusClass="overdue" /> : null}
                    </div>
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title={emptyTitle}
                    description={emptyDescription}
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
