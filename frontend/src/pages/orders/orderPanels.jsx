import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Mail, X } from "../../constants/icons";
import { Button, DateInput, useToast } from "../../components/ui";
import { Field, SelectInput, TextInput } from "../../components/common/forms";
import { AvailableCount } from "../../components/common/AvailableCount";
import { ClientMarkers } from "../../components/common/ClientMarkers";
import { SearchableCreatableSelect } from "../../components/common/SearchableCreatableSelect";
import { usePartyLookups, supplierPayload, pendingNamedPartyCreator } from "../../components/party/partyPickers";
import { clientRequestHref } from "../../utils/clientRequests";
import { formatCount, todayLocal } from "../../utils/formatters";
import { askAccountingForPoMessage, shareLinks } from "../../utils/shareMessages";
import {
  defaultLineSuppliers,
  firstWaitingSupplierId,
  groupLinesBySupplier,
  lineSuppliersPayload,
  outstandingLinesFor,
  lineOrderQuantity
} from "../../utils/requestSuppliers";
import { LineSupplierFields, SupplierOrderBlocks } from "../../components/common/SupplierOrderBlocks";
import { orderLineParts, postJson, reserveOldestUnits } from "./ordersBoard";
import { copyText } from "../../utils/clipboard";

// The side panel every step opens in: a solid drawer on the right (full
// screen on a phone) over a scrim, so the board stays where it was. Escape,
// the scrim and Close all dismiss it; focus moves into it on open.
export function OrderPanel({ title, record, description, onClose, children, footer, wide = false }) {
  const panelRef = useRef(null);
  useEffect(() => {
    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    panelRef.current?.querySelector("input, select, textarea, button:not([data-close])")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-50">
      <button type="button" data-close className="absolute inset-0 h-full w-full bg-black/70" aria-label="Close panel" onClick={onClose} />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-panel-title"
        className={`absolute inset-y-0 right-0 flex w-full flex-col border-l border-nexus-line bg-nexus-panel text-zinc-100 shadow-2xl ${wide ? "lg:w-[760px]" : "sm:w-[480px]"}`}
      >
        <header className="flex items-start justify-between gap-3 border-b border-nexus-line px-5 py-4">
          <div className="min-w-0">
            <h2 id="order-panel-title" className="bim-section-title">{title}</h2>
            {record ? (
              <p className="mt-1 text-sm text-zinc-400">
                <a href={clientRequestHref(record.id)} className="font-mono text-xs text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                  {record.request_number}
                </a>{" "}
                {record.client_name} <ClientMarkers id={record.client} />
              </p>
            ) : null}
            {description ? <p className="mt-2 text-sm text-zinc-400">{description}</p> : null}
          </div>
          <button
            type="button"
            data-close
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-nexus-line text-zinc-300 hover:bg-nexus-panel2"
            aria-label="Close panel"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer ? <footer className="flex flex-wrap gap-3 border-t border-nexus-line px-5 py-4">{footer}</footer> : null}
      </aside>
    </div>,
    document.body
  );
}

function requestUrl(data, record, action) {
  return `${data.api.clientRequestDetail.replace("{id}", record.id)}${action}/`;
}

// Runs one save: busy state, the API's own message on failure, onDone on success.
export function useOrderSave(onDone) {
  const [busy, setBusy] = useState(false);
  const { showError } = useToast();
  async function save(work) {
    setBusy(true);
    try {
      const message = await work();
      onDone(message);
    } catch (saveError) {
      showError(saveError.message);
      setBusy(false);
    }
  }
  return [busy, save];
}

export function advanceOrder(data, record, payload) {
  return postJson(data, requestUrl(data, record, "advance"), payload, "Could not move the order to the next step.");
}

// What the step acts on: each line with its count, and whether it is still to
// order, already reserved or delivered.
export function OrderLines({ record }) {
  const parts = orderLineParts(record);
  if (!parts.length) return null;
  return (
    <section aria-label="Lines">
      <h3 className="mb-2 text-sm font-semibold text-white">Lines</h3>
      <ul className="divide-y divide-nexus-line rounded-lg border border-nexus-line text-sm">
        {parts.map((part) => (
          <li key={part.key} className="flex items-baseline justify-between gap-3 px-4 py-2">
            <span className="min-w-0 text-zinc-200">
              {formatCount(part.count)} × {part.product}
            </span>
            <span className="shrink-0 text-xs text-zinc-400">{part.note}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function OrderSaveButton({ busy, onClick, children, disabled = false }) {
  return (
    <Button type="button" variant="primary" loading={busy} disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}

// A mail link can only start a new message, so a reply is pasted: copy the
// text, press Reply on accounting's email in Outlook, paste.
function ReplyToAccounting({ sourceEmail, message, missing }) {
  const { showSuccess, showError } = useToast();

  async function copy(text, done) {
    if (missing) {
      showError(`Choose the supplier for ${missing}.`);
      return;
    }
    try {
      await copyText(text);
      showSuccess(done);
    } catch {
      showError("Could not copy. Select the text and copy it by hand.");
    }
  }

  return (
    <section aria-label="Ask accounting for the PO">
      <h3 className="mb-2 text-sm font-semibold text-white">Email to accounting</h3>
      <pre className="mb-3 whitespace-pre-wrap break-words rounded-lg border border-nexus-line bg-nexus-page p-3 font-sans text-sm text-zinc-200">
        {message.body}
      </pre>
      {sourceEmail ? (
        <p className="mb-3 break-words text-sm text-zinc-400">
          Reply to <span className="text-zinc-200">{sourceEmail.subject || "(no title)"}</span> from {sourceEmail.sender}.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" onClick={() => copy(message.body, "Copied. Paste it into your reply.")}>
          <Copy className="h-4 w-4" aria-hidden="true" />
          Copy message
        </Button>
        {sourceEmail?.subject ? (
          <Button type="button" variant="outline" onClick={() => copyText(sourceEmail.subject).then(() => showSuccess("Title copied. Paste it in Outlook's search."))}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy title to find it
          </Button>
        ) : null}
        {missing ? null : (
          <Button as="a" href={shareLinks({ email: message.to, subject: message.subject, body: message.body }).mailto} variant="ghost">
            <Mail className="h-4 w-4" aria-hidden="true" />
            New email
          </Button>
        )}
      </div>
    </section>
  );
}

export function AskForPoPanel({ data, record, onClose, onDone }) {
  const [date, setDate] = useState(todayLocal());
  const [choices, setChoices] = useState(() => defaultLineSuppliers(record));
  const [prices, setPrices] = useState({});
  const lookups = usePartyLookups(data, { suppliers: true });
  const [busy, save] = useOrderSave(onDone);
  // What still has to be bought; everything once it is all in stock.
  const open = record.lines.filter((line) => line.outstanding > 0);
  const lines = open.length ? open : record.lines;
  const missing = lines.find((line) => !lookups.suppliers.some((supplier) => String(supplier.id) === String(choices[line.id])));
  const message = askAccountingForPoMessage({
    sourceEmail: record.source_email,
    clientName: record.client_name,
    groups: groupLinesBySupplier(lines, lookups.suppliers, choices).map((group) => ({
      supplier: group.supplierId ? group.name : "(choose the supplier)",
      lines: group.lines.map((line) => ({ product: line.product_name, quantity: lineOrderQuantity(line), price: prices[line.id] }))
    }))
  });
  return (
    <OrderPanel
      title="Ask for PO"
      record={record}
      description="Say where each item comes from, send the email, then mark it. Prices are only for the email and are not saved."
      onClose={onClose}
      footer={
        <OrderSaveButton
          busy={busy}
          onClick={() =>
            save(async () => {
              const chosen = lines.filter((line) => choices[line.id]);
              await advanceOrder(data, record, {
                to_stage: "waiting_po",
                po_sent_date: date || null,
                line_suppliers: lineSuppliersPayload(chosen, choices, lookups.suppliers)
              });
              return "Marked as waiting for the PO.";
            })
          }
        >
          Mark Asked for PO
        </OrderSaveButton>
      }
    >
      <div className="grid gap-5">
        <OrderLines record={record} />
        <LineSupplierFields
          lines={lines}
          choices={choices}
          onChange={(line, value) => setChoices((current) => ({ ...current, [line]: value }))}
          suppliers={lookups.suppliers}
          setSuppliers={lookups.setSuppliers}
          prices={prices}
          onPrice={(line, value) => setPrices((current) => ({ ...current, [line]: value }))}
        />
        <ReplyToAccounting sourceEmail={record.source_email} message={message} missing={missing?.product_name} />
        <Field label="Asked On" required>
          <DateInput value={date} onChange={setDate} />
        </Field>
      </div>
    </OrderPanel>
  );
}

export function RecordPoPanel({ data, record, onClose, onDone }) {
  const [form, setForm] = useState({ date: todayLocal(), poNumber: "" });
  const [busy, save] = useOrderSave(onDone);
  return (
    <OrderPanel
      title="Record PO"
      record={record}
      description="Accounting's purchase order number, as a reference."
      onClose={onClose}
      footer={
        <OrderSaveButton
          busy={busy}
          onClick={() =>
            save(async () => {
              await advanceOrder(data, record, { to_stage: "po_approved", po_approved_date: form.date || null, po_number: form.poNumber });
              return `PO ${form.poNumber.trim()} recorded.`;
            })
          }
        >
          Save PO
        </OrderSaveButton>
      }
    >
      <div className="grid gap-5">
        <OrderLines record={record} />
        <Field label="PO Approved Date" required>
          <DateInput value={form.date} onChange={(date) => setForm((current) => ({ ...current, date }))} />
        </Field>
        <Field label="PO Number" required>
          <TextInput value={form.poNumber} onChange={(poNumber) => setForm((current) => ({ ...current, poNumber }))} />
        </Field>
      </div>
    </OrderPanel>
  );
}

export function OrderFromSupplierPanel({ data, record, onClose, onDone }) {
  const [form, setForm] = useState({ date: todayLocal(), expectedDate: "" });
  const [choices, setChoices] = useState(() => defaultLineSuppliers(record));
  const lookups = usePartyLookups(data, { suppliers: true });
  const [busy, save] = useOrderSave(onDone);
  const update = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  // A line already filled from stock needs no supplier.
  const lines = record.lines.filter((line) => line.outstanding > 0);
  const groups = groupLinesBySupplier(lines, lookups.suppliers, choices);
  return (
    <OrderPanel
      title="Order"
      record={record}
      description="Who each item is ordered from and when it should arrive. Items from different suppliers are ordered separately."
      onClose={onClose}
      footer={
        <OrderSaveButton
          busy={busy}
          onClick={() =>
            save(async () => {
              await advanceOrder(data, record, {
                to_stage: "ordered",
                order_date: form.date || null,
                line_suppliers: lineSuppliersPayload(lines, choices, lookups.suppliers),
                expected_date: form.expectedDate || null
              });
              return "Marked as ordered.";
            })
          }
        >
          Mark Ordered
        </OrderSaveButton>
      }
    >
      <div className="grid gap-5">
        <OrderLines record={record} />
        <Field label="Order Date" required>
          <DateInput value={form.date} onChange={(value) => update("date", value)} />
        </Field>
        <LineSupplierFields
          lines={lines}
          choices={choices}
          onChange={(lineId, value) => setChoices((current) => ({ ...current, [lineId]: value }))}
          suppliers={lookups.suppliers}
          setSuppliers={lookups.setSuppliers}
        />
        <Field label="Expected Date">
          <DateInput value={form.expectedDate} onChange={(value) => update("expectedDate", value)} />
        </Field>
        <SupplierOrderBlocks groups={groups} record={record} intro="A draft per supplier with the PO number and its quantities. You press Send." />
      </div>
    </OrderPanel>
  );
}

// One click: the quantity each line still needs (capped at what is in stock)
// is filled in, and the oldest available units are reserved for the client.
export function ReserveFromStockPanel({ data, record, onClose, onDone }) {
  const lines = record.lines.filter((line) => line.outstanding > 0 && line.available_units > 0);
  const [quantities, setQuantities] = useState(() =>
    Object.fromEntries(lines.map((line) => [line.id, Math.min(line.outstanding, line.available_units)]))
  );
  const [busy, save] = useOrderSave(onDone);
  const total = lines.reduce((sum, line) => sum + (Number(quantities[line.id]) || 0), 0);
  return (
    <OrderPanel
      title="Reserve from stock"
      record={record}
      description="The oldest available units are reserved for the client. A request with all its units reserved moves to To send to accounting."
      onClose={onClose}
      footer={
        <>
          <OrderSaveButton
            busy={busy}
            disabled={total < 1}
            onClick={() =>
              save(async () => {
                const reserved = await reserveOldestUnits(data, record, quantities);
                return `${formatCount(reserved)} ${reserved === 1 ? "unit" : "units"} reserved for ${record.client_name}.`;
              })
            }
          >
            Reserve {formatCount(total)} {total === 1 ? "Unit" : "Units"}
          </OrderSaveButton>
          <Button as="a" href={clientRequestHref(record.id)} variant="ghost">
            Choose serials on the request page
          </Button>
        </>
      }
    >
      {lines.length ? (
        <ul className="divide-y divide-nexus-line rounded-lg border border-nexus-line">
          {lines.map((line) => (
            <li key={line.id} className="flex flex-wrap items-end gap-3 p-4">
              <div className="min-w-0 flex-[1_1_12rem]">
                <p className="font-semibold text-white">{line.product_name}</p>
                <p className="mt-1 text-xs text-zinc-400">Still needed: {formatCount(line.outstanding)}</p>
                <AvailableCount available={line.available_units} className="mt-1 block" />
              </div>
              <div className="w-24">
                <Field label="Reserve">
                  <TextInput
                    type="number"
                    value={quantities[line.id]}
                    onChange={(value) => {
                      const max = Math.min(line.outstanding, line.available_units);
                      const next = Math.max(0, Math.min(max, Math.floor(Number(value) || 0)));
                      setQuantities((current) => ({ ...current, [line.id]: next }));
                    }}
                  />
                </Field>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-400">Nothing this order still needs is in stock.</p>
      )}
    </OrderPanel>
  );
}

// A serial typed or scanned per line, Enter adds it. Serials left out become
// generated serials, the same rule as Receive Stock.
function SerialEntry({ serials, onChange, max }) {
  const [text, setText] = useState("");
  const { showError } = useToast();
  function add(raw) {
    const serial = raw.trim();
    if (!serial) return;
    if (serials.includes(serial)) {
      showError(`${serial} is already on this line.`);
    } else if (serials.length >= max) {
      showError(`This line takes ${formatCount(max)} serials.`);
    } else {
      onChange([...serials, serial]);
    }
    setText("");
  }
  return (
    <div>
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add(text);
          }
        }}
        onBlur={() => add(text)}
        placeholder="Scan or type a serial, then Enter"
        aria-label="Serial number"
        className="h-10 w-full rounded-control border border-nexus-line bg-nexus-page px-3 font-mono text-sm text-zinc-200 outline-none placeholder:font-sans placeholder:text-zinc-600 focus:border-[var(--bim-orange-focus)]"
      />
      {serials.length ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {serials.map((serial) => (
            <li key={serial} className="inline-flex items-center gap-1 rounded-md border border-nexus-line bg-nexus-panel2 py-1 pl-2 pr-1 font-mono text-xs text-zinc-200">
              {serial}
              <button
                type="button"
                onClick={() => onChange(serials.filter((other) => other !== serial))}
                className="grid h-5 w-5 place-items-center rounded text-zinc-400 hover:text-nexus-red"
                aria-label={`Remove serial ${serial}`}
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// Receives what the supplier brought against this order: one receiving record
// through the same endpoint as Receive Stock, each line linked to its request
// line, so the units are reserved for the client on arrival.
export function ReceiveOrderPanel({ data, record, onClose, onDone }) {
  const allOpen = record.lines.filter((line) => line.outstanding > 0);
  const lookups = usePartyLookups(data, { suppliers: true });
  // A request bought from several suppliers: the delivery that arrived is one
  // supplier's, so only that supplier's outstanding lines are listed. Without
  // line suppliers (old rows) every supplier can be chosen and every line shows.
  const requestSuppliers = record.suppliers || [];
  const suppliers = requestSuppliers.length
    ? requestSuppliers.map((supplier) => lookups.suppliers.find((found) => found.id === supplier.id) || supplier)
    : lookups.suppliers;
  const [form, setForm] = useState({
    date: todayLocal(),
    supplier: firstWaitingSupplierId(record),
    poNumber: record.po_number || "",
    notes: ""
  });
  const open = requestSuppliers.length ? outstandingLinesFor(record, form.supplier) : allOpen;
  const [lines, setLines] = useState(() =>
    Object.fromEntries(allOpen.map((line) => [line.id, { quantity: line.outstanding, serials: [], cost: "" }]))
  );
  // One key per panel: a double click or retry cannot create two receipts.
  const idempotencyKey = useMemo(() => `rcv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`, []);
  const [busy, save] = useOrderSave(onDone);
  const update = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  const setLine = (id, change) => setLines((current) => ({ ...current, [id]: { ...current[id], ...change } }));

  function payload() {
    if (!form.supplier) throw new Error("Choose the supplier.");
    const items = open
      .map((line) => {
        const { quantity, serials, cost } = lines[line.id];
        const count = Number(quantity) || 0;
        if (count < 1) return null;
        if (serials.length > count) throw new Error(`${line.product_name} has more serials than its quantity.`);
        return {
          product: line.product,
          quantity: count,
          ...(serials.length ? { serial_numbers: serials } : {}),
          auto_serial_count: count - serials.length,
          ...(cost ? { cost } : {}),
          request_line: line.id
        };
      })
      .filter(Boolean);
    if (!items.length) throw new Error("Enter what arrived.");
    return {
      ...supplierPayload(form.supplier, suppliers, "supplier", "supplier_name_input"),
      received_date: form.date,
      po_number: form.poNumber,
      notes: form.notes,
      idempotency_key: idempotencyKey,
      item_inputs: items
    };
  }

  return (
    <OrderPanel
      title="Receive"
      record={record}
      description={`Creates a receiving record. The units are reserved for ${record.client_name} as they arrive.`}
      onClose={onClose}
      footer={
        <OrderSaveButton
          busy={busy}
          onClick={() =>
            save(async () => {
              const created = await postJson(data, data.api.receivingRecords, payload(), "Could not create the receiving record.");
              return `Receiving ${created.receiving_number} saved and reserved for ${record.client_name}.`;
            })
          }
        >
          Save Receiving
        </OrderSaveButton>
      }
    >
      <div className="grid gap-5">
        {requestSuppliers.length ? (
          <SupplierOrderBlocks
            groups={groupLinesBySupplier(allOpen, lookups.suppliers)}
            record={record}
            intro="What each supplier still owes. Resend the order if you need to chase it."
          />
        ) : null}
        <Field label="Received Date" required>
          <DateInput value={form.date} onChange={(value) => update("date", value)} />
        </Field>
        {requestSuppliers.length ? (
          <Field label="Delivery From" required>
            <SelectInput
              value={form.supplier}
              onChange={(value) => update("supplier", value)}
              options={suppliers.map((supplier) => [String(supplier.id), supplier.name])}
              placeholder="Choose the supplier"
            />
          </Field>
        ) : (
          <SearchableCreatableSelect
            label="Supplier"
            required
            value={form.supplier}
            onChange={(value) => update("supplier", value)}
            options={suppliers}
            onCreate={pendingNamedPartyCreator(lookups.suppliers, lookups.setSuppliers)}
            placeholder="Search or create supplier..."
          />
        )}
        {requestSuppliers.length > 1 ? (
          <p className="-mt-3 text-xs text-zinc-400">
            This order is bought from several suppliers. Receive one supplier's delivery at a time; the request moves on when every item has arrived.
          </p>
        ) : null}
        <Field label="PO Number">
          <TextInput value={form.poNumber} onChange={(value) => update("poNumber", value)} />
        </Field>
        <section aria-label="Items">
          <h3 className="mb-2 text-sm font-semibold text-white">Items</h3>
          {open.length ? null : <p className="text-sm text-zinc-400">Nothing is outstanding from this supplier.</p>}
          <ul className="divide-y divide-nexus-line rounded-lg border border-nexus-line">
            {open.map((line) => {
              const { quantity, serials, cost } = lines[line.id];
              const generated = Math.max((Number(quantity) || 0) - serials.length, 0);
              return (
                <li key={line.id} className="grid gap-3 p-4">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-0 flex-[1_1_12rem]">
                      <p className="font-semibold text-white">{line.product_name}</p>
                      <p className="mt-1 text-xs text-zinc-400">Still needed: {formatCount(line.outstanding)}</p>
                    </div>
                    <div className="w-24">
                      <Field label="Arrived">
                        <TextInput
                          type="number"
                          value={quantity}
                          onChange={(value) =>
                            setLine(line.id, { quantity: Math.max(0, Math.min(line.outstanding, Math.floor(Number(value) || 0))) })
                          }
                        />
                      </Field>
                    </div>
                    <div className="w-28">
                      <Field label="Unit Cost ($)">
                        <TextInput type="number" value={cost} onChange={(value) => setLine(line.id, { cost: value })} />
                      </Field>
                    </div>
                  </div>
                  <SerialEntry serials={serials} max={Number(quantity) || 0} onChange={(next) => setLine(line.id, { serials: next })} />
                  <p className="text-xs text-zinc-400">
                    {formatCount(serials.length)} of {formatCount(Number(quantity) || 0)} serials entered
                    {generated ? `; ${formatCount(generated)} without a serial get a generated one` : ""}.
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => update("notes", value)} />
        </Field>
      </div>
    </OrderPanel>
  );
}

export function RecordInvoicePanel({ data, record, onClose, onDone }) {
  const [form, setForm] = useState({ date: todayLocal(), invoiceNumber: "" });
  const [busy, save] = useOrderSave(onDone);
  return (
    <OrderPanel
      title="Record invoice"
      record={record}
      description="Accounting's invoice number, as a reference. The order then waits to be delivered."
      onClose={onClose}
      footer={
        <OrderSaveButton
          busy={busy}
          onClick={() =>
            save(async () => {
              await advanceOrder(data, record, { to_stage: "invoiced", invoice_number: form.invoiceNumber, invoice_date: form.date || null });
              return `Invoice ${form.invoiceNumber.trim()} recorded.`;
            })
          }
        >
          Save Invoice
        </OrderSaveButton>
      }
    >
      <div className="grid gap-5">
        <OrderLines record={record} />
        <Field label="Invoice Date" required>
          <DateInput value={form.date} onChange={(date) => setForm((current) => ({ ...current, date }))} />
        </Field>
        <Field label="Invoice Number" required>
          <TextInput value={form.invoiceNumber} onChange={(invoiceNumber) => setForm((current) => ({ ...current, invoiceNumber }))} />
        </Field>
      </div>
    </OrderPanel>
  );
}

