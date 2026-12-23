import { useState } from "react";
import { X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { useToast } from "../../../components/ui";
import { formatDate, todayLocal } from "../../../utils/formatters";
import { DetailRow } from "../../../components/common/display";
import { FormSection, SavingOverlay } from "../../../components/common/forms";
import { Shell } from "../../../components/layout/Shell";
import { usePartyLookups } from "../../../components/party/partyPickers";
import { firstApiError } from "../../../utils/apiErrors";
import { navigateAfterDelay } from "../../../utils/navigation";
import {
  clientUpgradePayload,
  clientUpgradeValidation,
  useUpgradeChoices,
  UpgradeFormFields,
  EMPTY_UPGRADE_FORM
} from "./upgradeForm";
import { ClientMarkers } from "../../../components/common/ClientMarkers";

export function CreateClientUpgradePage({ data }) {
  const [form, setForm] = useState(EMPTY_UPGRADE_FORM);
  const partyLookups = usePartyLookups(data, { clients: true });
  const choices = useUpgradeChoices(data, null);
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const isUpgraded = form.status === "upgraded";

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function changeStatus(status) {
    // Done upgrades need a date: default to today. A waiting client's planned
    // date is optional, so leave it empty unless one was typed.
    setForm((current) => ({
      ...current,
      status,
      upgradeDate: status === "upgraded" && !current.upgradeDate ? todayLocal() : current.upgradeDate
    }));
  }

  async function saveUpgrade() {
    setSaving(true);
    try {
      const problem = clientUpgradeValidation(form);
      if (problem) throw new Error(problem);

      const response = await fetch(data.api.clientUpgrades, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(clientUpgradePayload(form, partyLookups.clients))
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save client upgrade.");
      }

      showSuccess(isUpgraded ? "Upgrade recorded." : "Client added to the upgrade list.");
      navigateAfterDelay(data.routes.clientUpgradeRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  const optionLabel = (options, value) => options.find(([id]) => id === value)?.[1];
  const clientName = partyLookups.clients.find((client) => String(client.id) === String(form.client))?.name;

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Add Client Upgrade</h1>
              <p className="bim-page-description">Add a client that needs an upgrade, or one that has already been upgraded.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/upgrades/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveUpgrade} type="button" className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="refresh-cw" className="h-4 w-4" />
                Save
              </button>
            </div>
          </header>

          <FormSection icon="refresh-cw" title="Upgrade Information" subtitle="Needs an upgrade (date, time and assigned user are optional) or already upgraded (date and updater are required).">
            <UpgradeFormFields data={data} form={form} onField={updateField} onStatus={changeStatus} partyLookups={partyLookups} choices={choices} />
          </FormSection>
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Upgrade Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label={isUpgraded ? "Upgrade Date" : "Planned Date"} value={form.upgradeDate ? formatDate(form.upgradeDate) : "-"} />
              {isUpgraded ? null : <DetailRow label="Planned Time" value={form.upgradeTime || "-"} />}
              <DetailRow label="Client" value={<>{clientName || "-"} <ClientMarkers id={form.client} /></>} strong />
              <DetailRow label="Status" value={isUpgraded ? "Upgraded" : "Needs Upgrade"} highlight />
              <DetailRow label="Updater" value={optionLabel(choices.updaterOptions, form.updater) || "-"} />
              <DetailRow label="Assigned To" value={optionLabel(choices.assigneeOptions, form.assignedTo) || "-"} />
              <DetailRow label="Notes" value={form.notes || "-"} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}
