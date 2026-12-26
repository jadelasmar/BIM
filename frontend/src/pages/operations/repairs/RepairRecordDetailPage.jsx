import { useEffect, useState } from "react";
import { Edit3, RotateCcw, Save, X } from "../../../constants/icons";
import { Button, DateInput, useToast } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { PrintNoteButton } from "../../../components/print/PrintNoteButton";
import { SignatureSection } from "../../../components/signature/SignatureSection";
import { RecordHistory } from "../../../components/common/RecordHistory";
import { SearchableCreatableSelect } from "../../../components/common/SearchableCreatableSelect";
import { DetailRow, Status, PanelHeader, SectionTitle } from "../../../components/common/display";
import { Field, TextInput, SelectInput } from "../../../components/common/forms";
import { productHref, EntityLink, PartyLink } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import {
  usePartyLookups,
  supplierPayload,
  pendingNamedPartyCreator,
  repairVendorParty
} from "../../../components/party/partyPickers";
import { groupGenericItems, ItemSerialText } from "../../../components/stock/genericUnits";
import { firstApiError } from "../../../utils/apiErrors";
import { repairStatusLabel } from "../../../utils/recordStatus";

export function RepairRecordDetailPage({ data }) {
  const repairId = (data.currentPath || window.location.pathname).match(/\/operations\/repairs\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [resolution, setResolution] = useState("available");
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [resolving, setResolving] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    repairDate: "",
    vendorValue: "",
    repairReason: "",
    notes: ""
  });
  const { showError } = useToast();
  const canResolveRepair = Boolean(data.permissions?.canResolveRepair);
  const canEditRepair = Boolean(data.permissions?.canEditRepair);
  const partyLookups = usePartyLookups(data, { suppliers: true, enabled: editing });
  // A client's own item can only be closed by handing it back to the client.
  const hasClientOwnedItems = (record?.items || []).some((item) => item.is_client_owned);
  useEffect(() => {
    if (hasClientOwnedItems) setResolution("sold");
  }, [hasClientOwnedItems]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadRepair() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.repairDetail.replace("{id}", repairId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Repair record was not found." : "Could not load repair record.");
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

    loadRepair();
    return () => controller.abort();
  }, [data.api.repairDetail, repairId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      repairDate: record.repair_date || "",
      vendorValue: String(record.vendor || ""),
      repairReason: record.repair_reason || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveRepairCorrection() {
    if (!canEditRepair) return;
    setSavingCorrection(true);
    setCorrectionError("");
    try {
      const endpoint = data.api.repairDetail.replace("{id}", repairId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          repair_date: correctionForm.repairDate,
          ...supplierPayload(correctionForm.vendorValue, partyLookups.suppliers, "vendor", "vendor_name_input"),
          repair_reason: correctionForm.repairReason,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update repair record.");
      }
      setEditing(false);
      setMessage("Repair details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function resolveRepair() {
    if (!canResolveRepair) return;
    setResolving(true);
    setMessage("");
    try {
      if (!resolutionNotes.trim()) {
        throw new Error("Enter resolution notes.");
      }
      const endpoint = data.api.repairDetail.replace("{id}", repairId).replace(/\/$/, "/resolve/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          resolution,
          resolution_notes: resolutionNotes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not resolve repair.");
      }
      setResolutionNotes("");
      setMessage(
        resolution === "available"
          ? "Repair resolved. Linked repair units were moved back to available stock."
          : resolution === "sold"
          ? "Repair resolved. Linked units were returned to the original client and a warranty return delivery was recorded."
          : "Repair resolved. Linked repair units were made inactive."
      );
      setReloadKey((current) => current + 1);
    } catch (resolveSaveError) {
      showError(resolveSaveError.message);
    } finally {
      setResolving(false);
    }
  }

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-panel border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading repair record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Repair record was not found."}
        </div>
      </Shell>
    );
  }

  const isActive = record.status === "active";

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/repairs/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to repairs
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.repair_number}</h1>
            <Status status={repairStatusLabel(record)} statusClass={record.status === "resolved" ? record.resolution || "available" : "repair"} />
            {isActive && !record.vendor ? <Status status="No supplier assigned" statusClass="no_vendor" /> : null}
          </div>
          <p className="bim-page-description">Reserved, issued, and sold units must use their own workflows before repair.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
        <PrintNoteButton data={data} type="repair" id={repairId} record={record} />
        {isActive && canEditRepair ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
              <Edit3 className="h-4 w-4" />
              Edit Details
            </Button>
          </div>
        ) : null}
        </div>
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      {record.client_return && record.source_party ? (
        <div className="mb-4 rounded-panel border border-nexus-line bg-nexus-panel px-4 py-3 text-sm text-zinc-300">
          Warranty repair for{" "}
          <EntityLink href={`/clients/${record.source_party.id}/`}>{record.source_party.name}</EntityLink>
          , returned under{" "}
          <a href={`/operations/client-returns/${record.client_return}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            {record.client_return_number}
          </a>
          .
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {editing && canEditRepair ? (
            <RepairCorrectionPanel
              form={correctionForm}
              lookups={partyLookups}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveRepairCorrection}
            />
          ) : null}

          <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Repair Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Repair Date" value={formatDate(record.repair_date)} />
              <DetailRow
                label="Supplier"
                value={<PartyLink party={repairVendorParty(record)} fallback="Not assigned" />}
              />
              <DetailRow label="Source" value={record.source_label || "-"} />
              {record.source_party ? (
                <DetailRow label="Came From" value={<PartyLink party={record.source_party} />} />
              ) : null}
              {record.return_delivery_number ? (
                <DetailRow
                  label="Returned To Client Under"
                  value={
                    <a
                      href={`/operations/deliveries/${record.return_delivery_id}/`}
                      className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
                    >
                      {record.return_delivery_number}
                    </a>
                  }
                />
              ) : null}
              <DetailRow label="Reason" value={record.repair_reason || "-"} />
              <DetailRow label="Sent By" value={record.sent_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
              {record.client_return_number ? (
                <DetailRow
                  label="Originated From"
                  value={
                    <a
                      href={`/operations/client-returns/${record.client_return}/`}
                      className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
                    >
                      {record.client_return_number}
                    </a>
                  }
                />
              ) : null}
              {record.resolved_date ? <DetailRow label="Resolved Date" value={formatDate(record.resolved_date)} /> : null}
              {record.resolution ? <DetailRow label="Resolution" value={record.resolution} /> : null}
              {record.resolution_notes ? <DetailRow label="Resolution Notes" value={record.resolution_notes} /> : null}
            </dl>
          </section>

          <RepairItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Repair Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.repair_number} />
              <DetailRow label="Status" value={repairStatusLabel(record)} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>

          {canResolveRepair ? (
          <section className="rounded-panel border border-nexus-line bg-nexus-panel p-4">
            <h2 className="bim-section-title">Resolve Repair</h2>
            <p className="mt-3 text-sm text-zinc-500">
              Resolve only when all linked units are still untouched repair units.
            </p>
            <div className="mt-4 space-y-4">
              <Field label="Resolution" required>
                <SelectInput
                  value={resolution}
                  onChange={setResolution}
                  options={
                    hasClientOwnedItems
                      ? [["sold", "Return to client"]]
                      : [
                          ["available", record.client_return_number ? "Return to stock" : "Return to available"],
                          ["inactive", "Deactivate unit"],
                          ...(record.client_return_number ? [["sold", "Return to original client"]] : [])
                        ]
                  }
                  disabled={!isActive}
                />
              </Field>
              <Field label="Resolution Notes" required>
                <TextInput
                  value={resolutionNotes}
                  onChange={setResolutionNotes}
                  placeholder="How was this repair resolved?"
                  disabled={!isActive}
                />
              </Field>
            </div>
            <Button type="button" onClick={resolveRepair} disabled={!isActive || resolving} className="mt-4 w-full" variant="primary">
              <RotateCcw className="h-4 w-4" />
              {resolving ? "Resolving..." : "Resolve Repair"}
            </Button>
          </section>
          ) : null}
        </aside>
      </div>
      <SignatureSection data={data} type="repair" id={repairId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="repair" id={repairId} refreshKey={reloadKey} />
    </Shell>
  );
}

function RepairCorrectionPanel({ form, lookups, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit repair details</h2>
          <p className="bim-page-description">
            Safe edits are limited to repair date, supplier, reason, and notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Repair Date" required>
          <DateInput value={form.repairDate} onChange={(value) => onFieldChange("repairDate", value)} />
        </Field>
        <SearchableCreatableSelect
          label="Supplier"
          required
          value={form.vendorValue}
          onChange={(value) => onFieldChange("vendorValue", value)}
          options={lookups.suppliers}
          onCreate={pendingNamedPartyCreator(lookups.suppliers, lookups.setSuppliers)}
          placeholder="Search or create supplier..."
        />
        <Field label="Reason" required>
          <TextInput value={form.repairReason} onChange={(value) => onFieldChange("repairReason", value)} />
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

function RepairItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Repair Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Unit ID</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white">
                    <EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink>
                    {item.is_client_owned ? (
                      <span className="ml-2 rounded border border-nexus-line px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                        Client item
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || item.resolution_notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No repair units are linked to this record.
        </p>
      )}
    </section>
  );
}
