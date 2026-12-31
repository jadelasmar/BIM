import { useEffect, useRef, useState } from "react";
import { useProductCatalogue } from "../../hooks/useProductCatalogue";
import { createPortal } from "react-dom";
import { Printer } from "../../constants/icons";
import { Button, DateInput } from "../../components/ui";
import { Field, TextInput } from "../../components/common/forms";
import { ShareActions } from "../../components/common/ShareActions";
import { ClientPicker } from "../../components/party/ClientPicker";
import { usePartyLookups, pendingNamedPartyCreator } from "../../components/party/partyPickers";
import SignaturePad from "../../components/signature/SignaturePad";
import logoPrimary from "../../assets/brand/logo-primary.svg";
import { formatCount, formatDate, todayLocal } from "../../utils/formatters";
import { clientSerialsMessage } from "../../utils/shareMessages";
import { clientUpgradeClientPayload } from "../../utils/upgrades";
import { NOT_LOADED } from "../../utils/clientSearch";
import {
  clientRequestLinePayload,
  ClientRequestLinesEditor
} from "../operations/client-requests/clientRequestForm";
import { OrderLines, OrderPanel, OrderSaveButton, advanceOrder, useOrderSave } from "./orderPanels";
import {
  accountingListText,
  accountingSubject,
  heldReservations,
  heldUnitLines,
  postJson,
  reserveOldestUnits
} from "./ordersBoard";

// The serial list on a white A4 sheet, through the same print portal as the
// record notes. Reference numbers only, never money.
function AccountingListSheet({ record, onClose }) {
  useEffect(() => {
    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const rows = [
    ["Client", record.client_name],
    ["Number", record.quotation_number || "-"],
    ["PO number", record.po_number || "-"],
    ["Received", record.received_date ? formatDate(record.received_date) : "-"]
  ];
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
        <article className="print-sheet" aria-label="Serial list">
          <header className="print-note-header">
            <img src={logoPrimary} alt="BIMPOS" className="print-note-logo" />
            <div className="print-note-heading">
              <h1>Serial List</h1>
              <p className="print-note-number">{record.request_number}</p>
              <p>Printed: {formatDate(todayLocal())}</p>
            </div>
          </header>
          <dl className="print-note-party">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <table className="print-note-table">
            <caption>Items</caption>
            <thead>
              <tr>
                <th>Product</th>
                <th>Serial</th>
                <th className="print-note-qty">Qty</th>
              </tr>
            </thead>
            <tbody>
              {heldUnitLines(record.units).map((line) => (
                <tr key={line.key}>
                  <td>{line.product}</td>
                  <td className="print-note-sku">{line.serial || "No serial"}</td>
                  <td className="print-note-qty">{line.count}</td>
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

export function SendToAccountingPanel({ data, record, onClose, onDone }) {
  const [date, setDate] = useState(todayLocal());
  const [printing, setPrinting] = useState(false);
  const [busy, save] = useOrderSave(onDone);
  const lines = heldUnitLines(record.units);
  const unitsHidden = record.units === null;

  return (
    <OrderPanel
      title="Send to accounting"
      record={record}
      description="Send accounting the serial list to invoice from, then mark the day it went."
      onClose={onClose}
      footer={
        <OrderSaveButton
          busy={busy}
          onClick={() =>
            save(async () => {
              await advanceOrder(data, record, { to_stage: "sent_to_accounting", accounting_sent_date: date || null });
              return "Marked as sent to accounting.";
            })
          }
        >
          Mark Sent to Accounting
        </OrderSaveButton>
      }
    >
      <div className="grid gap-5">
        <OrderLines record={record} />
        <section className="rounded-panel border border-nexus-line bg-nexus-panel2" aria-label="Serial list">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-nexus-line p-4 text-sm">
            <dt className="text-zinc-400">Number</dt>
            <dd className="font-mono text-zinc-200">{record.quotation_number || "-"}</dd>
            <dt className="text-zinc-400">PO number</dt>
            <dd className="font-mono text-zinc-200">{record.po_number || "-"}</dd>
          </dl>
          {unitsHidden ? (
            <p className="p-4 text-sm text-zinc-400">Your role cannot view the reserved units.</p>
          ) : (
            <ul className="divide-y divide-nexus-line text-sm">
              {lines.map((line) => (
                <li key={line.key} className="flex items-baseline justify-between gap-3 px-4 py-2">
                  <span className="min-w-0 text-zinc-200">{line.product}</span>
                  <span className={line.serial ? "font-mono text-xs text-[var(--bim-orange-text)]" : "text-xs text-zinc-400"}>
                    {line.serial || `No serial × ${formatCount(line.count)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {unitsHidden ? null : (
          <div className="flex flex-wrap gap-2">
            <ShareActions subject={accountingSubject(record)} body={accountingListText(record)} copyLabel="Serial list copied." />
            <Button type="button" variant="outline" onClick={() => setPrinting(true)}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print
            </Button>
          </div>
        )}
        <p className="text-xs text-zinc-400">Email and WhatsApp open a draft with the list filled in; you choose who gets it and press Send. BIM Nexus sends nothing.</p>
        <Field label="Sent On" required>
          <DateInput value={date} onChange={setDate} />
        </Field>
      </div>
      {printing ? <AccountingListSheet record={record} onClose={() => setPrinting(false)} /> : null}
    </OrderPanel>
  );
}

// Delivers every unit held for the order: one delivery per reservation through
// the same endpoint as Create Delivery, then the optional signature on each.
export function DeliverOrderPanel({ data, record, onClose, onDone, onChanged }) {
  const reservations = heldReservations(record);
  const canSign = Boolean(data.permissions?.canAddSignature);
  const padRef = useRef(null);
  const [form, setForm] = useState({ date: todayLocal(), receiver: "", invoiceNumber: record.invoice_number || record.quotation_number || "", notes: "" });
  const [salePrices, setSalePrices] = useState({}); // per product, each unit
  const products = [...new Map(reservations.flatMap((reservation) => reservation.units).map((unit) => [unit.product, unit.product_name]))];
  const [signing, setSigning] = useState(false);
  const [image, setImage] = useState(null);
  const [signer, setSigner] = useState("");
  const [busy, save] = useOrderSave(onDone);
  const update = (name, value) => setForm((current) => ({ ...current, [name]: value }));

  async function deliver() {
    if (!reservations.length) throw new Error("Nothing is reserved for this order.");
    const signerName = (signer || form.receiver).trim();
    if (signing && image && !signerName) throw new Error("Enter the signer's name.");
    const saved = [];
    const signatureFailures = [];
    try {
      for (const reservation of reservations) {
        const delivery = await postJson(
          data,
          data.api.deliveries,
          {
            client: record.client,
            from_reservation: reservation.id,
            unit_ids: reservation.units.map((unit) => unit.id),
            unit_sale_prices: Object.fromEntries(
              reservation.units.filter((unit) => salePrices[unit.product]).map((unit) => [unit.id, salePrices[unit.product]])
            ),
            delivery_date: form.date,
            receiver_name: form.receiver,
            invoice_number: form.invoiceNumber,
            notes: form.notes
          },
          `Could not deliver ${reservation.number}.`
        );
        saved.push(delivery);
        if (signing && image) {
          // A refused signature does not stop the other deliveries; it can be
          // added on the delivery page afterwards.
          try {
            await postJson(
              data,
              data.api.signatures,
              { type: "delivery", id: delivery.id, image, signer_name: signerName, role_label: "Receiver" },
              "Signature not saved."
            );
          } catch {
            signatureFailures.push(delivery.delivery_number);
          }
        }
      }
    } catch (deliverError) {
      if (saved.length) {
        // Reload the board so the panel shows only what is still reserved and
        // a retry posts just that.
        onChanged();
        throw new Error(`${saved.map((delivery) => delivery.delivery_number).join(", ")} saved. ${deliverError.message}`);
      }
      throw deliverError;
    }
    if (signatureFailures.length) {
      onChanged();
      throw new Error(
        `Delivered: ${saved.map((delivery) => delivery.delivery_number).join(", ")}. The signature was not saved on ${signatureFailures.join(", ")}; add it on the delivery page.`
      );
    }
    return `Delivered: ${saved.map((delivery) => delivery.delivery_number).join(", ")}.`;
  }

  return (
    <OrderPanel
      title="Deliver"
      record={record}
      description="Every unit reserved for this order goes out. The order is done when all of it is delivered."
      onClose={onClose}
      footer={
        <OrderSaveButton busy={busy} disabled={!reservations.length} onClick={() => save(deliver)}>
          Save Delivery
        </OrderSaveButton>
      }
    >
      <div className="grid gap-5">
        <section aria-label="Units">
          <h3 className="mb-2 text-sm font-semibold text-white">Units</h3>
          {record.units === null ? (
            <p className="text-sm text-zinc-400">Your role cannot view the reserved units.</p>
          ) : reservations.length ? (
            <ul className="divide-y divide-nexus-line rounded-lg border border-nexus-line text-sm">
              {reservations.map((reservation) => (
                <li key={reservation.id} className="px-4 py-3">
                  <p className="font-mono text-xs text-zinc-400">{reservation.number}</p>
                  {heldUnitLines(reservation.units).map((line) => (
                    <p key={line.key} className="mt-1 flex justify-between gap-3">
                      <span className="text-zinc-200">{line.product}</span>
                      <span className={line.serial ? "font-mono text-xs text-[var(--bim-orange-text)]" : "text-xs text-zinc-400"}>
                        {line.serial || `No serial × ${formatCount(line.count)}`}
                      </span>
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-400">Nothing is reserved for this order.</p>
          )}
        </section>
        {products.length ? (
          <section aria-label="Sale prices" className="grid gap-3">
            {products.map(([product, name]) => (
              <Field key={product} label={`Sale Price ($) each: ${name}`}>
                <TextInput type="number" value={salePrices[product] || ""} onChange={(value) => setSalePrices((current) => ({ ...current, [product]: value }))} />
              </Field>
            ))}
          </section>
        ) : null}
        <Field label="Delivery Date" required>
          <DateInput value={form.date} onChange={(value) => update("date", value)} />
        </Field>
        <Field label="Receiver">
          <TextInput value={form.receiver} onChange={(value) => update("receiver", value)} placeholder="Who takes the items" />
        </Field>
        <Field label="Invoice / Quotation Number">
          <TextInput value={form.invoiceNumber} onChange={(value) => update("invoiceNumber", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => update("notes", value)} />
        </Field>
        {reservations.length ? (
          <section aria-label="Send serials to client">
            <h3 className="mb-1 text-sm font-semibold text-white">Send serials to client</h3>
            <p className="mb-2 text-xs text-zinc-400">
              A draft to {record.client_name} with these items, their serials and the delivery date. You press Send.
            </p>
            <ShareActions
              {...clientSerialsMessage({
                clientName: record.client_name,
                requestNumber: record.request_number,
                deliveryDate: form.date,
                invoiceNumber: form.invoiceNumber.trim(),
                poNumber: record.po_number,
                lines: heldUnitLines(record.units)
              })}
              email={record.client_email}
              phone={record.client_phone}
              recipientRequired
              missingEmail="This client has no email. Add it on the client's page."
              missingPhone="This client has no phone number. Add it on the client's page."
              copyLabel="Message copied."
            />
          </section>
        ) : null}
        {canSign ? (
          <section aria-label="Signature">
            <label className="flex items-center gap-2 text-sm font-semibold text-white">
              <input type="checkbox" checked={signing} onChange={(event) => setSigning(event.target.checked)} className="h-4 w-4 accent-[var(--bim-orange-focus)]" />
              Collect the receiver's signature
            </label>
            {signing ? (
              <div className="mt-3 grid gap-3">
                <Field label="Signer Name">
                  <TextInput value={signer} onChange={setSigner} placeholder={form.receiver || "Name of the person signing"} />
                </Field>
                <SignaturePad ref={padRef} onChange={setImage} disabled={busy} />
                <div className="flex gap-2">
                  <Button type="button" variant="ghost" disabled={!image} onClick={() => padRef.current?.undo()}>
                    Undo
                  </Button>
                  <Button type="button" variant="ghost" disabled={!image} onClick={() => padRef.current?.clear()}>
                    Clear
                  </Button>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </OrderPanel>
  );
}

// A new client order, with an option to reserve what is already in stock.
export function NewOrderPanel({ data, onClose, onDone }) {
  const [form, setForm] = useState({ requestDate: todayLocal(), client: "", quotationNumber: "", notes: "" });
  const [lines, setLines] = useState([]);
  const [reserveNow, setReserveNow] = useState(true);
  const lookups = usePartyLookups(data, { clients: true });
  const catalogue = useProductCatalogue(data);
  const [busy, save] = useOrderSave(onDone);
  const canReserve = Boolean(data.permissions?.canReserveForClientRequest);
  const inStock = lines.some((line) => Number(line.available) > 0);
  const update = (name, value) => setForm((current) => ({ ...current, [name]: value }));

  async function create() {
    if (!form.requestDate) throw new Error("Request Date is required.");
    if (!lookups.clients.some((client) => String(client.id) === String(form.client))) throw new Error("Choose the client.");
    const created = await postJson(
      data,
      data.api.clientRequests,
      {
        request_date: form.requestDate,
        ...clientUpgradeClientPayload(form.client, lookups.clients),
        quotation_number: form.quotationNumber,
        notes: form.notes,
        line_inputs: clientRequestLinePayload(lines)
      },
      "Could not create the order."
    );
    if (!(canReserve && reserveNow)) return `Order ${created.request_number} created.`;
    const quantities = Object.fromEntries(
      created.lines.map((line) => [line.id, Math.min(line.outstanding, line.available_units)])
    );
    if (!Object.values(quantities).some(Boolean)) return `Order ${created.request_number} created. Nothing was in stock to reserve.`;
    try {
      const reserved = await reserveOldestUnits(data, created, quantities);
      return `Order ${created.request_number} created; ${formatCount(reserved)} reserved from stock.`;
    } catch (reserveError) {
      return `Order ${created.request_number} created, but nothing was reserved: ${reserveError.message}`;
    }
  }

  return (
    <OrderPanel
      title="New order"
      description="What the client asked for. Stock on the shelf can be reserved straight away."
      onClose={onClose}
      footer={
        <OrderSaveButton busy={busy} onClick={() => save(create)}>
          Save Order
        </OrderSaveButton>
      }
    >
      <div className="grid gap-5">
        <Field label="Request Date" required>
          <DateInput value={form.requestDate} onChange={(value) => update("requestDate", value)} />
        </Field>
        <ClientPicker
          warnBlacklisted
          value={form.client}
          onChange={(value) => update("client", value)}
          options={lookups.clients}
          loading={lookups.clients === NOT_LOADED}
          onCreate={pendingNamedPartyCreator(lookups.clients, lookups.setClients)}
        />
        <Field label="Number">
          <TextInput value={form.quotationNumber} onChange={(value) => update("quotationNumber", value)} placeholder="Quotation or invoice number" />
        </Field>
        <section aria-label="Products">
          <h3 className="mb-2 text-sm font-semibold text-white">Products</h3>
          <ClientRequestLinesEditor data={data} catalogue={catalogue} lines={lines} onChange={setLines} />
        </section>
        {canReserve ? (
          <label className="flex items-start gap-2 text-sm text-zinc-200">
            <input
              type="checkbox"
              checked={reserveNow}
              onChange={(event) => setReserveNow(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--bim-orange-focus)]"
            />
            <span>
              <span className="font-semibold text-white">Reserve what is in stock now</span>
              <span className="block text-xs text-zinc-400">
                {lines.length && !inStock ? "None of these products is in stock." : "The oldest available units are reserved for the client."}
              </span>
            </span>
          </label>
        ) : null}
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => update("notes", value)} />
        </Field>
      </div>
    </OrderPanel>
  );
}
