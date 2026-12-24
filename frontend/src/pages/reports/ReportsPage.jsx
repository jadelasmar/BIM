import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Printer } from "../../constants/icons";
import Icon from "../../components/common/Icon";
import { Field } from "../../components/common/forms";
import { TableMessage } from "../../components/common/display";
import { EntityLink } from "../../components/common/links";
import { ClientPicker } from "../../components/party/ClientPicker";
import { usePartyLookups } from "../../components/party/partyPickers";
import { Shell } from "../../components/layout/Shell";
import { Button, Card, DateInput, EmptyState, useToast } from "../../components/ui";
import { useUpgradeResource } from "../../hooks/useUpgradeResource";
import logoPrimary from "../../assets/brand/logo-primary.svg";
import { copyText } from "../../utils/clipboard";
import { downloadCsv } from "../../utils/csv";
import { formatCount, formatDate, todayLocal } from "../../utils/formatters";

// One entry per report: the server answers `rows`, the columns say how to show
// them. `link` turns a cell into a link to the record it counts.
const REPORTS = {
  "low-stock": {
    title: "Low stock",
    description: "Products and groups that are out of stock or at or below their alert level, the ones to reorder.",
    permission: "canViewStockUnits",
    dated: false,
    empty: "Nothing is low or out of stock.",
    columns: [
      { key: "name", label: "Product", link: (row) => `/inventory/products/${row.id}/` },
      { key: "category", label: "Category" },
      { key: "state", label: "State" },
      { key: "available", label: "Available", number: true },
      { key: "alert_level", label: "Alert level", number: true }
    ]
  },
  "held-out": {
    title: "Issued and reserved",
    description: "Units out of the building right now, longest first. A reservation or issue that is weeks old is often forgotten.",
    permission: "canViewHeldOut",
    dated: false,
    empty: "Nothing is issued or reserved.",
    columns: [
      { key: "kind", label: "Type" },
      { key: "number", label: "Record", link: (row) => row.href },
      { key: "holder", label: "Held by" },
      { key: "since", label: "Since", date: true },
      { key: "days", label: "Days", number: true },
      { key: "due", label: "Due back", date: true },
      { key: "units", label: "Units", number: true }
    ]
  },
  repairs: {
    title: "Open repairs",
    description: "Repairs not resolved yet, longest away first.",
    permission: "canViewRepairs",
    dated: false,
    empty: "No repairs are open.",
    columns: [
      { key: "number", label: "Record", link: (row) => row.href },
      { key: "vendor", label: "Supplier" },
      { key: "reason", label: "Reason" },
      { key: "since", label: "Sent", date: true },
      { key: "days", label: "Days away", number: true },
      { key: "units", label: "Units", number: true }
    ]
  },
  orders: {
    title: "Orders pipeline",
    description: "Open client requests by stage, the ones waiting longest in their stage first. Overdue means ordered and past the expected date.",
    permission: "canViewClientRequest",
    dated: false,
    empty: "No client request is open.",
    columns: [
      { key: "stage", label: "Stage" },
      { key: "number", label: "Request", link: (row) => row.href },
      { key: "client_name", label: "Client" },
      { key: "supplier", label: "Supplier" },
      { key: "po_number", label: "PO" },
      { key: "products", label: "Products", number: true },
      { key: "days_in_stage", label: "Days in stage", number: true },
      { key: "days_open", label: "Days open", number: true },
      { key: "expected", label: "Expected", date: true },
      { key: "overdue", label: "Overdue", yesNo: true }
    ]
  },
  "client-history": {
    title: "Client history",
    description: "Every unit delivered to one client, newest first, and where each unit is now.",
    permission: "canViewClientHistory",
    dated: false,
    needsClient: true,
    empty: "Nothing was delivered to this client.",
    columns: [
      { key: "date", label: "Date", date: true },
      { key: "delivery", label: "Delivery", link: (row) => row.href },
      { key: "invoice", label: "Invoice" },
      { key: "product", label: "Product" },
      { key: "serial", label: "Serial", mono: true },
      { key: "now", label: "Now" }
    ]
  },
  stock: {
    title: "Stock on hand",
    description: "Units we hold now, by status. Sold, removed and inactive units are not counted.",
    permission: "canViewStockUnits",
    dated: false,
    empty: "No stock on hand.",
    columns: [
      { key: "product", label: "Product", link: (row) => `/inventory/products/${row.id}/` },
      { key: "sku", label: "SKU", mono: true },
      { key: "brand", label: "Brand" },
      { key: "available", label: "Available", number: true },
      { key: "reserved", label: "Reserved", number: true },
      { key: "issued", label: "Issued", number: true },
      { key: "repair", label: "Repair", number: true },
      { key: "total", label: "Total", number: true }
    ]
  },
  movements: {
    title: "Movements",
    description: "Everything that happened to units in the dates, counted by kind.",
    permission: "canViewMovementHistory",
    dated: true,
    empty: "No movements in these dates.",
    columns: [
      { key: "label", label: "What happened" },
      { key: "movements", label: "Movements", number: true },
      { key: "units", label: "Units", number: true }
    ]
  },
  receiving: {
    title: "Receiving by supplier",
    description: "Recorded receivings in the dates, per supplier, with how many units arrived.",
    permission: "canViewReceiving",
    dated: true,
    empty: "Nothing was received in these dates.",
    columns: [
      { key: "supplier_name", label: "Supplier", link: (row) => (row.supplier ? `/suppliers/${row.supplier}/` : null) },
      { key: "receivings", label: "Receivings", number: true },
      { key: "units", label: "Units", number: true }
    ]
  },
  deliveries: {
    title: "Deliveries by client",
    description: "Completed deliveries in the dates, per client.",
    permission: "canViewDeliveries",
    dated: true,
    empty: "No deliveries in these dates.",
    columns: [
      { key: "client_name", label: "Client", link: (row) => (row.client ? `/clients/${row.client}/` : null) },
      { key: "deliveries", label: "Deliveries", number: true },
      { key: "units", label: "Units", number: true }
    ]
  }
};

function readParams() {
  const params = new URLSearchParams(window.location.search);
  return { kind: params.get("report") || "", from: params.get("from") || "", to: params.get("to") || "", client: params.get("client") || "" };
}

function writeParams(kind, from, to, client) {
  const params = new URLSearchParams();
  params.set("report", kind);
  if (REPORTS[kind]?.dated) {
    if (from) params.set("from", from);
    if (to) params.set("to", to);
  }
  if (REPORTS[kind]?.needsClient && client) params.set("client", client);
  window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
}

function rangeText(report, definition) {
  if (definition.needsClient) return report.client_name;
  return definition.dated ? `${formatDate(report.from)} to ${formatDate(report.to)}` : `As of ${formatDate(todayLocal())}`;
}

function reportText(report, definition) {
  const lines = [`${definition.title}, ${rangeText(report, definition)}`];
  report.rows.forEach((row) => lines.push(definition.columns.map((column) => `${column.label}: ${cellText(row, column)}`).join(" | ")));
  return lines.join("\n");
}

function cellText(row, column) {
  const value = row[column.key];
  if (value === "" || value === null || value === undefined) return "-";
  if (column.yesNo) return value ? "Yes" : "No";
  return column.date ? formatDate(value) : value;
}

function ReportSheet({ report, definition, onClose }) {
  useEffect(() => {
    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="print-portal" role="dialog" aria-modal="true" aria-label="Print preview">
      <div className="print-toolbar">
        <button type="button" className="print-toolbar-primary" onClick={() => window.print()}>
          Print
        </button>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="print-stage">
        <article className="print-sheet" aria-label={definition.title}>
          <header className="print-note-header">
            <img src={logoPrimary} alt="BIMPOS" className="print-note-logo" />
            <div className="print-note-heading">
              <h1>{definition.title}</h1>
              <p className="print-note-number">{rangeText(report, definition)}</p>
              <p>Printed: {formatDate(todayLocal())}</p>
            </div>
          </header>
          <table className="print-note-table">
            <caption>{formatCount(report.rows.length)} rows</caption>
            <thead>
              <tr>
                {definition.columns.map((column) => (
                  <th key={column.key}>{column.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row, index) => (
                <tr key={index}>
                  {definition.columns.map((column) => (
                    <td key={column.key}>{cellText(row, column)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <footer className="print-note-footer">Built for BIMPOS</footer>
        </article>
      </div>
    </div>,
    document.body
  );
}

function ReportView({ data, kind, from, to, client, onRange, clientPicker }) {
  const definition = REPORTS[kind];
  const { showSuccess, showError } = useToast();
  const [printing, setPrinting] = useState(false);
  const reversed = Boolean(definition.dated && from && to && from > to);
  const params = new URLSearchParams();
  if (definition.dated && from) params.set("from", from);
  if (definition.dated && to) params.set("to", to);
  if (definition.needsClient && client) params.set("client", client);
  const waitingForClient = definition.needsClient && !client;
  const url = reversed || waitingForClient ? "" : `${data.api.reports.replace("{kind}", kind)}${params.toString() ? `?${params}` : ""}`;
  const { value: report, loading, error } = useUpgradeResource(url, `Could not load the ${definition.title} report.`);
  const shown = reversed ? null : report;
  const columnCount = definition.columns.length;

  async function copyReport() {
    try {
      await copyText(reportText(shown, definition));
      showSuccess("Report copied.");
    } catch {
      showError("Could not copy the report.");
    }
  }

  return (
    <section className="mt-4" aria-label={definition.title}>
      <p className="mb-3 text-sm text-zinc-400">{definition.description}</p>
      {clientPicker ? <div className="mb-3 max-w-md">{clientPicker}</div> : null}
      <div className="mb-3 flex flex-col gap-3 rounded-panel border border-nexus-line bg-nexus-panel p-3 lg:flex-row lg:items-end lg:justify-between">
        {definition.dated ? (
          <div className="grid gap-3 sm:grid-cols-[repeat(2,minmax(0,11rem))_auto] sm:items-end">
            <Field label="From">
              <DateInput value={from || shown?.from || ""} max={to || undefined} onChange={(value) => onRange(value, to || shown?.to || "")} />
            </Field>
            <Field label="To">
              <DateInput value={to || shown?.to || ""} min={from || undefined} onChange={(value) => onRange(from || shown?.from || "", value)} />
            </Field>
            <Button type="button" variant="ghost" disabled={!from && !to} onClick={() => onRange("", "")}>
              This month
            </Button>
          </div>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!shown} onClick={copyReport}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy as text
          </Button>
          <Button type="button" variant="outline" disabled={!shown} onClick={() => setPrinting(true)}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!shown}
            onClick={() =>
              downloadCsv(
                `${kind}-${definition.dated ? `${shown.from}-to-${shown.to}` : definition.needsClient ? client : todayLocal()}.csv`,
                definition.columns.map((column) => column.label),
                shown.rows.map((row) => definition.columns.map((column) => (column.yesNo ? (row[column.key] ? "Yes" : "No") : row[column.key])))
              )
            }
          >
            <Icon name="download" className="h-4 w-4" />
            Download CSV
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
        <div className="overflow-x-auto">
          <table className="bim-stack min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                {definition.columns.map((column) => (
                  <th key={column.key} className={`px-4 py-3 font-medium ${column.number ? "text-right" : ""}`}>
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reversed ? (
                <TableMessage message="The From date must be on or before the To date." />
              ) : error ? (
                <TableMessage message={error} />
              ) : !shown ? (
                <TableMessage message={waitingForClient ? "Choose a client above." : loading ? `Loading ${definition.title}...` : ""} />
              ) : !shown.rows.length ? (
                <tr>
                  <td colSpan={columnCount}>
                    <EmptyState title={definition.empty} />
                  </td>
                </tr>
              ) : (
                shown.rows.map((row, index) => (
                  <tr key={index} className="border-t border-nexus-line hover:bg-nexus-panel2">
                    {definition.columns.map((column) => {
                      const href = column.link ? column.link(row) : null;
                      return (
                        <td
                          key={column.key}
                          data-label={column.label}
                          className={`px-4 py-3 ${column.number ? "text-right tabular-nums text-zinc-200" : "text-zinc-300"} ${column.mono ? "font-mono" : ""} ${column.link ? "font-semibold text-white" : ""}`}
                        >
                          {column.link ? <EntityLink href={href}>{cellText(row, column)}</EntityLink> : cellText(row, column)}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      {printing && shown ? <ReportSheet report={shown} definition={definition} onClose={() => setPrinting(false)} /> : null}
    </section>
  );
}

// Reports: pick one of the reports the user may see; the dated ones take From
// and To (empty means the current month). Every report can be copied as text,
// printed or downloaded as CSV. Counts only, never a price.
export function ReportsPage({ data }) {
  const permissions = data.permissions || {};
  const available = Object.keys(REPORTS).filter((kind) => permissions[REPORTS[kind].permission]);
  const [initial] = useState(readParams);
  const [kind, setKind] = useState(available.includes(initial.kind) ? initial.kind : available[0] || "");
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [client, setClient] = useState(initial.client);
  const lookups = usePartyLookups(data, { clients: true, enabled: Boolean(REPORTS[kind]?.needsClient) });

  function changeRange(nextFrom, nextTo) {
    setFrom(nextFrom);
    setTo(nextTo);
    writeParams(kind, nextFrom, nextTo, client);
  }

  function changeClient(nextClient) {
    setClient(nextClient);
    writeParams(kind, from, to, nextClient);
  }

  function changeKind(nextKind) {
    setKind(nextKind);
    writeParams(nextKind, from, to, client);
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Reports</h1>
        <p className="bim-page-description">Stock and activity as numbers you can copy, print or open in Excel.</p>
      </header>
      {!kind ? (
        <Card>
          <EmptyState icon="bar-chart-3" title="No reports available" description="Ask an administrator for stock, movement or delivery access." />
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Reports">
            {available.map((key) => (
              <Button key={key} type="button" role="tab" aria-selected={key === kind} variant={key === kind ? "primary" : "outline"} onClick={() => changeKind(key)}>
                {REPORTS[key].title}
              </Button>
            ))}
          </div>
          <ReportView
            key={kind}
            data={data}
            kind={kind}
            from={from}
            to={to}
            client={client}
            onRange={changeRange}
            clientPicker={
              REPORTS[kind].needsClient ? (
                <ClientPicker required={false} value={client} onChange={changeClient} options={lookups.clients} />
              ) : null
            }
          />
        </>
      )}
    </Shell>
  );
}
