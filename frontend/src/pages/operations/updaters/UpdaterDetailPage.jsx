import { useEffect, useState } from "react";
import { Edit3, Plus, Save } from "../../../constants/icons";
import { Button } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { RecordHistory } from "../../../components/common/RecordHistory";
import { DetailRow, PanelHeader, SectionTitle } from "../../../components/common/display";
import { Shell } from "../../../components/layout/Shell";
import { UpgradeTable } from "../../../components/upgrades/UpgradeTable";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import { firstApiError } from "../../../utils/apiErrors";
import { updaterPayload, UpdaterFormFields } from "./CreateUpdaterPage";
import { updaterActiveStatus } from "./UpdaterRecordsPage";

const UPDATER_CLIENT_GROUPS = [
  ["overdue", "Overdue", ["overdue"]],
  ["planned", "Planned", ["today", "week", "later"]],
  ["upgraded", "Upgraded", ["upgraded"]],
  ["cancelled", "Cancelled", ["cancelled"]]
];

export function updaterIdFromPath(data) {
  return (data.currentPath || window.location.pathname).match(/\/operations\/updaters\/(\d+)\//)?.[1];
}

export function UpdaterDetailPage({ data }) {
  const updaterId = updaterIdFromPath(data);
  const canEdit = Boolean(data.permissions?.canEditUpdater);
  const canViewUpgrades = Boolean(data.permissions?.canViewClientUpgrade);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ releaseDate: "", number: "", notes: "", isactive: true });
  const detail = useUpgradeResource(
    data.api.updaterDetail.replace("{id}", updaterId),
    "Updater was not found.",
    reloadKey
  );
  const upgrades = useUpgradeResource(
    canViewUpgrades ? `${data.api.clientUpgrades}?updater=${updaterId}` : "",
    "Could not load the clients for this updater."
  );
  const updater = detail.value;

  useEffect(() => {
    if (!updater) return;
    setForm({
      releaseDate: updater.release_date || "",
      number: updater.number,
      notes: updater.notes || "",
      isactive: updater.isactive
    });
  }, [updater]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveEdit() {
    setSaving(true);
    setEditError("");
    try {
      if (!form.number.trim()) throw new Error("Enter the updater number.");
      const response = await fetch(data.api.updaterDetail.replace("{id}", updaterId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify({ ...updaterPayload(form), isactive: form.isactive })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update the updater.");
      }
      setEditing(false);
      setMessage("Updater saved.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setEditError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  if (!updater) {
    return (
      <Shell data={data}>
        <div className="rounded-panel border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          {detail.error || "Loading updater..."}
        </div>
      </Shell>
    );
  }

  const records = upgrades.value || [];
  const groups = UPDATER_CLIENT_GROUPS.map(([key, label, dueGroups]) => ({
    key,
    label,
    rows: records.filter((record) => dueGroups.includes(record.due_group))
  }));

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.updaters} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to updaters
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">Updater {updater.number}</h1>
            {updaterActiveStatus(updater)}
          </div>
          <p className="bim-page-description">Every client with this updater and where it stands.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canEdit ? (
            <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
              <Edit3 className="h-4 w-4" />
              Edit Details
            </Button>
          ) : null}
          {data.permissions?.canPlanRollout && updater.isactive ? (
            <Button as="a" href={`/operations/updaters/${updater.id}/rollout/`} variant="primary">
              <Plus className="h-4 w-4" />
              Plan Rollout
            </Button>
          ) : null}
        </div>
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      {editing && canEdit ? (
        <section className="mb-5 rounded-panel border border-nexus-line bg-nexus-panel p-5">
          <h2 className="bim-section-title">Edit updater details</h2>
          <div className="mt-5">
            <UpdaterFormFields form={form} onField={updateField} showActive />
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

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
          <SectionTitle title="Updater Details" />
          <dl className="mt-4 divide-y divide-nexus-line">
            <DetailRow label="Release Date" value={formatDate(updater.release_date)} />
            <DetailRow label="Updater Number" value={updater.number} strong />
            <DetailRow label="Active" value={updater.isactive ? "Yes" : "No"} />
            <DetailRow label="Notes" value={updater.notes || "-"} />
          </dl>
        </section>
        <aside className="rounded-panel border border-nexus-line bg-nexus-panel p-4 xl:self-start">
          <h2 className="bim-section-title">Activity</h2>
          <dl className="divide-y divide-nexus-line pt-2">
            <DetailRow label="Added By" value={updater.created_by_name || "-"} />
            <DetailRow label="Added On" value={formatDate(updater.crdate)} />
          </dl>
        </aside>
      </div>

      {canViewUpgrades ? (
        <section className="mt-5 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel" aria-label="Clients">
          <PanelHeader title="Clients" badge={records.length ? formatCount(records.length) : null} />
          <div className="border-t border-nexus-line">
            <UpgradeTable
              data={data}
              groups={records.length ? groups : []}
              showUpdater={false}
              loading={upgrades.loading}
              error={upgrades.error}
              empty={{ title: "No clients have this updater yet.", description: "Plan Rollout adds the clients that need it." }}
            />
          </div>
        </section>
      ) : null}
      <RecordHistory data={data} type="updater" id={updaterId} refreshKey={reloadKey} />
    </Shell>
  );
}
