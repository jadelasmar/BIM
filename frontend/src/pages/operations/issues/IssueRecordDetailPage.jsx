import { useEffect, useState } from "react";
import { Edit3, RotateCcw, Save, X } from "../../../constants/icons";
import { Button, DateInput, useToast } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { RecordHistory } from "../../../components/common/RecordHistory";
import { DetailRow, Status, PanelHeader, SectionTitle } from "../../../components/common/display";
import { Field, TextInput } from "../../../components/common/forms";
import { productHref, EntityLink, PartyLink } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import {
  usePartyLookups,
  internalPartyPayload,
  InternalPartyPicker
} from "../../../components/party/partyPickers";
import { PrintNoteButton } from "../../../components/print/PrintNoteButton";
import { SignatureSection } from "../../../components/signature/SignatureSection";
import { groupGenericItems, ItemSerialText } from "../../../components/stock/genericUnits";
import { firstApiError } from "../../../utils/apiErrors";
import { issueStatusLabel } from "../../../utils/recordStatus";

export function IssueRecordDetailPage({ data }) {
  const issueId = (data.currentPath || window.location.pathname).match(/\/operations\/issues\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [returnReason, setReturnReason] = useState("");
  const [returning, setReturning] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    assignedToValue: "",
    reason: "",
    issueDate: "",
    expectedReturnDate: "",
    notes: ""
  });
  const { showError } = useToast();
  const canReturnIssue = Boolean(data.permissions?.canReturnIssue);
  const canEditIssue = Boolean(data.permissions?.canEditIssue);
  const partyLookups = usePartyLookups(data, { internalParties: true, enabled: editing });

  useEffect(() => {
    const controller = new AbortController();

    async function loadIssue() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.issueDetail.replace("{id}", issueId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Assignment record was not found." : "Could not load assignment record.");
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

    loadIssue();
    return () => controller.abort();
  }, [data.api.issueDetail, issueId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      assignedToValue: String(record.assigned_to || ""),
      reason: record.reason || "",
      issueDate: record.issue_date || "",
      expectedReturnDate: record.expected_return_date || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveIssueCorrection() {
    if (!canEditIssue) return;
    setSavingCorrection(true);
    setCorrectionError("");
    try {
      const endpoint = data.api.issueDetail.replace("{id}", issueId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...internalPartyPayload(correctionForm.assignedToValue, partyLookups.internalParties, {
            idKey: "assigned_to",
            nameKey: "assigned_to_name_input",
            kindKey: "assigned_to_kind_input"
          }),
          reason: correctionForm.reason,
          issue_date: correctionForm.issueDate,
          expected_return_date: correctionForm.expectedReturnDate || null,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update assignment record.");
      }
      setEditing(false);
      setMessage("Assignment details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function returnIssue() {
    if (!canReturnIssue) return;
    setReturning(true);
    setMessage("");
    try {
      if (!returnReason.trim()) {
        throw new Error("Enter a return reason.");
      }
      const endpoint = data.api.issueDetail.replace("{id}", issueId).replace(/\/$/, "/return/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ return_reason: returnReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not return assignment.");
      }
      setReturnReason("");
      setMessage("Assignment returned. Linked units were moved back to available stock.");
      setReloadKey((current) => current + 1);
    } catch (returnSaveError) {
      showError(returnSaveError.message);
    } finally {
      setReturning(false);
    }
  }

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-panel border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading assignment record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Assignment record was not found."}
        </div>
      </Shell>
    );
  }

  const isActive = record.status === "active";

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/issues/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to assignments
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.issue_number}</h1>
            <Status status={issueStatusLabel(record)} statusClass={record.status} />
            {record.is_overdue ? <Status status="Overdue" statusClass="overdue" /> : null}
          </div>
          <p className="bim-page-description">Assigned units must be returned before delivery.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PrintNoteButton data={data} type="issue" id={issueId} record={record} />
          {isActive && canEditIssue ? (
            <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
              <Edit3 className="h-4 w-4" />
              Edit Details
            </Button>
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
          {editing && canEditIssue ? (
            <IssueCorrectionPanel
              form={correctionForm}
              lookups={partyLookups}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveIssueCorrection}
            />
          ) : null}

          <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Assignment Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Assignment Date" value={formatDate(record.issue_date)} />
              <DetailRow label="Expected Return Date" value={formatDate(record.expected_return_date)} />
              <DetailRow label="Assigned To" value={<PartyLink party={record.assigned_to_party} />} />
              {record.from_reservation ? (
                <DetailRow
                  label="From Reservation"
                  value={
                    <a href={`/operations/reservations/${record.from_reservation}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                      {record.from_reservation_number}
                    </a>
                  }
                />
              ) : null}
              <DetailRow label="Reason" value={record.reason || "-"} />
              <DetailRow label="Assigned By" value={record.issued_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
              {record.returned_date ? <DetailRow label="Returned Date" value={formatDate(record.returned_date)} /> : null}
              {record.return_reason ? <DetailRow label="Return Reason" value={record.return_reason} /> : null}
            </dl>
          </section>

          <IssueItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Assignment Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.issue_number} />
              <DetailRow label="Status" value={issueStatusLabel(record)} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>

          {canReturnIssue ? (
          <section className="rounded-panel border border-nexus-line bg-nexus-panel p-4">
            <h2 className="bim-section-title">Return Assignment</h2>
            <p className="mt-3 text-sm text-zinc-500">
              Return only when all linked units are back and still untouched assigned units.
            </p>
            <div className="mt-4">
              <Field label="Return Reason" required>
                <TextInput
                  value={returnReason}
                  onChange={setReturnReason}
                  placeholder="Why is this assignment being returned?"
                  disabled={!isActive}
                />
              </Field>
            </div>
            <Button type="button" onClick={returnIssue} disabled={!isActive || returning} className="mt-4 w-full" variant="primary">
              <RotateCcw className="h-4 w-4" />
              {returning ? "Returning..." : "Return Assignment"}
            </Button>
          </section>
          ) : null}
        </aside>
      </div>
      <SignatureSection data={data} type="issue" id={issueId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="issue" id={issueId} refreshKey={reloadKey} />
    </Shell>
  );
}

function IssueCorrectionPanel({ form, lookups, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit assignment details</h2>
          <p className="bim-page-description">
            Safe edits are limited to assigned to, reason, dates, and notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Assignment Date" required>
          <DateInput value={form.issueDate} onChange={(value) => onFieldChange("issueDate", value)} />
        </Field>
        <Field label="Expected Return Date">
          <DateInput
            value={form.expectedReturnDate}
            min={form.issueDate}
            onChange={(value) => onFieldChange("expectedReturnDate", value)}
          />
        </Field>
        <InternalPartyPicker
          label="Assigned To"
          required
          value={form.assignedToValue}
          onChange={(value) => onFieldChange("assignedToValue", value)}
          parties={lookups.internalParties}
          setParties={lookups.setInternalParties}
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

function IssueItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Assigned Units" badge={`${formatCount(items.length)} units`} />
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
          No assigned units are linked to this record.
        </p>
      )}
    </section>
  );
}
