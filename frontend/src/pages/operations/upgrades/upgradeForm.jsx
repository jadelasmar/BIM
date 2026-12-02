import { DateInput } from "../../../components/ui";
import { SearchableCreatableSelect } from "../../../components/common/SearchableCreatableSelect";
import { Field, TextInput, SelectInput } from "../../../components/common/forms";
import { pendingNamedPartyCreator } from "../../../components/party/partyPickers";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import { compareUpdaterNumbers, clientUpgradeClientPayload } from "../../../utils/upgrades";

// Client version and upgrade tracking: which clients still need an upgrade (with
// an optional planned date, time and assigned user) and which have been
// upgraded, against the updaters catalogue (740, 741, ...). Not a stock
// workflow -- no units move.
const UPGRADE_STATUS_OPTIONS = [
  ["needs_upgrade", "Needs Upgrade"],
  ["upgraded", "Upgraded"]
];

export function clientUpgradePayload(form, clients) {
  return {
    ...clientUpgradeClientPayload(form.client, clients),
    upgrade_date: form.upgradeDate || null,
    upgrade_time: form.status === "upgraded" ? null : form.upgradeTime || null,
    status: form.status,
    updater: form.updater ? Number(form.updater) : null,
    assigned_to: form.assignedTo ? Number(form.assignedTo) : null,
    notes: form.notes
  };
}

export function clientUpgradeValidation(form) {
  if (!form.client) return "Choose the client.";
  if (form.status === "upgraded") {
    if (!form.upgradeDate) return "Choose the date the upgrade was done.";
    if (!form.updater) return "Choose the updater that was used.";
  } else if (form.upgradeTime && !form.upgradeDate) {
    return "Choose a planned date for the planned time.";
  }
  return "";
}

// Choices for the upgrade form: active updaters (newest number first) and the
// users who can be assigned, plus whatever the record already has even if it can
// no longer be chosen.
export function useUpgradeChoices(data, record) {
  const updaters = useUpgradeResource(
    data.permissions?.canViewUpdater ? data.api.updaters : "",
    "Could not load updaters."
  ).value;
  const canAssign = Boolean(data.permissions?.canCreateClientUpgrade || data.permissions?.canEditClientUpgrade);
  const users = useUpgradeResource(canAssign ? data.api.clientUpgradeAssignees : "", "Could not load users.").value;

  const updaterOptions = [...(updaters || [])]
    .filter((updater) => updater.isactive)
    .sort(compareUpdaterNumbers)
    .map((updater) => [String(updater.id), updater.number]);
  // "(inactive)" is only claimed once the list has loaded and shows it.
  if (record?.updater && !updaterOptions.some(([id]) => id === String(record.updater))) {
    const inactive = updaters?.some((updater) => updater.id === record.updater && !updater.isactive);
    updaterOptions.push([String(record.updater), `${record.updater_number}${inactive ? " (inactive)" : ""}`]);
  }
  const assigneeOptions = (users || []).map((user) => [String(user.id), user.name]);
  if (record?.assigned_to && !assigneeOptions.some(([id]) => id === String(record.assigned_to))) {
    assigneeOptions.push([String(record.assigned_to), `${record.assigned_to_name}${users ? " (unavailable)" : ""}`]);
  }
  return { updaterOptions, assigneeOptions };
}

// Field order (convention 7): date and time, client, status, updater, assigned
// user, notes. The summary and detail rows follow the same order.
export function UpgradeFormFields({ data, form, onField, onStatus, partyLookups, choices }) {
  const isUpgraded = form.status === "upgraded";
  return (
    <>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label={isUpgraded ? "Upgrade Date" : "Planned Date (optional)"} required={isUpgraded}>
          <DateInput value={form.upgradeDate} onChange={(value) => onField("upgradeDate", value)} />
        </Field>
        {isUpgraded ? null : (
          <Field label="Planned Time (optional)">
            <TextInput type="time" value={form.upgradeTime} onChange={(value) => onField("upgradeTime", value)} />
          </Field>
        )}
        <SearchableCreatableSelect
          label="Client"
          required
          value={form.client}
          onChange={(value) => onField("client", value)}
          options={partyLookups.clients}
          onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
          placeholder="Search or create client..."
        />
        <Field label="Status" required>
          <SelectInput value={form.status} onChange={onStatus} options={UPGRADE_STATUS_OPTIONS} placeholder="Select status" />
        </Field>
        <div>
          <Field label={isUpgraded ? "Updater" : "Updater (optional)"} required={isUpgraded}>
            <SelectInput value={form.updater} onChange={(value) => onField("updater", value)} options={choices.updaterOptions} placeholder="No updater" />
          </Field>
          {data.permissions?.canViewUpdater ? (
            <a href={data.routes.updaters} className="mt-2 inline-flex text-xs font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
              Manage updaters
            </a>
          ) : null}
        </div>
        <Field label="Assigned To (optional)">
          <SelectInput value={form.assignedTo} onChange={(value) => onField("assignedTo", value)} options={choices.assigneeOptions} placeholder="Nobody" />
        </Field>
      </div>
      <div className="mt-5">
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onField("notes", value)} placeholder="Anything worth remembering" />
        </Field>
      </div>
    </>
  );
}

export const EMPTY_UPGRADE_FORM = {
  status: "needs_upgrade",
  upgradeDate: "",
  upgradeTime: "",
  client: "",
  updater: "",
  assignedTo: "",
  notes: ""
};
