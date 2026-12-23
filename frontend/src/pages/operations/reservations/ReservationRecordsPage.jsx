import { useEffect, useState } from "react";
import { Plus } from "../../../constants/icons";
import { Button, EmptyState, SearchBar } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { TableMessage, Status } from "../../../components/common/display";
import { RecordNumberLink, ClickableRow, PartyLink } from "../../../components/common/links";
import { KpiGrid } from "../../../components/dashboard/KpiGrid";
import { Shell } from "../../../components/layout/Shell";
import { reservationStatusLabel, reservationStatusClass } from "../../../utils/recordStatus";

export function ReservationRecordsPage({ data }) {
  const canCreateReservation = Boolean(data.permissions?.canCreateReservation);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadReservations() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.reservations}?${params.toString()}`
          : data.api.reservations;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load reservation records.");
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

    loadReservations();
    return () => controller.abort();
  }, [data.api.reservations, query]);

  const activeCount = records.filter((record) => record.status === "active").length;
  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const latestRecord = records[0];
  const reservationKpis = [
    {
      label: "Reservations",
      value: formatCount(records.length),
      detail: "operational hold records",
      icon: "clock-3",
      tone: "warning"
    },
    {
      label: "Active Holds",
      value: formatCount(activeCount),
      detail: "not yet released",
      icon: "box",
      tone: "orange"
    },
    {
      label: "Reserved Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Latest Reservation",
      value: latestRecord ? formatDate(latestRecord.reserved_at) : "-",
      detail: latestRecord?.reservation_number || "no reservations yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Reservation Records</h1>
          <p className="bim-page-description">Hold available stock for upcoming work without delivering it.</p>
        </div>
        {canCreateReservation ? (
          <Button as="a" href={data.routes.createReservation} variant="primary">
            <Plus className="h-4 w-4" />
            Create Reservation
          </Button>
        ) : null}
      </header>

      <KpiGrid items={reservationKpis} />

      <section className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search reservation number, reserved for, reason, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <ReservationRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

export function ReservationRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="bim-stack min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Reservation</th>
              <th className="px-4 py-3 font-medium">Reserved For</th>
              <th className="px-4 py-3 font-medium">Reserved Date</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading reservation records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/reservations/${record.id}/`} className="border-t border-nexus-line hover:bg-nexus-panel2">
                  <td data-label="Reservation" className="px-4 py-4">
                    <RecordNumberLink href={`/operations/reservations/${record.id}/`}>
                      {record.reservation_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Reserved by {record.reserved_by_name || "-"}</p>
                  </td>
                  <td data-label="Reserved For" className="px-4 py-4 font-semibold text-white">
                    <PartyLink party={record.reserved_for_party} />
                  </td>
                  <td data-label="Reserved Date" className="px-4 py-4 text-zinc-300">{formatDate(record.reserved_at)}</td>
                  <td data-label="Reason" className="px-4 py-4 text-zinc-300">{record.reason || "-"}</td>
                  <td data-label="Units" className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td data-label="Status" className="px-4 py-4">
                    <Status status={reservationStatusLabel(record)} statusClass={reservationStatusClass(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No reservation records yet."
                    description="Create Reservation will hold available stock without delivering it."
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
