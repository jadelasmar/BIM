import { useEffect, useState } from "react";
import { Edit3, RotateCcw, Save, X } from "../../../constants/icons";
import { Button, DateInput, EmptyState, useToast } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { RecordHistory } from "../../../components/common/RecordHistory";
import { DetailRow, Status, PanelHeader, SectionTitle } from "../../../components/common/display";
import { Field, TextInput } from "../../../components/common/forms";
import { productHref, EntityLink } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import { PrintNoteButton } from "../../../components/print/PrintNoteButton";
import { SignatureSection } from "../../../components/signature/SignatureSection";
import { groupGenericItems, ItemSerialText } from "../../../components/stock/genericUnits";
import { firstApiError } from "../../../utils/apiErrors";
import {
  clientReturnStatusLabel,
  clientReturnStatusClass,
  clientReturnResolutionLabel
} from "../../../utils/recordStatus";

export function ClientReturnRecordDetailPage({ data }) {
  const returnId = (data.currentPath || window.location.pathname).match(/\/operations\/client-returns\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionMessage, setCorrectionMessage] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    returnDate: "",
    receivedFrom: "",
    reason: "",
    notes: ""
  });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();

  const isCancelled = record?.status === "cancelled" || record?.isactive === false;
  const canEditClientReturn = Boolean(data.permissions?.canEditClientReturn);
  const canCancelClientReturn = Boolean(data.permissions?.canCancelClientReturn);

  useEffect(() => {
    const controller = new AbortController();

    async function loadClientReturn() {
      setLoading(true);
      setError("");
      setNotFound(false);
      try {
        const endpoint = data.api.clientReturnDetail.replace("{id}", returnId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (response.status === 404) {
          setNotFound(true);
          setRecord(null);
          return;
        }
        if (!response.ok) {
          throw new Error("Could not load client return record.");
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

    loadClientReturn();
    return () => controller.abort();
  }, [data.api.clientReturnDetail, returnId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      returnDate: record.return_date || "",
      receivedFrom: record.received_from || "",
      reason: record.reason || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveClientReturnCorrection() {
    if (!canEditClientReturn) return;
    setSavingCorrection(true);
    setCorrectionError("");
    setCorrectionMessage("");
    try {
      const endpoint = data.api.clientReturnDetail.replace("{id}", returnId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          return_date: correctionForm.returnDate,
          received_from: correctionForm.receivedFrom,
          reason: correctionForm.reason,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update client return record.");
      }
      setEditing(false);
      setCorrectionMessage("Client return details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function cancelClientReturnRecord() {
    if (!canCancelClientReturn) return;
    setCancelling(true);
    setCorrectionMessage("");
    try {
      if (!cancelReason.trim()) {
        throw new Error("Enter a cancellation reason.");
      }
      const endpoint = data.api.clientReturnDetail.replace("{id}", returnId).replace(/\/$/, "/cancel/");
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
        throw new Error(firstApiError(details) || "Could not cancel client return record.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setCorrectionMessage("Client return cancelled. Linked units were moved back to sold, and any linked repair record was cancelled too.");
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
          <a href={data.routes.clientReturnRecords} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to client returns
          </a>
          {record ? (
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="bim-page-title">{record.return_number}</h1>
              <Status status={clientReturnStatusLabel(record)} statusClass={clientReturnStatusClass(record)} />
              <Status status={clientReturnResolutionLabel(record.resolution)} statusClass={record.resolution} />
            </div>
          ) : (
            <h1 className="bim-page-title">Client Return Record</h1>
          )}
          <p className="bim-page-description">
            Client return is not a delivery cancellation and not a financial refund or credit.
          </p>
        </div>
        {record ? (
          <div className="flex flex-wrap items-center gap-3">
            <PrintNoteButton data={data} type="client_return" id={returnId} record={record} />
            {!isCancelled && canEditClientReturn ? (
              <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
            {!isCancelled && canCancelClientReturn ? (
              <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                <RotateCcw className="h-4 w-4" />
                Cancel Record
              </Button>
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
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading client return record...
        </div>
      ) : error ? (
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error}
        </div>
      ) : notFound ? (
        <EmptyState
          className="rounded-lg border border-nexus-line bg-nexus-panel"
          title="Client return record not found."
          description="The record may have been removed or you may not have access."
        />
      ) : record ? (
        <>
          {editing && canEditClientReturn ? (
            <ClientReturnCorrectionPanel
              form={correctionForm}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveClientReturnCorrection}
            />
          ) : null}

          {cancelOpen && canCancelClientReturn ? (
            <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel client return record</h2>
                  <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
                    Cancellation is only allowed while the returned units are still untouched. If the return sent a unit to repair, the linked repair record is cancelled too.
                  </p>
                </div>
                <Button type="button" variant="ghost" onClick={() => setCancelOpen(false)}>
                  <X className="h-4 w-4" />
                  Close
                </Button>
              </div>
              <div className="mt-4">
                <Field label="Cancellation reason" required>
                  <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Explain the client return mistake" />
                </Field>
              </div>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button type="button" variant="danger" loading={cancelling} onClick={cancelClientReturnRecord}>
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
              <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
                <SectionTitle title="Return Details" />
                <dl className="mt-4 divide-y divide-nexus-line">
                  <DetailRow label="Return Date" value={formatDate(record.return_date)} />
                  <DetailRow label="Original Delivery" value={record.delivery_number ? <EntityLink href={record.delivery ? `/operations/deliveries/${record.delivery}/` : null}>{record.delivery_number}</EntityLink> : "-"} />
                  <DetailRow
                    label="Client"
                    value={
                      record.client_id ? (
                        <a href={`/clients/${record.client_id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                          {record.client_name}
                        </a>
                      ) : (
                        record.client_name || record.customer_name || "-"
                      )
                    }
                  />
                  <DetailRow label="Received From" value={record.received_from || "-"} />
                  <DetailRow label="Reason" value={record.reason || "-"} />
                  <DetailRow label="Resolution" value={clientReturnResolutionLabel(record.resolution)} />
                  <DetailRow label="Received By" value={record.received_by_name || "-"} />
                  <DetailRow label="Notes" value={record.notes || "-"} />
                  {record.resolution === "repair" && record.repair_record_number ? (
                    <DetailRow
                      label="Repair Record"
                      value={
                        <a
                          href={`/operations/repairs/${record.repair_record_id}/`}
                          className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
                        >
                          {record.repair_record_number}
                        </a>
                      }
                    />
                  ) : null}
                  {record.resolution === "repair" && record.repair_record_number ? (
                    <DetailRow
                      label="Supplier"
                      value={record.repair_vendor_name || <Status status="No supplier assigned" statusClass="no_vendor" />}
                    />
                  ) : null}
                  {isCancelled ? (
                    <>
                      <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} />
                      <DetailRow label="Cancel Reason" value={record.cancel_reason || "-"} />
                    </>
                  ) : null}
                </dl>
              </section>

              <ClientReturnItemsTable items={record.items || []} />
            </div>

            <aside className="space-y-4">
              <section className="rounded-lg border border-nexus-line bg-nexus-panel">
                <PanelHeader title="Return Summary" />
                <dl className="divide-y divide-nexus-line p-4">
                  <DetailRow label="Return Date" value={formatDate(record.return_date)} />
                  <DetailRow label="Reference" value={record.return_number} />
                  <DetailRow label="Resolution" value={clientReturnResolutionLabel(record.resolution)} />
                  <DetailRow label="Status" value={clientReturnStatusLabel(record)} />
                  <DetailRow label="Units" value={record.total_units || 0} strong />
                </dl>
              </section>
            </aside>
          </div>
        </>
      ) : null}
      <SignatureSection data={data} type="client_return" id={returnId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="client_return" id={returnId} refreshKey={reloadKey} />
    </Shell>
  );
}

function ClientReturnCorrectionPanel({ form, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit client return details</h2>
          <p className="bim-page-description">
            Safe edits are limited to return date, received from, reason, and notes. The client comes from the unit's delivery and cannot be changed here.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Return Date" required>
          <DateInput value={form.returnDate} onChange={(value) => onFieldChange("returnDate", value)} />
        </Field>
        <Field label="Received From">
          <TextInput value={form.receivedFrom} onChange={(value) => onFieldChange("receivedFrom", value)} />
        </Field>
        <Field label="Reason">
          <TextInput value={form.reason} onChange={(value) => onFieldChange("reason", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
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

function ClientReturnItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Returned Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Original Delivery</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Current Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">
                    {item.delivery_number ? <EntityLink href={item.delivery ? `/operations/deliveries/${item.delivery}/` : null} className="font-normal">{item.delivery_number}</EntityLink> : "-"}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No returned units are linked to this record.
        </p>
      )}
    </section>
  );
}
