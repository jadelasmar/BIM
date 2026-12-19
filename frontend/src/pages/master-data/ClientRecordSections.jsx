import { useEffect, useState } from "react";
import { PanelHeader, Status } from "../../components/common/display";
import { ClickableRow, RecordNumberLink } from "../../components/common/links";
import { formatCount, formatDate } from "../../utils/formatters";
import {
  clientReturnStatusClass,
  clientReturnStatusLabel,
  deliveryStatusClass,
  deliveryStatusLabel,
  repairStatusLabel,
  reservationStatusClass,
  reservationStatusLabel
} from "../../utils/recordStatus";

// The client's stock records, every status included. A closed client keeps all
// of them. Client requests and upgrades have their own sections.
const CLIENT_RECORDS = [
  {
    title: "Reservations",
    apiKey: "reservations",
    path: "/operations/reservations/",
    numberKey: "reservation_number",
    dateKey: "reserved_at",
    status: (record) => ({ status: reservationStatusLabel(record), statusClass: reservationStatusClass(record) })
  },
  {
    title: "Deliveries",
    apiKey: "deliveries",
    path: "/operations/deliveries/",
    numberKey: "delivery_number",
    dateKey: "delivery_date",
    status: (record) => ({ status: deliveryStatusLabel(record), statusClass: deliveryStatusClass(record) })
  },
  {
    title: "Client Returns",
    apiKey: "clientReturns",
    path: "/operations/client-returns/",
    numberKey: "return_number",
    dateKey: "return_date",
    status: (record) => ({ status: clientReturnStatusLabel(record), statusClass: clientReturnStatusClass(record) })
  },
  {
    title: "Repairs",
    apiKey: "repairs",
    path: "/operations/repairs/",
    numberKey: "repair_number",
    dateKey: "repair_date",
    status: (record) => ({
      status: repairStatusLabel(record),
      statusClass: record.status === "resolved" ? record.resolution || "available" : "repair"
    })
  }
];

function ClientRecordSection({ endpoint, clientId, section }) {
  const [state, setState] = useState({ loading: true, records: [], error: "", denied: false });

  useEffect(() => {
    const controller = new AbortController();
    const done = (next) => setState({ loading: false, records: [], error: "", denied: false, ...next });

    async function load() {
      try {
        const response = await fetch(`${endpoint}?client=${clientId}`, { signal: controller.signal });
        if (response.status === 403) return done({ denied: true });
        if (!response.ok) throw new Error(`Could not load ${section.title.toLowerCase()}.`);
        done({ records: await response.json() });
      } catch (loadError) {
        if (loadError.name !== "AbortError") done({ error: loadError.message });
      }
    }

    load();
    return () => controller.abort();
  }, [endpoint, clientId, section.title]);

  // A user without that record's view permission does not get the section.
  if (state.denied) return null;
  const message = state.loading
    ? "Loading..."
    : state.error || (state.records.length ? "" : `No ${section.title.toLowerCase()} for this client.`);

  return (
    <section className="mt-5 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel" aria-label={section.title}>
      <PanelHeader title={section.title} badge={state.records.length ? formatCount(state.records.length) : null} />
      {message ? (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">{message}</p>
      ) : (
        <div className="max-h-96 overflow-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Record</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Lines</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {state.records.map((record) => {
                const href = `${section.path}${record.id}/`;
                return (
                  <ClickableRow key={record.id} href={href} className="border-t border-nexus-line hover:bg-nexus-panel2">
                    <td className="whitespace-nowrap px-4 py-3">
                      <RecordNumberLink href={href}>{record[section.numberKey]}</RecordNumberLink>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-zinc-300">{formatDate(record[section.dateKey])}</td>
                    <td className="px-4 py-3 text-zinc-300">{formatCount(record.items?.length || 0)}</td>
                    <td className="px-4 py-3">
                      <Status {...section.status(record)} />
                    </td>
                  </ClickableRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function ClientRecordSections({ data, clientId }) {
  return CLIENT_RECORDS.map((section) => (
    <ClientRecordSection key={section.apiKey} endpoint={data.api[section.apiKey]} clientId={clientId} section={section} />
  ));
}
