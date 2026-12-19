import { useEffect, useState } from "react";
import { ChevronRight, Edit3, RotateCcw, Save, X } from "../../../constants/icons";
import { Button, DateInput, EmptyState, useToast } from "../../../components/ui";
import { formatCount, formatCurrency, formatDate } from "../../../utils/formatters";
import { RecordHistory } from "../../../components/common/RecordHistory";
import { DetailRow, Status, PanelHeader } from "../../../components/common/display";
import { Field, TextInput, SelectInput } from "../../../components/common/forms";
import { productHref, EntityLink, ClientRequestLinksRow } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import { PrintNoteButton } from "../../../components/print/PrintNoteButton";
import { SignatureSection } from "../../../components/signature/SignatureSection";
import { groupGenericItems, ItemSerialText } from "../../../components/stock/genericUnits";
import { firstApiError } from "../../../utils/apiErrors";

export function ReceivingRecordDetailPage({ data }) {
  const receivingId = (data.currentPath || window.location.pathname).match(/\/operations\/receiving\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionMessage, setCorrectionMessage] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    supplier: "",
    receivedDate: "",
    poNumber: "",
    supplierInvoiceNumber: "",
    notes: "",
    items: []
  });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();

  const isCancelled = record?.status === "cancelled" || record?.isactive === false;
  const canEditReceiving = Boolean(data.permissions?.canEditReceiving);
  const canCancelReceiving = Boolean(data.permissions?.canCancelReceiving);

  useEffect(() => {
    const controller = new AbortController();

    async function loadReceivingRecord() {
      setLoading(true);
      setError("");
      setNotFound(false);
      try {
        const endpoint = data.api.receivingRecordDetail.replace("{id}", receivingId);
        const [response, suppliersResponse] = await Promise.all([
          fetch(endpoint, { signal: controller.signal }),
          fetch(data.api.suppliers, { signal: controller.signal })
        ]);

        if (response.status === 404) {
          setNotFound(true);
          setRecord(null);
          return;
        }
        if (!response.ok) {
          throw new Error("Could not load receiving record.");
        }

        setRecord(await response.json());
        setSuppliers(suppliersResponse.ok ? await suppliersResponse.json() : []);
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadReceivingRecord();
    return () => controller.abort();
  }, [data.api.receivingRecordDetail, data.api.suppliers, receivingId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      supplier: record.supplier ? String(record.supplier) : "",
      receivedDate: record.received_date || "",
      poNumber: record.po_number || "",
      supplierInvoiceNumber: record.supplier_invoice_number || "",
      notes: record.notes || "",
      items: (record.items || []).map((item) => ({
        id: item.id,
        cost: item.cost || "0.00",
        notes: item.notes || ""
      }))
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  function updateCorrectionItem(itemId, field, value) {
    setCorrectionForm((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.id === itemId ? { ...item, [field]: value } : item
      )
    }));
  }

  async function saveCorrection() {
    if (!canEditReceiving) return;
    setSavingCorrection(true);
    setCorrectionError("");
    setCorrectionMessage("");
    try {
      const endpoint = data.api.receivingRecordDetail.replace("{id}", receivingId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          supplier: correctionForm.supplier || null,
          received_date: correctionForm.receivedDate,
          po_number: correctionForm.poNumber,
          supplier_invoice_number: correctionForm.supplierInvoiceNumber,
          notes: correctionForm.notes,
          items: correctionForm.items.map((item) => ({
            id: item.id,
            cost: item.cost || "0.00",
            notes: item.notes || ""
          }))
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update receiving record.");
      }
      setEditing(false);
      setCorrectionMessage("Receiving details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function cancelReceivingRecord() {
    if (!canCancelReceiving) return;
    setCancelling(true);
    setCorrectionMessage("");
    try {
      if (!cancelReason.trim()) {
        throw new Error("Enter a cancellation reason.");
      }
      const endpoint = data.api.receivingRecordDetail.replace("{id}", receivingId).replace(/\/$/, "/cancel/");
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
        throw new Error(firstApiError(details) || "Could not cancel receiving record.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setCorrectionMessage("Receiving record cancelled. Linked available stock units were made inactive.");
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
          <a href={data.routes.receivingRecords} className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            <ChevronRight className="h-4 w-4 rotate-180" />
            Back to Receiving Records
          </a>
          <h1 className="mt-3 bim-page-title">Receiving Record</h1>
          <p className="bim-page-description">Operational stock-entry detail.</p>
        </div>
        {record ? (
          <div className="flex flex-wrap items-center gap-3">
            <Status status={isCancelled ? "Cancelled" : "Recorded"} statusClass={isCancelled ? "inactive" : "received"} />
            <PrintNoteButton data={data} type="receiving" id={receivingId} record={record} />
            {!isCancelled && (canEditReceiving || canCancelReceiving) ? (
              <>
                {canEditReceiving ? (
                  <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                    <Edit3 className="h-4 w-4" />
                    Edit Details
                  </Button>
                ) : null}
                {canCancelReceiving ? (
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
          Loading receiving record...
        </section>
      ) : error ? (
        <section className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-sm font-semibold text-[var(--tone-red-text)]">
          {error}
        </section>
      ) : notFound ? (
        <EmptyState
          className="rounded-panel border border-nexus-line bg-nexus-panel"
          title="Receiving record not found."
          description="The record may have been removed or you may not have access."
        />
      ) : record ? (
        <>
        {editing && canEditReceiving ? (
          <ReceivingCorrectionPanel
            form={correctionForm}
            suppliers={suppliers}
            items={record.items || []}
            saving={savingCorrection}
            error={correctionError}
            onFieldChange={updateCorrectionField}
            onItemChange={updateCorrectionItem}
            onCancel={() => {
              setEditing(false);
              setCorrectionError("");
            }}
            onSave={saveCorrection}
          />
        ) : null}

        {cancelOpen && canCancelReceiving ? (
          <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div>
                <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel receiving record</h2>
                <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
                  Cancellation is only allowed while linked stock units are still available and unused. Wrong product, quantity, or serial entries should be cancelled and recreated when safe.
                </p>
              </div>
              <Button type="button" variant="ghost" onClick={() => setCancelOpen(false)}>
                <X className="h-4 w-4" />
                Close
              </Button>
            </div>
            <div className="mt-4">
              <Field label="Cancellation reason" required>
                <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Explain the receiving mistake" />
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button type="button" variant="danger" loading={cancelling} onClick={cancelReceivingRecord}>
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
                  <p className="bim-section-title">Receiving Number</p>
                  <h2 className="mt-2 font-mono text-2xl font-bold text-[var(--bim-orange-text)]">{record.receiving_number}</h2>
                </div>
                <div className="grid gap-3 text-sm md:min-w-48 md:text-right">
                  <div>
                    <p className="bim-helper-text">Received Date</p>
                    <p className="mt-1 text-zinc-300">{formatDate(record.received_date)}</p>
                  </div>
                  <div>
                    <p className="bim-helper-text">Purchase Order #</p>
                    <p className="mt-1 font-mono text-xs text-zinc-300">{record.po_number || "No purchase order"}</p>
                  </div>
                </div>
              </div>

              <dl className="mt-5 grid gap-4 md:grid-cols-2">
                <DetailRow label="Source" value={record.supplier_name ? <EntityLink href={record.supplier ? `/suppliers/${record.supplier}/` : null}>{record.supplier_name}</EntityLink> : "Manual source"} strong />
                <DetailRow label="Received Date" value={formatDate(record.received_date)} />
                <DetailRow label="Purchase Order #" value={record.po_number || "-"} />
                <DetailRow label="Supplier Invoice #" value={record.supplier_invoice_number || "-"} />
                <ClientRequestLinksRow requests={record.client_requests} />
                <DetailRow label="Created By" value={record.created_by_name || "-"} />
                <DetailRow label="Total Quantity" value={formatCount(record.total_quantity || 0)} highlight />
                <DetailRow label="Status" value={isCancelled ? "Cancelled" : "Recorded"} />
              </dl>

              {record.notes ? (
                <div className="mt-5 rounded-panel border border-nexus-line bg-nexus-panel2 p-4">
                  <p className="bim-helper-text">Notes</p>
                  <p className="mt-2 text-sm text-zinc-300">{record.notes}</p>
                </div>
              ) : null}
            </section>

            <ReceivingItemsTable items={record.items || []} />
          </div>

          <aside className="rounded-panel border border-nexus-line bg-nexus-panel p-4 xl:sticky xl:top-20 xl:self-start">
            <h2 className="bim-section-title">Activity</h2>
            <div className="mt-4 space-y-3 text-sm">
              <DetailRow label="Record Status" value={isCancelled ? "Cancelled" : "Recorded"} highlight />
              <DetailRow label="Created" value={formatDate(record.crdate)} />
              <DetailRow label="Item Lines" value={formatCount(record.items?.length || 0)} />
              <DetailRow
                label="Reference Cost"
                value={formatCurrency(
                  (record.items || []).reduce(
                    (total, item) => total + (Number(item.quantity) || 0) * (Number(item.cost) || 0),
                    0
                  )
                )}
              />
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
      <SignatureSection data={data} type="receiving" id={receivingId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="receiving" id={receivingId} refreshKey={reloadKey} />
    </Shell>
  );
}

function ReceivingCorrectionPanel({
  form,
  suppliers,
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
          <h2 className="text-sm font-bold text-white">Edit receiving details</h2>
          <p className="bim-page-description">
            Safe edits are limited to supplier, purchase order #, supplier invoice #, date, notes, line cost, and line notes. For wrong product, quantity, or serial, cancel and recreate the record when the linked units are still unused.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Field label="Supplier">
          <SelectInput
            value={form.supplier}
            onChange={(value) => onFieldChange("supplier", value)}
            options={suppliers.map((supplier) => [supplier.id, supplier.name])}
            placeholder="Manual source"
          />
        </Field>
        <Field label="Received Date">
          <DateInput value={form.receivedDate} onChange={(value) => onFieldChange("receivedDate", value)} />
        </Field>
        <Field label="Purchase Order #">
          <TextInput value={form.poNumber} onChange={(value) => onFieldChange("poNumber", value)} placeholder="Purchase order #" />
        </Field>
        <Field label="Supplier Invoice #">
          <TextInput value={form.supplierInvoiceNumber} onChange={(value) => onFieldChange("supplierInvoiceNumber", value)} placeholder="Supplier invoice #" />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} placeholder="Receiving notes" />
        </Field>
      </div>

      {items.length ? (
        <div className="mt-5 overflow-hidden rounded-lg border border-nexus-line">
          <div className="grid gap-3 bg-zinc-800/80 px-4 py-3 bim-label md:grid-cols-[minmax(0,1fr)_130px_minmax(0,1fr)]">
            <span>Line</span>
            <span>Cost</span>
            <span>Notes</span>
          </div>
          {groupGenericItems(items).map((group) => {
            const item = group.item;
            const formItem = form.items.find((entry) => entry.id === item.id) || {};
            const editAll = (field, value) => group.items.forEach((member) => onItemChange(member.id, field, value));
            return (
              <div key={group.key} className="grid gap-3 border-t border-nexus-line p-4 md:grid-cols-[minmax(0,1fr)_130px_minmax(0,1fr)]">
                <div>
                  <p className="font-semibold text-white">{item.product_name}</p>
                  <p className="mt-1 font-mono text-xs text-zinc-500"><ItemSerialText entry={group} fallback="No serial" /></p>
                </div>
                <TextInput value={formItem.cost || "0.00"} onChange={(value) => editAll("cost", value)} />
                <TextInput value={formItem.notes || ""} onChange={(value) => editAll("notes", value)} placeholder="Line notes" />
              </div>
            );
          })}
        </div>
      ) : null}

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

function ReceivingItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Received Items" badge={formatCount(items.length)} />
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Quantity</th>
              <th className="px-4 py-3 font-medium">Serial / Unit</th>
              <th className="px-4 py-3 font-medium">Reference Cost</th>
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
                  <td className="px-4 py-4 font-bold text-white">
                    {formatCount(entry.items.reduce((total, member) => total + (member.quantity || 0), 0))}
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {entry.generic
                        ? `${formatCount(entry.count)} units linked`
                        : item.product_unit ? `Unit #${item.product_unit}` : "No unit link"}
                    </p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="text-xs text-zinc-300">{formatCurrency(item.cost)}</p>
                    <p className="mt-1 text-xs text-zinc-500">Reference cost only</p>
                  </td>
                  <td className="px-4 py-4 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="5">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No item lines on this record."
                    description="This receiving record has no active item rows."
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
