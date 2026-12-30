import { useEffect, useState } from "react";
import { Check, Plus, RotateCcw, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { Button, DateInput, SearchBar, useToast } from "../../../components/ui";
import { workflowMeta } from "../../../constants/uiRegistry";
import { formatCount, formatDate, todayLocal } from "../../../utils/formatters";
import { AvailableCount } from "../../../components/common/AvailableCount";
import { Status, PanelHeader } from "../../../components/common/display";
import { Field, TextInput } from "../../../components/common/forms";
import { productHref, EntityLink, RecordNumberLink, ClickableRow } from "../../../components/common/links";
import { usePartyLookups } from "../../../components/party/partyPickers";
import { LineSupplierFields } from "../../../components/common/SupplierOrderBlocks";
import { defaultLineSuppliers, lineSuppliersPayload } from "../../../utils/requestSuppliers";
import {
  findUnitBySerial,
  buildUnitPickerRows,
  UnitPickerResults,
  SelectedUnitsTable
} from "../../../components/stock/unitPickers";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import { CLIENT_REQUEST_STAGES, CLIENT_REQUEST_NEXT_STEPS, ORDERS_BOARD_PATH, readyStageValue } from "../../../utils/clientRequests";
import { ClientMarkers } from "../../../components/common/ClientMarkers";

// The request's journey: where it is, and what each stage recorded.
export function ClientRequestStageTrack({ record }) {
  const position = CLIENT_REQUEST_STAGES.findIndex(([key]) => key === record.status);
  const date = (value) => (value ? formatDate(value) : "");
  const facts = {
    requested: [date(record.request_date)],
    waiting_po: [record.po_sent_date ? `Sent ${date(record.po_sent_date)}` : ""],
    po_approved: [date(record.po_approved_date), record.po_number ? `PO ${record.po_number}` : ""],
    ordered: [
      date(record.order_date),
      ...(record.suppliers || []).map((supplier) => (
        <EntityLink key={supplier.id} href={`/suppliers/${supplier.id}/`}>{supplier.name}</EntityLink>
      )),
      record.expected_date ? `Expected ${date(record.expected_date)}` : ""
    ],
    received: [date(record.received_date), record.received_date && record.filled_from_stock ? "Filled from stock" : ""],
    sent_to_accounting: [date(readyStageValue(record, "accounting_sent_date"))],
    invoiced: [
      date(readyStageValue(record, "invoice_date")),
      readyStageValue(record, "invoice_number") ? `Invoice ${record.invoice_number}` : ""
    ],
    delivered: [date(record.delivered_date)]
  };
  const reached = {
    requested: true,
    waiting_po: Boolean(record.po_sent_date),
    po_approved: Boolean(record.po_approved_date),
    ordered: Boolean(record.order_date),
    received: Boolean(record.received_date),
    sent_to_accounting: Boolean(readyStageValue(record, "accounting_sent_date")),
    invoiced: Boolean(readyStageValue(record, "invoice_number")),
    delivered: Boolean(record.delivered_date)
  };

  return (
    <section className="rounded-panel border border-nexus-line bg-nexus-panel p-4" aria-label="Stages">
      <ol className="grid gap-4 md:grid-cols-4 md:gap-x-2 xl:grid-cols-8">
        {CLIENT_REQUEST_STAGES.map(([key, label], index) => {
          const current = record.status === key;
          const done = reached[key] && !current;
          // Stock on the shelf can take a request past the purchase stages.
          const skipped = !reached[key] && position > index;
          const bar = done || (current && key === "delivered") ? "bg-nexus-green" : current ? "bg-nexus-orange" : "bg-[var(--bim-card-border-neutral)] opacity-30";
          return (
            <li key={key} className="flex min-w-0 gap-3 md:block" aria-current={current ? "step" : undefined}>
              <span className={`block w-1 shrink-0 self-stretch rounded-full md:h-1 md:w-full ${bar}`} aria-hidden="true" />
              <div className="min-w-0 md:mt-2">
                <p className={`flex items-center gap-1.5 text-sm font-semibold ${current ? "text-[var(--bim-orange-text)]" : done ? "text-white" : "text-zinc-400"}`}>
                  {done ? <Check className="h-4 w-4 shrink-0 text-nexus-green" aria-hidden="true" /> : null}
                  {label}
                </p>
                {skipped ? <p className="text-xs text-zinc-400">Skipped</p> : null}
                {reached[key]
                  ? facts[key].filter(Boolean).map((fact, factIndex) => (
                      <p key={factIndex} className="break-words text-xs text-zinc-400">{fact}</p>
                    ))
                  : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// The one thing to do next, with only that stage's fields.
export function ClientRequestNextStep({ data, record, busy, onAdvance }) {
  const step = CLIENT_REQUEST_NEXT_STEPS[record.status];
  const canEdit = Boolean(data.permissions?.canEditClientRequest);
  const [form, setForm] = useState({ date: todayLocal(), poNumber: "", expectedDate: "", invoiceNumber: "" });
  // Each line still to buy has its own supplier: { line id: supplier id }.
  const [lineSuppliers, setLineSuppliers] = useState(() => defaultLineSuppliers(record));
  const toBuy = record.lines.filter((line) => line.outstanding > 0);
  const partyLookups = usePartyLookups(data, { suppliers: true, enabled: canEdit && record.status === "po_approved" });
  const receiveHref = `${data.routes.receiveStock}?request=${record.id}`;
  const activeReservations = (record.reservations || []).filter((reservation) => reservation.status === "active");

  useEffect(() => {
    setForm({ date: todayLocal(), poNumber: "", expectedDate: "", invoiceNumber: "" });
    setLineSuppliers(defaultLineSuppliers(record));
  }, [record.status]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function submit() {
    const payload = { to_stage: step.toStage };
    if (step.toStage === "waiting_po") payload.po_sent_date = form.date || null;
    if (step.toStage === "po_approved") {
      payload.po_approved_date = form.date || null;
      payload.po_number = form.poNumber;
    }
    if (step.toStage === "ordered") {
      payload.order_date = form.date || null;
      payload.line_suppliers = lineSuppliersPayload(toBuy, lineSuppliers, partyLookups.suppliers);
      payload.expected_date = form.expectedDate || null;
    }
    if (step.toStage === "sent_to_accounting") payload.accounting_sent_date = form.date || null;
    if (step.toStage === "invoiced") {
      payload.invoice_number = form.invoiceNumber;
      payload.invoice_date = form.date || null;
    }
    onAdvance(payload);
  }

  const receiveLink =
    data.permissions?.canReceiveFromRequest && ["po_approved", "ordered"].includes(record.status) ? (
      <Button as="a" href={receiveHref} variant={record.status === "ordered" ? "primary" : "outline"} className="w-full justify-center">
        <Icon name={workflowMeta.receive_stock.icon} className="h-4 w-4" />
        Receive Stock for This Request
      </Button>
    ) : null;

  // Delivering is always possible once units are held; it is the next step
  // only once the invoice is recorded.
  const isReady = ["received", "sent_to_accounting", "invoiced"].includes(record.status);
  const deliverButtons =
    isReady && data.permissions?.canCreateDelivery
      ? activeReservations.map((reservation) => (
          <Button
            key={reservation.id}
            as="a"
            href={`/operations/deliveries/new/?reservation=${reservation.id}`}
            variant={record.status === "invoiced" ? "primary" : "outline"}
            className="mt-3 w-full justify-center"
          >
            <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
            Deliver {reservation.reservation_number} ({formatCount(reservation.units)})
          </Button>
        ))
      : null;
  const boardLink = (
    <a href={ORDERS_BOARD_PATH} className="mt-3 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
      Open on the Orders board
    </a>
  );

  if (record.status === "invoiced") {
    return (
      <section className="rounded-panel border border-nexus-line bg-nexus-panel p-4">
        <h2 className="bim-section-title">Deliver to the Client</h2>
        <p className="mt-2 text-sm text-zinc-400">
          Create a delivery from each reservation. The request becomes Delivered when every unit has gone out.
        </p>
        {deliverButtons}
        {boardLink}
      </section>
    );
  }
  if (record.status === "ordered") {
    return (
      <section className="rounded-panel border border-nexus-line bg-nexus-panel p-4">
        <h2 className="bim-section-title">Waiting for the Items</h2>
        <p className="mt-2 mb-4 text-sm text-zinc-400">
          Receive them in Receive Stock. They are reserved for {record.client_name} <ClientMarkers id={record.client} /> automatically.
        </p>
        {receiveLink}
      </section>
    );
  }
  if (!step || !canEdit) return null;

  const dateLabel = {
    waiting_po: "PO Sent Date",
    po_approved: "PO Approved Date",
    ordered: "Order Date",
    sent_to_accounting: "Sent to Accounting Date",
    invoiced: "Invoice Date"
  }[step.toStage];
  return (
    <section className="rounded-panel border border-nexus-line bg-nexus-panel p-4">
      <h2 className="bim-section-title">{step.title}</h2>
      <div className="mt-4 grid gap-4">
        <Field label={dateLabel} required>
          <DateInput value={form.date} onChange={(value) => updateField("date", value)} />
        </Field>
        {step.toStage === "po_approved" ? (
          <Field label="PO Number" required>
            <TextInput value={form.poNumber} onChange={(value) => updateField("poNumber", value)} placeholder="Accounting's purchase order number" />
          </Field>
        ) : null}
        {step.toStage === "ordered" ? (
          <>
            <LineSupplierFields
              lines={toBuy}
              choices={lineSuppliers}
              onChange={(lineId, value) => setLineSuppliers((current) => ({ ...current, [lineId]: value }))}
              suppliers={partyLookups.suppliers}
              setSuppliers={partyLookups.setSuppliers}
            />
            <Field label="Expected Date">
              <DateInput value={form.expectedDate} onChange={(value) => updateField("expectedDate", value)} />
            </Field>
          </>
        ) : null}
        {step.toStage === "invoiced" ? (
          <Field label="Invoice Number" required>
            <TextInput value={form.invoiceNumber} onChange={(value) => updateField("invoiceNumber", value)} placeholder="Accounting's invoice number" />
          </Field>
        ) : null}
        <Button type="button" variant="primary" className="w-full justify-center" loading={busy} onClick={submit}>
          {step.action}
        </Button>
        {receiveLink}
      </div>
      {deliverButtons}
      {isReady ? boardLink : null}
    </section>
  );
}

// Pick available units of one line's product to reserve for the client.
export function ClientRequestReservePanel({ data, line, busy, onCancel, onReserve }) {
  const resource = useUpgradeResource(
    `${data.api.productUnits}?status=available&product=${line.product}`,
    "Could not load available stock units."
  );
  const units = resource.value || [];
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const { showError } = useToast();
  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  // Everything available is listed until a search narrows it.
  const rows = buildUnitPickerRows(units, selectedIds, query, { limit: 50, requireQuery: Boolean(query.trim()) });
  const remaining = line.outstanding - selectedUnits.length;

  function addUnits(newUnits) {
    if (remaining < 1) {
      showError(`${line.product_name} needs only ${line.outstanding}.`);
      return;
    }
    if (newUnits.length > remaining) showError(`Added ${remaining}: ${line.product_name} needs only ${line.outstanding}.`);
    setSelectedUnits((current) => [...current, ...newUnits.slice(0, remaining)]);
    setQuery("");
  }

  return (
    <section className="rounded-lg border border-[var(--bim-orange-focus)] bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="bim-section-title">Reserve from stock: {line.product_name}</h2>
          <p className="bim-page-description">
            Still needed: {formatCount(line.outstanding)}. Selected: {formatCount(selectedUnits.length)}.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>
      <div className="mt-4">
        <SearchBar
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onScan={(code) => {
            const match = findUnitBySerial(units, code);
            if (match && !selectedIds.has(match.id)) addUnits([match]);
            else setQuery(code);
          }}
          placeholder="Search or scan a serial number..."
        />
        {resource.loading ? <p className="mt-3 text-sm text-zinc-400">Loading available units...</p> : null}
        {resource.error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{resource.error}</p> : null}
        <UnitPickerResults
          rows={rows}
          className="mt-2 max-h-80 overflow-y-auto rounded-panel border border-nexus-line bg-nexus-panel"
          onAddGeneric={addUnits}
          renderUnit={(unit) => (
            <button
              key={unit.id}
              onClick={() => addUnits([unit])}
              type="button"
              className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
            >
              <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
              <Plus className="h-4 w-4 text-zinc-500" />
            </button>
          )}
        />
        <SelectedUnitsTable
          units={selectedUnits}
          onRemove={(unitId) => setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId))}
          emptyText="No units selected yet."
        />
        <Button
          type="button"
          variant="primary"
          className="mt-4"
          loading={busy}
          disabled={!selectedUnits.length}
          onClick={() => onReserve({ lines: [{ line: line.id, unit_ids: selectedUnits.map((unit) => unit.id) }] })}
        >
          Reserve {selectedUnits.length ? formatCount(selectedUnits.length) : ""} for the Client
        </Button>
      </div>
    </section>
  );
}

// Units already reserved for this client by hand: a whole reservation counts
// towards the request in one click.
export function ClientReservationsPanel({ reservations, busy, onUse }) {
  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5" aria-label="Already reserved for this client">
      <h2 className="bim-section-title">Already reserved for this client</h2>
      <ul className="mt-3 divide-y divide-nexus-line">
        {reservations.map((reservation) => (
          <li key={reservation.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
            <div>
              <p className="font-mono text-xs text-zinc-400">{reservation.number}</p>
              {reservation.units.map((unit, index) => (
                <p key={index} className="mt-1 text-zinc-200">
                  {unit.product} <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial || "No serial"}</span>
                </p>
              ))}
              {reservation.usable ? null : (
                <p className="mt-1 text-xs text-zinc-500">It holds more than this request needs, so it cannot be used here.</p>
              )}
            </div>
            {reservation.usable ? (
              <Button type="button" variant="outline" loading={busy} onClick={() => onUse(reservation.id)}>
                Use for this request
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ClientRequestLinesTable({ lines, canReserve, onReserve }) {
  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Products" />
      <div className="overflow-x-auto border-t border-nexus-line">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Requested</th>
              <th className="px-4 py-3 font-medium">Available Now</th>
              <th className="px-4 py-3 font-medium">Progress</th>
              {canReserve ? <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id} className="border-t border-nexus-line">
                <td className="px-4 py-4 font-semibold text-white">
                  <EntityLink href={productHref(line.product)}>{line.product_name}</EntityLink>
                  <p className="mt-1 font-mono text-xs text-zinc-400">{line.product_sku}</p>
                </td>
                <td className="px-4 py-4 text-zinc-200">{formatCount(line.quantity)}</td>
                <td className="px-4 py-4"><AvailableCount available={line.available_units} /></td>
                <td className="px-4 py-4 text-zinc-300">{line.progress}</td>
                {canReserve ? (
                  <td className="px-4 py-4 text-right">
                    {line.outstanding > 0 && line.available_units > 0 ? (
                      <Button type="button" variant="outline" className="whitespace-nowrap" onClick={() => onReserve(line.id)}>
                        <Icon name={workflowMeta.create_reservation.icon} className="h-4 w-4" />
                        Reserve from stock
                      </Button>
                    ) : null}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// One kind of record linked to the request. rows is null without permission.
export function ClientRequestLinkedTable({ title, rows, numberKey, path, statusFor, emptyText, action }) {
  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <PanelHeader title={title} />
      {rows?.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Record</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Units</th>
                <th className="px-4 py-3 font-medium">Status</th>
                {action ? <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const href = `${path}${row.id}/`;
                return (
                  <ClickableRow key={row.id} href={href} className="border-t border-nexus-line hover:bg-nexus-panel2">
                    <td className="px-4 py-3"><RecordNumberLink href={href}>{row[numberKey]}</RecordNumberLink></td>
                    <td className="whitespace-nowrap px-4 py-3 text-zinc-300">{formatDate(row.date)}</td>
                    <td className="px-4 py-3 text-zinc-300">{formatCount(row.units)}</td>
                    <td className="px-4 py-3">
                      <Status {...statusFor(row)} />
                    </td>
                    {action ? <td className="px-4 py-3 text-right">{action(row)}</td> : null}
                  </ClickableRow>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-4 text-sm text-zinc-400">
          {rows ? emptyText : "Your role cannot view these records."}
        </p>
      )}
    </section>
  );
}

// Every stage change, edit and linked record, oldest first. Rows saved by one
// action (same person, same moment) read as one entry.
export function ClientRequestTimeline({ data, id, refreshKey }) {
  const { value, error } = useUpgradeResource(
    `${data.api.recordHistory}?type=client_request&id=${id}`,
    "Could not load the timeline.",
    refreshKey
  );
  const events = [];
  for (const change of [...(value || [])].reverse()) {
    const at = new Date(change.changed_at).getTime();
    const last = events[events.length - 1];
    if (last && last.by === change.changed_by_name && at - last.at < 500) {
      last.changes.push(change);
    } else {
      events.push({ key: change.id, at, by: change.changed_by_name, changes: [change] });
    }
  }
  const text = (raw) => (/^\d{4}-\d{2}-\d{2}$/.test(raw) ? formatDate(raw) : raw);

  return (
    <section className="mt-5 rounded-panel border border-nexus-line bg-nexus-panel" aria-label="Timeline">
      <PanelHeader title="Timeline" />
      <div className="border-t border-nexus-line px-4 py-4">
        {error ? <p className="text-sm text-[var(--tone-red-text)]">{error}</p> : null}
        <ol className="space-y-4">
          {events.map((event) => (
            <li key={event.key} className="border-l-2 border-nexus-line pl-4">
              <p className="text-xs text-zinc-400">
                {new Date(event.changes[0].changed_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                {event.by ? ` by ${event.by}` : ""}
              </p>
              {event.changes.map((change) => (
                <p key={change.id} className="mt-1 break-words text-sm text-zinc-300">
                  <span className="font-semibold text-white">{change.field_label}:</span>{" "}
                  {!change.new_value ? (
                    <span className="text-zinc-400">removed (was {text(change.old_value)})</span>
                  ) : change.old_value ? (
                    <>
                      <span className="text-zinc-400">{text(change.old_value)}</span>
                      {" to "}
                      {text(change.new_value)}
                    </>
                  ) : (
                    text(change.new_value)
                  )}
                </p>
              ))}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// Step back and Cancel: a reason, then a confirmation.
export function ClientRequestReasonPanel({ title, description, label, confirmLabel, busy, onConfirm, onClose }) {
  const [reason, setReason] = useState("");
  const { showError } = useToast();
  return (
    <section className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
      <h2 className="text-sm font-bold text-[var(--tone-red-text)]">{title}</h2>
      <p className="mt-1 text-sm text-zinc-300">{description}</p>
      <div className="mt-4">
        <Field label={label} required>
          <TextInput value={reason} onChange={setReason} />
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button
          type="button"
          variant="danger"
          loading={busy}
          onClick={() => (reason.trim() ? onConfirm(reason) : showError(`Enter a ${label.toLowerCase()}.`))}
        >
          <RotateCcw className="h-4 w-4" />
          {confirmLabel}
        </Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </section>
  );
}
