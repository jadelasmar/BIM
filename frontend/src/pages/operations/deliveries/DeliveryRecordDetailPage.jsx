import { useEffect, useState } from "react";
import { ChevronRight, Edit3, RotateCcw, Save, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { Button, DateInput, EmptyState, useToast } from "../../../components/ui";
import { formatCount, formatCurrency, formatDate } from "../../../utils/formatters";
import { RecordHistory } from "../../../components/common/RecordHistory";
import { DetailRow, Status, PanelHeader } from "../../../components/common/display";
import { Field, TextInput } from "../../../components/common/forms";
import { ClientPicker } from "../../../components/party/ClientPicker";
import { NOT_LOADED } from "../../../utils/clientSearch";
import { productHref, EntityLink, ClientRequestLinksRow } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import { PrintNoteButton } from "../../../components/print/PrintNoteButton";
import { SignatureSection } from "../../../components/signature/SignatureSection";
import { groupGenericItems, ItemSerialText } from "../../../components/stock/genericUnits";
import { firstApiError } from "../../../utils/apiErrors";
import { deliveryStatusLabel, deliveryStatusClass } from "../../../utils/recordStatus";
import { useRefocusKey } from "../../../hooks/useRefocusKey";

export function DeliveryRecordDetailPage({ data }) {
  const deliveryId = (data.currentPath || window.location.pathname).match(/\/operations\/deliveries\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionMessage, setCorrectionMessage] = useState("");
  const [clients, setClients] = useState(NOT_LOADED);
  const [correctionForm, setCorrectionForm] = useState({
    client: "",
    customerName: "",
    receiverName: "",
    invoiceNumber: "",
    deliveryDate: "",
    notes: "",
    items: []
  });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const refocus = useRefocusKey();
  const { showError } = useToast();

  const isCancelled = record?.status === "cancelled" || record?.isactive === false;
  const canEditDelivery = Boolean(data.permissions?.canEditDelivery);
  const canCancelDelivery = Boolean(data.permissions?.canCancelDelivery);
  const canCreateClientReturn = Boolean(data.permissions?.canCreateClientReturn);

  useEffect(() => {
    const controller = new AbortController();

    async function loadDeliveryRecord() {
      setLoading(true);
      setError("");
      setNotFound(false);
      try {
        const endpoint = data.api.deliveryDetail.replace("{id}", deliveryId);
        const response = await fetch(endpoint, { signal: controller.signal });

        if (response.status === 404) {
          setNotFound(true);
          setRecord(null);
          return;
        }
        if (!response.ok) {
          throw new Error("Could not load delivery record.");
        }

        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadDeliveryRecord();
    return () => controller.abort();
  }, [data.api.deliveryDetail, deliveryId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      client: record.client ? String(record.client) : "",
      customerName: record.client_name || record.customer_name || "",
      receiverName: record.receiver_name || "",
      invoiceNumber: record.invoice_number || "",
      deliveryDate: record.delivery_date || "",
      notes: record.notes || "",
      items: (record.items || []).map((item) => ({
        id: item.id,
        notes: item.notes || ""
      }))
    });
  }, [record]);

  // The client list is only needed once the edit form opens.
  useEffect(() => {
    if (!editing || !record) return undefined;
    const controller = new AbortController();
    fetch(data.api.clients, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : []))
      .then((list) => {
        // Keep the record's own client selectable even if it is not in the list.
        const own = record.client && !list.some((item) => item.id === record.client)
          ? [{ id: record.client, name: record.client_name || record.customer_name }]
          : [];
        setClients((current) =>
          [...list, ...own, ...current.filter((item) => item.__pending)].sort((a, b) => a.name.localeCompare(b.name))
        );
      })
      .catch(() => {});
    return () => controller.abort();
  }, [editing, record, data.api.clients, refocus]);

  function createClientOption(name) {
    // Held locally until the correction saves; then sent as client_name_input.
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error("Enter a client name before creating it.");
    }
    const pending = { id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: trimmedName, __pending: true };
    setClients((current) => [...current, pending].sort((a, b) => a.name.localeCompare(b.name)));
    setCorrectionForm((current) => ({ ...current, client: pending.id, customerName: pending.name }));
    return pending;
  }

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  function updateCorrectionItem(itemId, value) {
    setCorrectionForm((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.id === itemId ? { ...item, notes: value } : item
      )
    }));
  }

  async function saveDeliveryCorrection() {
    if (!canEditDelivery) return;
    setSavingCorrection(true);
    setCorrectionError("");
    setCorrectionMessage("");
    try {
      const endpoint = data.api.deliveryDetail.replace("{id}", deliveryId);
      const selectedClient = clients === NOT_LOADED
        ? null
        : clients.find((client) => String(client.id) === String(correctionForm.client));
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...(selectedClient
            ? selectedClient.__pending
              ? { client_name_input: selectedClient.name }
              : { client: selectedClient.id }
            : {}),
          receiver_name: correctionForm.receiverName,
          invoice_number: correctionForm.invoiceNumber,
          delivery_date: correctionForm.deliveryDate,
          notes: correctionForm.notes,
          items: correctionForm.items.map((item) => ({
            id: item.id,
            notes: item.notes || ""
          }))
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update delivery record.");
      }
      setEditing(false);
      setCorrectionMessage("Delivery details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function cancelDeliveryRecord() {
    if (!canCancelDelivery) return;
    setCancelling(true);
    setCorrectionMessage("");
    try {
      if (!cancelReason.trim()) {
        throw new Error("Enter a cancellation reason.");
      }
      const endpoint = data.api.deliveryDetail.replace("{id}", deliveryId).replace(/\/$/, "/cancel/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ cancel_reason: cancelReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not cancel delivery record.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setCorrectionMessage("Delivery record cancelled. Linked untouched sold units were moved back to available stock.");
      setReloadKey((current) => current + 1);
    } catch (cancelSaveError) {
      showError(cancelSaveError.message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.deliveryRecords} className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            <ChevronRight className="h-4 w-4 rotate-180" />
            Back to Delivery Records
          </a>
          <h1 className="mt-3 bim-page-title">Delivery Record</h1>
          <p className="bim-page-description">Operational stock-out detail.</p>
        </div>
        {record ? (
          <div className="flex flex-wrap items-center gap-3">
            <Status status={deliveryStatusLabel(record)} statusClass={deliveryStatusClass(record)} />
            {record.is_warranty_return ? <Status status="Warranty return" statusClass="warranty" /> : null}
            <PrintNoteButton data={data} type="delivery" id={deliveryId} record={record} />
            {!isCancelled && (canCreateClientReturn || canEditDelivery || canCancelDelivery) ? (
              <>
                {canCreateClientReturn ? (
                  <Button as="a" href={`/operations/client-returns/new/?delivery=${record.id}`} variant="outline">
                    <Icon name="reset" className="h-4 w-4" />
                    Create Client Return
                  </Button>
                ) : null}
                {canEditDelivery ? (
                  <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                    <Edit3 className="h-4 w-4" />
                    Edit Details
                  </Button>
                ) : null}
                {canCancelDelivery ? (
                  <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                    <RotateCcw className="h-4 w-4" />
                    Cancel Record
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
      </header>

      {correctionMessage ? (
        <section className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/50%)] bg-green-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {correctionMessage}
        </section>
      ) : null}

      {loading ? (
        <section className="rounded-panel border border-nexus-line bg-nexus-panel p-6 text-sm text-zinc-500">
          Loading delivery record...
        </section>
      ) : error ? (
        <section className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-sm font-semibold text-[var(--tone-red-text)]">
          {error}
        </section>
      ) : notFound ? (
        <EmptyState
          className="rounded-panel border border-nexus-line bg-nexus-panel"
          title="Delivery record not found."
          description="The record may have been removed or you may not have access."
        />
      ) : record ? (
        <>
        {editing && canEditDelivery ? (
          <DeliveryCorrectionPanel
            form={correctionForm}
            clients={clients}
            onCreateClient={createClientOption}
            items={record.items || []}
            saving={savingCorrection}
            error={correctionError}
            onFieldChange={updateCorrectionField}
            onItemChange={updateCorrectionItem}
            onCancel={() => {
              setEditing(false);
              setCorrectionError("");
            }}
            onSave={saveDeliveryCorrection}
          />
        ) : null}

        {cancelOpen && canCancelDelivery ? (
          <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div>
                <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel delivery record</h2>
                <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
                  Cancellation is only allowed while linked units are still active, sold, and untouched. Wrong unit, product, or serial entries should be cancelled and recreated when safe.
                </p>
              </div>
              <Button type="button" variant="ghost" onClick={() => setCancelOpen(false)}>
                <X className="h-4 w-4" />
                Close
              </Button>
            </div>
            <div className="mt-4">
              <Field label="Cancellation reason" required>
                <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Explain the delivery mistake" />
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button type="button" variant="danger" loading={cancelling} onClick={cancelDeliveryRecord}>
                <RotateCcw className="h-4 w-4" />
                Confirm Cancel
              </Button>
              <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
                Keep Record
              </Button>
            </div>
          </section>
        ) : null}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-5">
            <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <p className="bim-section-title">Delivery Number</p>
                  <h2 className="mt-2 font-mono text-2xl font-bold text-[var(--bim-orange-text)]">{record.delivery_number}</h2>
                </div>
                <div className="grid gap-3 text-sm md:min-w-48 md:text-right">
                  <div>
                    <p className="bim-helper-text">Delivery Date</p>
                    <p className="mt-1 text-zinc-300">{formatDate(record.delivery_date)}</p>
                  </div>
                  <div>
                    <p className="bim-helper-text">Status</p>
                    <p className="mt-1 text-zinc-300">{deliveryStatusLabel(record)}</p>
                  </div>
                </div>
              </div>

              <dl className="mt-5 grid gap-4 md:grid-cols-2">
                <DetailRow label="Client" value={<EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name || record.customer_name || "-"}</EntityLink>} strong />
                <DetailRow label="Receiver" value={record.receiver_name || "-"} />
                <DetailRow label="Delivery Date" value={formatDate(record.delivery_date)} />
                <DetailRow label="Invoice / Quotation Number" value={record.invoice_number || "-"} />
                {record.from_reservation_number ? (
                  <DetailRow
                    label="From Reservation"
                    value={
                      <a href={`/operations/reservations/${record.from_reservation}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                        {record.from_reservation_number}
                      </a>
                    }
                  />
                ) : null}
                {record.from_repair_number ? (
                  <DetailRow
                    label="From Repair"
                    value={
                      <a href={`/operations/repairs/${record.from_repair}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                        {record.from_repair_number}
                      </a>
                    }
                  />
                ) : null}
                <ClientRequestLinksRow requests={record.client_requests} />
                <DetailRow label="Created By" value={record.created_by_name || "-"} />
                <DetailRow label="Total Units" value={formatCount(record.total_units || 0)} highlight />
                <DetailRow label="Status" value={deliveryStatusLabel(record)} />
              </dl>

              {record.notes ? (
                <div className="mt-5 rounded-panel border border-nexus-line bg-nexus-panel2 p-4">
                  <p className="bim-helper-text">Notes</p>
                  <p className="mt-2 text-sm text-zinc-300">{record.notes}</p>
                </div>
              ) : null}
            </section>

            <DeliveryItemsTable items={record.items || []} />
          </div>

          <aside className="rounded-panel border border-nexus-line bg-nexus-panel p-4 xl:sticky xl:top-20 xl:self-start">
            <h2 className="bim-section-title">Activity</h2>
            <div className="mt-4 space-y-3 text-sm">
              <DetailRow label="Record Status" value={deliveryStatusLabel(record)} highlight />
              <DetailRow label="Created" value={formatDate(record.crdate)} />
              <DetailRow label="Item Lines" value={formatCount(record.items?.length || 0)} />
              <DetailRow
                label="Reference Sale Price"
                value={formatCurrency(
                  (record.items || []).reduce(
                    (total, item) => total + (Number(item.sale_price) || 0),
                    0
                  )
                )}
              />
              <DetailRow label="Delivery Type" value="Operational stock exit" />
              {isCancelled ? (
                <>
                  <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} />
                  <DetailRow label="Reason" value={record.cancel_reason || "-"} />
                </>
              ) : null}
            </div>
          </aside>
        </div>
        </>
      ) : null}
      <SignatureSection data={data} type="delivery" id={deliveryId} defaultSignerName={record?.receiver_name || ""} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="delivery" id={deliveryId} refreshKey={reloadKey} />
    </Shell>
  );
}

function DeliveryCorrectionPanel({
  form,
  clients,
  onCreateClient,
  items,
  saving,
  error,
  onFieldChange,
  onItemChange,
  onCancel,
  onSave
}) {
  return (
    <section className="mb-5 rounded-panel border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit delivery details</h2>
          <p className="bim-page-description">
            Safe edits are limited to client, receiver, invoice number, delivery date, notes, and item notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <ClientPicker
          warnBlacklisted
          value={form.client}
          onChange={(value) => onFieldChange("client", value)}
          options={clients}
          onCreate={onCreateClient}
        />
        <Field label="Receiver">
          <TextInput value={form.receiverName} onChange={(value) => onFieldChange("receiverName", value)} />
        </Field>
        <Field label="Invoice / Quotation Number">
          <TextInput value={form.invoiceNumber} onChange={(value) => onFieldChange("invoiceNumber", value)} />
        </Field>
        <Field label="Delivery Date" required>
          <DateInput value={form.deliveryDate} onChange={(value) => onFieldChange("deliveryDate", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      <div className="mt-5 rounded-panel border border-nexus-line bg-nexus-panel2">
        <PanelHeader title="Item Notes" badge={formatCount(items.length)} />
        <div className="divide-y divide-nexus-line">
          {items.length ? (
            groupGenericItems(items).map((group) => {
              const item = group.item;
              const formItem = form.items.find((entry) => entry.id === item.id);
              return (
                <div key={group.key} className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_minmax(220px,0.8fr)]">
                  <div>
                    <p className="font-semibold text-white">{item.product_name}</p>
                    <p className="mt-1 font-mono text-xs text-zinc-500"><ItemSerialText entry={group} /></p>
                  </div>
                  <Field label="Line Notes">
                    <TextInput
                      value={formItem?.notes || ""}
                      onChange={(value) => group.items.forEach((member) => onItemChange(member.id, value))}
                    />
                  </Field>
                </div>
              );
            })
          ) : (
            <EmptyState
              className="border-t border-nexus-line"
              title="No item lines on this record."
              description="There are no item notes to edit."
            />
          )}
        </div>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function DeliveryItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Delivered Items" badge={formatCount(items.length)} />
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Unit</th>
              <th className="px-4 py-3 font-medium">Serial Number</th>
              <th className="px-4 py-3 font-medium">Unit Status</th>
              <th className="px-4 py-3 font-medium">Reference Sale Price</th>
              <th className="px-4 py-3 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody>
            {items.length ? (
              groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line">
                  <td className="px-4 py-4">
                    <p className="font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></p>
                    <p className="mt-1 font-mono text-xs text-zinc-500">{item.product_sku || "-"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-mono text-xs text-zinc-300">{entry.generic ? `${formatCount(entry.count)} units` : item.product_unit ? `Unit #${item.product_unit}` : "-"}</p>
                    <p className="mt-1 text-xs text-zinc-500">Product #{item.product || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-4">
                    <Status status={item.product_unit_status_label || item.product_unit_status || "-"} statusClass={item.product_unit_status || "inactive"} />
                  </td>
                  <td className="px-4 py-4">
                    <p className="text-xs text-zinc-300">{formatCurrency(item.sale_price)}</p>
                    <p className="mt-1 text-xs text-zinc-500">Reference price only</p>
                  </td>
                  <td className="px-4 py-4 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No item lines on this record."
                    description="This delivery record has no active delivered item rows."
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
