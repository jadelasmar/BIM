import { useEffect, useState } from "react";
import { Edit3, RotateCcw, Save, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { Button, useToast } from "../../../components/ui";
import { workflowMeta } from "../../../constants/uiRegistry";
import { formatCount, formatDate } from "../../../utils/formatters";
import { PrintNoteButton } from "../../../components/print/PrintNoteButton";
import { SignatureSection } from "../../../components/signature/SignatureSection";
import { RecordHistory } from "../../../components/common/RecordHistory";
import { DetailRow, Status, PanelHeader, SectionTitle } from "../../../components/common/display";
import { Field, TextInput } from "../../../components/common/forms";
import { productHref, EntityLink, ClientRequestLinksRow, PartyLink } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import {
  usePartyLookups,
  ReservedForPicker,
  reservedForPayload
} from "../../../components/party/partyPickers";
import { groupGenericItems, ItemSerialText } from "../../../components/stock/genericUnits";
import { firstApiError } from "../../../utils/apiErrors";
import { reservationStatusLabel, reservationStatusClass } from "../../../utils/recordStatus";

export function ReservationRecordDetailPage({ data }) {
  const reservationId = (data.currentPath || window.location.pathname).match(/\/operations\/reservations\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [releaseReason, setReleaseReason] = useState("");
  const [releasing, setReleasing] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    reservedForType: "client",
    reservedForValue: "",
    reason: "",
    notes: ""
  });
  const { showError } = useToast();
  const canReleaseReservation = Boolean(data.permissions?.canReleaseReservation);
  const canEditReservation = Boolean(data.permissions?.canEditReservation);
  const canCreateDelivery = Boolean(data.permissions?.canCreateDelivery);
  const partyLookups = usePartyLookups(data, {
    clients: true,
    suppliers: true,
    internalParties: true,
    enabled: editing
  });

  useEffect(() => {
    const controller = new AbortController();

    async function loadReservation() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.reservationDetail.replace("{id}", reservationId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Reservation record was not found." : "Could not load reservation record.");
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

    loadReservation();
    return () => controller.abort();
  }, [data.api.reservationDetail, reservationId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      reservedForType: record.reserved_for_type || "client",
      reservedForValue: String(
        record.reserved_for_client || record.reserved_for_supplier || record.reserved_for_internal || ""
      ),
      reason: record.reason || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveReservationCorrection() {
    if (!canEditReservation) return;
    setSavingCorrection(true);
    setCorrectionError("");
    try {
      const endpoint = data.api.reservationDetail.replace("{id}", reservationId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...reservedForPayload(
            correctionForm.reservedForType,
            correctionForm.reservedForValue,
            partyLookups
          ),
          reason: correctionForm.reason,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update reservation record.");
      }
      setEditing(false);
      setMessage("Reservation details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function releaseReservation() {
    if (!canReleaseReservation) return;
    setReleasing(true);
    setMessage("");
    try {
      if (!releaseReason.trim()) {
        throw new Error("Enter a release reason.");
      }
      const endpoint = data.api.reservationDetail.replace("{id}", reservationId).replace(/\/$/, "/release/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ release_reason: releaseReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not release reservation.");
      }
      setReleaseReason("");
      setMessage("Reservation released. Linked reserved units were moved back to available stock.");
      setReloadKey((current) => current + 1);
    } catch (releaseSaveError) {
      showError(releaseSaveError.message);
    } finally {
      setReleasing(false);
    }
  }

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-panel border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading reservation record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Reservation record was not found."}
        </div>
      </Shell>
    );
  }

  const isActive = record.status === "active";
  const canDeliverReservation = canCreateDelivery && isActive && record.reserved_for_type === "client";
  // Staff items are assigned, never delivered. Assigning also releases the hold,
  // so it needs both sets of permissions.
  const canAssignReservation =
    Boolean(data.permissions?.canCreateIssue) && canReleaseReservation && isActive && record.reserved_for_type === "internal";
  const nextStep = {
    client: {
      description: "Deliver reserved stock to the client directly, or release it back to available stock.",
      releaseHint: " To sell them to the client, use Create Delivery instead."
    },
    internal: {
      description: "Assign reserved stock to the employee, or release it back to available stock.",
      releaseHint: " To hand them to the employee, use Assign instead."
    }
  }[record.reserved_for_type] || {
    description: "Release reserved stock back to available stock when the hold is no longer needed.",
    releaseHint: ""
  };

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/reservations/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to reservations
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.reservation_number}</h1>
            <Status status={reservationStatusLabel(record)} statusClass={reservationStatusClass(record)} />
          </div>
          <p className="bim-page-description">{nextStep.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
        <PrintNoteButton data={data} type="reservation" id={reservationId} record={record} />
        {isActive && (canEditReservation || canDeliverReservation || canAssignReservation) ? (
          <div className="flex flex-wrap items-center gap-3">
            {canDeliverReservation ? (
              <Button as="a" href={`/operations/deliveries/new/?reservation=${record.id}`} variant="outline">
                <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                Create Delivery
              </Button>
            ) : null}
            {canAssignReservation ? (
              <Button as="a" href={`/operations/issues/new/?reservation=${record.id}`} variant="outline">
                <Icon name={workflowMeta.create_issue.icon} className="h-4 w-4" />
                Assign
              </Button>
            ) : null}
            {canEditReservation ? (
              <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
          </div>
        ) : null}
        </div>
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {editing && canEditReservation ? (
            <ReservationCorrectionPanel
              form={correctionForm}
              lookups={partyLookups}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveReservationCorrection}
            />
          ) : null}

          <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Reservation Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Reserved Date" value={formatDate(record.reserved_at)} />
              <DetailRow label="Reserved For" value={<PartyLink party={record.reserved_for_party} />} />
              <DetailRow label="Reason" value={record.reason || "-"} />
              <ClientRequestLinksRow requests={record.client_requests} />
              <DetailRow label="Reserved By" value={record.reserved_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
              {record.released_at ? <DetailRow label="Released Date" value={formatDate(record.released_at)} /> : null}
              {record.release_reason ? <DetailRow label="Release Reason" value={record.release_reason} /> : null}
              {record.delivery ? (
                <DetailRow
                  label="Delivery"
                  value={
                    <a href={`/operations/deliveries/${record.delivery.id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                      {record.delivery.delivery_number}
                    </a>
                  }
                />
              ) : null}
              {record.assignment ? (
                <DetailRow
                  label="Assignment"
                  value={
                    <a href={`/operations/issues/${record.assignment.id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                      {record.assignment.issue_number}
                    </a>
                  }
                />
              ) : null}
            </dl>
          </section>

          <ReservationItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Reservation Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.reservation_number} />
              <DetailRow label="Status" value={reservationStatusLabel(record)} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>

          {canReleaseReservation ? (
          <section className="rounded-panel border border-nexus-line bg-nexus-panel p-4">
            <h2 className="bim-section-title">Release Reservation</h2>
            <p className="mt-3 text-sm text-zinc-500">
              Release only when this hold is no longer needed. Units return to available stock.{nextStep.releaseHint}
            </p>
            <div className="mt-4">
              <Field label="Release Reason" required>
                <TextInput
                  value={releaseReason}
                  onChange={setReleaseReason}
                  placeholder="Why is this reservation being released?"
                  disabled={!isActive}
                />
              </Field>
            </div>
            <Button type="button" onClick={releaseReservation} disabled={!isActive || releasing} className="mt-4 w-full" variant="primary">
              <RotateCcw className="h-4 w-4" />
              {releasing ? "Releasing..." : "Release Reservation"}
            </Button>
          </section>
          ) : null}
        </aside>
      </div>
      <SignatureSection data={data} type="reservation" id={reservationId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="reservation" id={reservationId} refreshKey={reloadKey} />
    </Shell>
  );
}

function ReservationCorrectionPanel({ form, lookups, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit reservation details</h2>
          <p className="bim-page-description">
            Safe edits are limited to who it is reserved for, reason, and notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <ReservedForPicker
          type={form.reservedForType}
          onTypeChange={(value) => onFieldChange("reservedForType", value)}
          value={form.reservedForValue}
          onValueChange={(value) => onFieldChange("reservedForValue", value)}
          clients={lookups.clients}
          suppliers={lookups.suppliers}
          internalParties={lookups.internalParties}
          setInternalParties={lookups.setInternalParties}
          setClients={lookups.setClients}
          setSuppliers={lookups.setSuppliers}
        />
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

function ReservationItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Reserved Units" badge={`${formatCount(items.length)} units`} />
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
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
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
          No reserved units are linked to this record.
        </p>
      )}
    </section>
  );
}
