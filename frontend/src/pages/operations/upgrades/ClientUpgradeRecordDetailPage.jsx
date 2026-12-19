import { useEffect, useState } from "react";
import { Edit3, RotateCcw, Save, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { Button, useToast } from "../../../components/ui";
import { formatDate, todayLocal } from "../../../utils/formatters";
import { RecordHistory } from "../../../components/common/RecordHistory";
import { DetailRow, Status, SectionTitle } from "../../../components/common/display";
import { Field, TextInput } from "../../../components/common/forms";
import { EntityLink } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import { usePartyLookups } from "../../../components/party/partyPickers";
import {
  upgradeStatusLabel,
  upgradeTime,
  AddToCalendarLink,
  UpdaterLink
} from "../../../components/upgrades/UpgradeTable";
import { firstApiError } from "../../../utils/apiErrors";
import {
  clientUpgradePayload,
  clientUpgradeValidation,
  useUpgradeChoices,
  UpgradeFormFields,
  EMPTY_UPGRADE_FORM
} from "./upgradeForm";
import { ClientMarkers } from "../../../components/common/ClientMarkers";

export function ClientUpgradeRecordDetailPage({ data }) {
  const upgradeId = (data.currentPath || window.location.pathname).match(/\/operations\/upgrades\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [form, setForm] = useState(EMPTY_UPGRADE_FORM);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();
  const canEdit = Boolean(data.permissions?.canEditClientUpgrade);
  const canCancel = Boolean(data.permissions?.canCancelClientUpgrade);
  const partyLookups = usePartyLookups(data, { clients: true, enabled: editing });
  const choices = useUpgradeChoices(data, record);
  const wantsMarkUpgraded = new URLSearchParams(window.location.search).get("upgraded") === "1";

  useEffect(() => {
    const controller = new AbortController();

    async function loadUpgrade() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(data.api.clientUpgradeDetail.replace("{id}", upgradeId), {
          signal: controller.signal
        });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Client upgrade record was not found." : "Could not load client upgrade record.");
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

    loadUpgrade();
    return () => controller.abort();
  }, [data.api.clientUpgradeDetail, upgradeId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setForm({
      status: record.status === "cancelled" ? "needs_upgrade" : record.status,
      upgradeDate: record.upgrade_date || "",
      upgradeTime: upgradeTime(record),
      client: record.client ? String(record.client) : "",
      updater: record.updater ? String(record.updater) : "",
      assignedTo: record.assigned_to ? String(record.assigned_to) : "",
      notes: record.notes || ""
    });
  }, [record]);

  // "Mark Upgraded" in the list lands here with the edit panel already open and
  // set to Upgraded, dated today (the day it is clicked), replacing any planned
  // date -- that date was only the plan.
  useEffect(() => {
    if (record && wantsMarkUpgraded && canEdit && record.status === "needs_upgrade") {
      setEditing(true);
      setForm((current) => ({
        ...current,
        status: "upgraded",
        upgradeDate: todayLocal()
      }));
    }
  }, [record, wantsMarkUpgraded, canEdit]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function changeStatus(status) {
    // Moving a record that is not upgraded yet to Upgraded dates it today, replacing
    // the planned date. A record that was already upgraded keeps its date.
    setForm((current) => ({
      ...current,
      status,
      upgradeDate:
        status === "upgraded" && record?.status !== "upgraded" ? todayLocal() : current.upgradeDate
    }));
  }

  async function saveEdit() {
    if (!canEdit) return;
    setSaving(true);
    setEditError("");
    try {
      const problem = clientUpgradeValidation(form);
      if (problem) throw new Error(problem);
      const response = await fetch(data.api.clientUpgradeDetail.replace("{id}", upgradeId), {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(clientUpgradePayload(form, partyLookups.clients))
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update client upgrade.");
      }
      setEditing(false);
      setMessage("Client upgrade updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setEditError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  async function cancelUpgrade() {
    if (!canCancel) return;
    setCancelling(true);
    setMessage("");
    try {
      if (!cancelReason.trim()) throw new Error("Enter a cancellation reason.");
      const endpoint = data.api.clientUpgradeDetail.replace("{id}", upgradeId).replace(/\/$/, "/cancel/");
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
        throw new Error(firstApiError(details) || "Could not cancel client upgrade.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setMessage("Client upgrade record cancelled.");
      setReloadKey((current) => current + 1);
    } catch (cancelError) {
      showError(cancelError.message);
    } finally {
      setCancelling(false);
    }
  }

  // Reloading after a save keeps the page on screen.
  if (loading && !record) {
    return (
      <Shell data={data}>
        <div className="rounded-panel border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading client upgrade record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Client upgrade record was not found."}
        </div>
      </Shell>
    );
  }

  const isOpen = record.status !== "cancelled";
  const isUpgraded = record.status === "upgraded";

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/upgrades/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to client upgrades
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.client_name} <ClientMarkers id={record.client} /></h1>
            <Status status={upgradeStatusLabel(record)} statusClass={record.status} />
            {record.due_group === "overdue" ? <Status status="Overdue" statusClass="overdue" /> : null}
          </div>
          <p className="bim-page-description">{record.upgrade_number}</p>
          {record.status === "needs_upgrade" && !record.upgrade_date ? (
            <p className="mt-1 text-xs text-zinc-400">Set a planned date to add this upgrade to your calendar.</p>
          ) : null}
        </div>
        {isOpen ? (
          <div className="flex flex-wrap items-center gap-3">
            <AddToCalendarLink data={data} record={record} />
            {canEdit && !isUpgraded ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditing(true);
                  changeStatus("upgraded");
                }}
              >
                <Icon name="check-circle-2" className="h-4 w-4" />
                Mark as Upgraded
              </Button>
            ) : null}
            {canEdit ? (
              <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
            {canCancel ? (
              <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                <RotateCcw className="h-4 w-4" />
                Cancel Record
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      {editing && canEdit && isOpen ? (
        <section className="mb-5 rounded-panel border border-nexus-line bg-nexus-panel p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="bim-section-title">Edit upgrade details</h2>
              <p className="bim-page-description">Every field on this record can be corrected.</p>
            </div>
            <Button type="button" variant="ghost" onClick={() => { setEditing(false); setEditError(""); }}>
              <X className="h-4 w-4" />
              Close
            </Button>
          </div>
          <div className="mt-5">
            <UpgradeFormFields data={data} form={form} onField={updateField} onStatus={changeStatus} partyLookups={partyLookups} choices={choices} />
          </div>
          {editError ? <p className="mt-4 text-sm font-semibold text-[var(--tone-red-text)]">{editError}</p> : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <Button type="button" variant="primary" loading={saving} onClick={saveEdit}>
              <Save className="h-4 w-4" />
              Save Details
            </Button>
            <Button type="button" variant="secondary" onClick={() => { setEditing(false); setEditError(""); }}>
              Cancel
            </Button>
          </div>
        </section>
      ) : null}

      {cancelOpen && canCancel && isOpen ? (
        <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
          <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel upgrade record</h2>
          <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
            Cancel only if this entry was added by mistake. The record is kept, marked as cancelled.
          </p>
          <div className="mt-4">
            <Field label="Cancellation reason" required>
              <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Why is this record being cancelled?" />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button type="button" variant="danger" loading={cancelling} onClick={cancelUpgrade}>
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
        <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
          <SectionTitle title="Upgrade Details" />
          <dl className="mt-4 divide-y divide-nexus-line">
            <DetailRow label={isUpgraded ? "Upgrade Date" : "Planned Date"} value={record.upgrade_date ? formatDate(record.upgrade_date) : "-"} />
            {isUpgraded ? null : <DetailRow label="Planned Time" value={upgradeTime(record) || "-"} />}
            <DetailRow
              label="Client"
              strong
              value={<EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name}</EntityLink>}
            />
            <DetailRow label="Status" value={upgradeStatusLabel(record)} highlight />
            <DetailRow label="Updater" value={<UpdaterLink data={data} id={record.updater} number={record.updater_number} />} />
            <DetailRow label="Assigned To" value={record.assigned_to_name || "-"} />
            <DetailRow label="Notes" value={record.notes || "-"} />
            {!isOpen ? <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} /> : null}
            {!isOpen ? <DetailRow label="Cancel Reason" value={record.cancel_reason || "-"} /> : null}
          </dl>
        </section>

        <aside className="rounded-panel border border-nexus-line bg-nexus-panel p-4 xl:self-start">
          <h2 className="bim-section-title">Activity</h2>
          <dl className="divide-y divide-nexus-line pt-2">
            <DetailRow label="Reference" value={record.upgrade_number} />
            <DetailRow label="Added By" value={record.created_by_name || "-"} />
            <DetailRow label="Added On" value={formatDate(record.crdate)} />
          </dl>
        </aside>
      </div>
      <RecordHistory data={data} type="client_upgrade" id={upgradeId} refreshKey={reloadKey} />
    </Shell>
  );
}
