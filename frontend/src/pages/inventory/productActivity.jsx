import { useEffect, useState } from "react";
import { ChevronRight } from "../../constants/icons";
import { Button } from "../../components/ui";
import { formatCount, formatDate } from "../../utils/formatters";
import { Status, PanelHeader } from "../../components/common/display";
import { SelectInput } from "../../components/common/forms";
import { EntityLink, RecordNumberLink, ClickableRow, PartyLink } from "../../components/common/links";
import { unitProductHref } from "../../components/stock/genericUnits";
import { receivingStatus, deliveryStatusLabel, deliveryStatusClass } from "../../utils/recordStatus";

// One kind of record for one product, for the product page's tab and its count.
// `count` is "-" until the records are known (loading, no access or an error).
export function useProductRecords(endpoint, productId) {
  const [state, setState] = useState({ records: [], loading: true, denied: false, error: "" });

  useEffect(() => {
    const controller = new AbortController();
    const done = (next) => setState({ records: [], loading: false, denied: false, error: "", ...next });

    async function load() {
      try {
        const response = await fetch(`${endpoint}?${new URLSearchParams({ product: productId })}`, {
          signal: controller.signal
        });
        if (response.status === 401 || response.status === 403) return done({ denied: true });
        if (!response.ok) throw new Error("Could not load these records.");
        done({ records: await response.json() });
      } catch (loadError) {
        if (loadError.name !== "AbortError") done({ error: loadError.message });
      }
    }

    load();
    return () => controller.abort();
  }, [endpoint, productId]);

  return { ...state, count: state.loading || state.denied || state.error ? "-" : state.records.length };
}

const PRODUCT_RECORD_TABS = {
  receiving: {
    label: "Receiving records for this product",
    path: "/operations/receiving/",
    numberKey: "receiving_number",
    dateKey: "received_date",
    headings: ["Receiving", "Received", "Supplier"],
    party: (record) =>
      record.supplier_name ? (
        <EntityLink href={record.supplier ? `/suppliers/${record.supplier}/` : null}>{record.supplier_name}</EntityLink>
      ) : "Manual source",
    quantity: (items) => items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    status: receivingStatus,
    denied: "Receiving records require receiving record access.",
    empty: "No receiving record includes this product yet."
  },
  deliveries: {
    label: "Delivery records for this product",
    path: "/operations/deliveries/",
    numberKey: "delivery_number",
    dateKey: "delivery_date",
    headings: ["Delivery", "Delivery Date", "Client"],
    party: (record) => (
      <EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name || record.customer_name || "-"}</EntityLink>
    ),
    quantity: (items) => items.length,
    status: (record) => ({ status: deliveryStatusLabel(record), statusClass: deliveryStatusClass(record) }),
    denied: "Delivery records require delivery record access.",
    empty: "No delivery record includes this product yet."
  }
};

// The records that carry this product, with this product's quantity on each. A
// cancelled record's lines are inactive but still counted: its status says so.
export function ProductRecordsPanel({ kind, productId, state }) {
  const tab = PRODUCT_RECORD_TABS[kind];
  const message = state.loading ? "Loading records..." : state.denied ? tab.denied : state.error || (state.records.length ? "" : tab.empty);

  return (
    <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel" aria-label={tab.label}>
      {message ? (
        <p className="px-4 py-5 text-sm text-zinc-400">{message}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                {tab.headings.map((heading) => (
                  <th key={heading} className="px-4 py-3 font-medium">{heading}</th>
                ))}
                <th className="px-4 py-3 font-medium">Quantity</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {state.records.map((record) => (
                <ClickableRow key={record.id} href={`${tab.path}${record.id}/`} className="border-t border-nexus-line hover:bg-nexus-panel2">
                  <td className="whitespace-nowrap px-4 py-4">
                    <RecordNumberLink href={`${tab.path}${record.id}/`}>{record[tab.numberKey]}</RecordNumberLink>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-zinc-300">{formatDate(record[tab.dateKey])}</td>
                  <td className="px-4 py-4 font-semibold text-white">{tab.party(record)}</td>
                  <td className="px-4 py-4 font-bold text-white">
                    {formatCount(tab.quantity((record.items || []).filter((item) => item.product === productId)))}
                  </td>
                  <td className="px-4 py-4">
                    <Status {...tab.status(record)} />
                  </td>
                </ClickableRow>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// A unit in the journey pick list. Generic units share the words "No serial", so
// the product, where the unit is and its id tell them apart.
function journeyUnitLabel(unit) {
  if (!unit.serial_is_generated) return unit.serial_number;
  const where = unit.location?.text || unit.status_label || unit.status;
  return ["No serial", unit.product_name, where, `#${unit.id}`].filter(Boolean).join(" · ");
}

// One unit's life as a chain: Sold to <client> -> Returned (RET-..) ->
// Repair (RPR-.., vendor) -> Returned to <client> (DLV-..). Built server-side
// from the unit's stock movements and the records they link to.
export function UnitJourneyPanel({ data, units, accessDenied }) {
  const [unitId, setUnitId] = useState("");
  const [steps, setSteps] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!unitId && units.length) setUnitId(String(units[0].id));
  }, [units, unitId]);

  useEffect(() => {
    if (!unitId || accessDenied) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch(`${data.api.productUnitDetail.replace("{id}", unitId)}journey/`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load the unit journey.");
        return response.json();
      })
      .then(setSteps)
      .catch((loadError) => {
        if (loadError.name !== "AbortError") setError(loadError.message);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [data.api.productUnitDetail, unitId, accessDenied]);

  if (accessDenied || !units.length) return null;

  return (
    <section className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel p-4" aria-label="Unit Journey">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h2 className="bim-section-title">Unit Journey</h2>
        <div className="w-full md:w-96">
          <SelectInput
            value={unitId}
            onChange={setUnitId}
            options={units.map((unit) => [String(unit.id), journeyUnitLabel(unit)])}
            placeholder="Select a unit"
          />
        </div>
      </div>
      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      {loading ? <p className="mt-3 text-sm text-zinc-500">Loading journey...</p> : null}
      {!loading && !error && !steps.length ? <p className="mt-3 text-sm text-zinc-500">No history recorded for this unit yet.</p> : null}
      {steps.length ? (
        <ol className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-3">
          {steps.map((step, index) => (
            <li key={`${step.movement_type}-${index}`} className="flex items-center gap-2">
              {index > 0 ? <ChevronRight className="h-4 w-4 shrink-0 text-zinc-600" /> : null}
              <span className="rounded-md border border-nexus-line bg-nexus-panel2 px-3 py-2 text-sm">
                {step.href ? (
                  <a href={step.href} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                    {step.label}
                  </a>
                ) : (
                  <span className="font-semibold text-zinc-200">{step.label}</span>
                )}
                <span className="mt-0.5 block text-xs text-zinc-500">{formatDate(step.date)}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

const MOVEMENT_RECORD_LINKS = [
  ["receiving_record", "receiving_number", "/operations/receiving/"],
  ["delivery_record", "delivery_number", "/operations/deliveries/"],
  ["reservation_record", "reservation_number", "/operations/reservations/"],
  ["issue_record", "issue_number", "/operations/issues/"],
  ["repair_record", "repair_number", "/operations/repairs/"],
  ["client_return_record", "client_return_number", "/operations/client-returns/"],
  ["removal_record", "removal_number", "/operations/removals/"]
];

// A movement's reference: one link per record it belongs to, else its own text.
function MovementReference({ movement }) {
  const records = MOVEMENT_RECORD_LINKS.filter(([idKey, numberKey]) => movement[idKey] && movement[numberKey]);
  if (!records.length) return <>{movement.reference || "-"}</>;
  return (
    <>
      {records.map(([idKey, numberKey, path], index) => (
        <span key={idKey}>
          {index ? ", " : ""}
          <EntityLink href={`${path}${movement[idKey]}/`} className="font-mono text-xs">{movement[numberKey]}</EntityLink>
        </span>
      ))}
    </>
  );
}

export const MOVEMENTS_PAGE_SIZE = 50;

export function ProductMovementHistory({ movements, total = movements.length, loadingMore = false, onLoadMore, accessDenied, limit = 10 }) {
  const visibleMovements = movements.slice(0, limit);

  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel" aria-label="Movement History">
      <PanelHeader title="Movement History" badge={`${formatCount(total)} events`} />
      {accessDenied ? (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          Movement history requires stock movement access.
        </p>
      ) : visibleMovements.length ? (
        <>
          <div className="overflow-x-auto border-t border-nexus-line">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-zinc-800/80 text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Serial</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Who</th>
                  <th className="px-4 py-3 font-medium">Reference</th>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody>
                {visibleMovements.map((movement) => (
                  <tr key={movement.id} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                    <td className="px-4 py-3 text-zinc-400">{formatDate(movement.movement_date || movement.crdate)}</td>
                    <td className="px-4 py-3 font-semibold text-white">{movement.movement_type_label || movement.movement_type}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">
                      {movement.serial_number ? (
                        <a href={unitProductHref({ product: movement.product, serial_number: movement.serial_number })} className="hover:text-[var(--bim-orange-hover)]">
                          {movement.serial_is_generated ? "No serial" : movement.serial_number}
                        </a>
                      ) : "-"}
                      {movement.serial_is_generated ? (
                        <span className="mt-1 block font-sans text-zinc-400">{movement.product_name}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-zinc-400">
                      {movement.from_status || "-"} {movement.to_status ? "->" : ""} {movement.to_status || ""}
                    </td>
                    <td className="px-4 py-3 text-zinc-300"><PartyLink party={movement.party} /></td>
                    <td className="px-4 py-3 text-zinc-400"><MovementReference movement={movement} /></td>
                    <td className="px-4 py-3 text-zinc-400">{movement.performed_by_name || "-"}</td>
                    <td className="px-4 py-3 text-zinc-400">{movement.notes || movement.reason || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {total > visibleMovements.length ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-nexus-line px-4 py-3 text-xs text-zinc-500">
              <span>
                Showing {formatCount(visibleMovements.length)} of {formatCount(total)} movement events.
              </span>
              {onLoadMore ? (
                <Button type="button" variant="outline" onClick={onLoadMore} disabled={loadingMore}>
                  {loadingMore ? "Loading..." : "Load more"}
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No stock movements are recorded for this product yet.
        </p>
      )}
    </section>
  );
}
