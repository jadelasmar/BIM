import { useState } from "react";
import { Save, X } from "../../../constants/icons";
import { Button, DateInput, SearchBar, useToast } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { DetailRow, Status, PanelHeader } from "../../../components/common/display";
import { FormSection, Field, SavingOverlay } from "../../../components/common/forms";
import { EntityLink, RecordNumberLink, ClickableRow } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import { ClientMarkers } from "../../../components/common/ClientMarkers";
import { clientFlags, clientNameWithMarkers } from "../../../utils/clientMarkers";
import { firstApiError } from "../../../utils/apiErrors";
import { updaterIdFromPath } from "./UpdaterDetailPage";

const ROLLOUT_EXISTING_LABELS = { needs_upgrade: "Already planned", upgraded: "Already upgraded" };

// What a saved rollout did: the records created and the clients skipped.
function RolloutResult({ data, updater, result }) {
  const sections = [
    {
      key: "created",
      title: "Planned",
      rows: result.created.map((record) => ({
        id: record.id,
        number: record.upgrade_number,
        client: record.client,
        clientName: record.client_name,
        detail: record.upgrade_date ? formatDate(record.upgrade_date) : "No date"
      }))
    },
    {
      key: "skipped",
      title: "Skipped",
      rows: result.skipped.map((row) => ({
        id: row.upgrade_id,
        number: row.upgrade_number,
        client: row.client,
        clientName: row.client_name,
        detail: ROLLOUT_EXISTING_LABELS[row.status]
      }))
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Rollout saved</h1>
          <p className="bim-page-description" role="status">
            Updater {updater.number}: {formatCount(result.created.length)} planned, {formatCount(result.skipped.length)} skipped.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button as="a" href={`/operations/updaters/${updater.id}/rollout/`} variant="outline">
            Plan more clients
          </Button>
          <Button as="a" href={`/operations/updaters/${updater.id}/`} variant="primary">
            Back to updater {updater.number}
          </Button>
        </div>
      </header>

      {sections.map((section) =>
        section.rows.length ? (
          <section key={section.key} className="mb-5 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title={section.title} badge={formatCount(section.rows.length)} />
            <div className="overflow-x-auto border-t border-nexus-line">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-zinc-800/80 text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Client</th>
                    <th className="px-4 py-3 font-medium">{section.key === "created" ? "Planned Date" : "Reason"}</th>
                    <th className="px-4 py-3 font-medium">Record</th>
                  </tr>
                </thead>
                <tbody>
                  {section.rows.map((row) => {
                    const href = `/operations/upgrades/${row.id}/`;
                    return (
                      <ClickableRow key={row.id} href={href} className="border-t border-nexus-line hover:bg-zinc-900/70">
                        <td className="px-4 py-4 font-semibold text-white">
                          <EntityLink href={`/clients/${row.client}/`}>{row.clientName}</EntityLink>
                        </td>
                        <td className="px-4 py-4 text-zinc-300">{row.detail}</td>
                        <td className="px-4 py-4">
                          <RecordNumberLink href={href}>{row.number}</RecordNumberLink>
                        </td>
                      </ClickableRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null
      )}
    </Shell>
  );
}

export function UpdaterRolloutPage({ data }) {
  const updaterId = updaterIdFromPath(data);
  const detail = useUpgradeResource(data.api.updaterDetail.replace("{id}", updaterId), "Updater was not found.");
  const candidates = useUpgradeResource(data.api.updaterRollout.replace("{id}", updaterId), "Could not load clients.");
  const [sharedDate, setSharedDate] = useState("");
  const [perClient, setPerClient] = useState(false);
  const [clientDates, setClientDates] = useState({});
  const [search, setSearch] = useState("");
  const [includeClosed, setIncludeClosed] = useState(false);
  const [selected, setSelected] = useState([]);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const { showError } = useToast();
  const updater = detail.value;

  if (!updater) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          {detail.error || "Loading updater..."}
        </div>
      </Shell>
    );
  }

  if (result) return <RolloutResult data={data} updater={updater} result={result} />;

  const clients = candidates.value || [];
  const byId = new Map(clients.map((client) => [client.id, client]));
  const term = search.trim().toLowerCase();
  // Closed clients are listed only on request; one already ticked stays ticked.
  const offered = includeClosed ? clients : clients.filter((client) => !clientFlags(client.id).is_closed);
  const matches = term ? offered.filter((client) => client.name.toLowerCase().includes(term)) : offered;
  const notYet = offered.filter((client) => !client.existing);
  const chosen = selected.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const skipCount = chosen.filter((client) => client.existing).length;
  // A client's own date starts from the shared one until it is changed.
  const dateFor = (id) => clientDates[id] ?? sharedDate;

  function toggleClient(id) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function saveRollout() {
    setSaving(true);
    try {
      if (!chosen.length) throw new Error("Choose at least one client.");
      const response = await fetch(data.api.updaterRollout.replace("{id}", updaterId), {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify({
          entries: chosen.map((client) => ({
            client: client.id,
            upgrade_date: (perClient ? dateFor(client.id) : sharedDate) || null
          }))
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not plan the rollout. Nothing was saved.");
      }
      setResult(await response.json());
    } catch (saveError) {
      showError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Plan Rollout</h1>
              <p className="bim-page-description">Add Needs Upgrade records for updater {updater.number}. Clients who already have it are skipped.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button as="a" href={`/operations/updaters/${updater.id}/`} variant="secondary">
                <X className="h-4 w-4" />
                Cancel
              </Button>
              <Button type="button" variant="primary" disabled={saving || !chosen.length || !updater.isactive} onClick={saveRollout}>
                <Save className="h-4 w-4" />
                Save Rollout
              </Button>
            </div>
          </header>

          {updater.isactive ? null : (
            <p className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel2 px-4 py-3 text-sm font-semibold text-zinc-300">
              Updater {updater.number} is inactive, so it cannot be rolled out.
            </p>
          )}

          <FormSection icon="refresh-cw" title="Rollout Information" subtitle="The planned date is optional.">
            {perClient ? (
              <p className="text-sm text-zinc-400">Set each client's date under Planned Dates below.</p>
            ) : (
              <div className="max-w-sm">
                <Field label="Planned Date (optional)">
                  <DateInput value={sharedDate} onChange={setSharedDate} />
                </Field>
              </div>
            )}
            <label className="mt-4 flex items-center gap-2 text-sm font-semibold text-zinc-300">
              <input
                type="checkbox"
                checked={perClient}
                onChange={(event) => setPerClient(event.target.checked)}
                className="h-4 w-4 rounded border-nexus-line bg-black"
              />
              Set a date per client
            </label>
          </FormSection>

          <FormSection icon="clients" title="Clients" subtitle="Search and tick the clients to plan.">
            <div className="flex flex-col gap-3 md:flex-row md:items-center">
              <SearchBar className="md:flex-1" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search clients..." />
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={!notYet.length} onClick={() => setSelected(notYet.map((client) => client.id))}>
                  All clients not yet on this updater ({formatCount(notYet.length)})
                </Button>
                <Button type="button" variant="secondary" disabled={!selected.length} onClick={() => setSelected([])}>
                  Clear
                </Button>
              </div>
            </div>
            <label className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-zinc-300">
              <input
                type="checkbox"
                checked={includeClosed}
                onChange={(event) => setIncludeClosed(event.target.checked)}
                className="h-4 w-4 rounded border-nexus-line bg-black"
              />
              Include closed
            </label>
            <ul className="mt-4 max-h-96 divide-y divide-nexus-line overflow-auto rounded-md border border-nexus-line">
              {matches.map((client) => (
                <li key={client.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 hover:bg-nexus-panel2">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={selected.includes(client.id)}
                      onChange={() => toggleClient(client.id)}
                      className="h-4 w-4 rounded border-nexus-line bg-black"
                    />
                    <span className="min-w-0 break-words font-semibold text-zinc-200">{client.name}</span>
                    <ClientMarkers id={client.id} />
                    <span className="whitespace-nowrap text-xs text-zinc-400">
                      {client.current_version ? `on ${client.current_version}` : "no version recorded"}
                    </span>
                  </label>
                  {client.existing ? (
                    <a href={`/operations/upgrades/${client.existing.id}/`} className="inline-flex items-center gap-2 text-xs">
                      <Status status={ROLLOUT_EXISTING_LABELS[client.existing.status]} statusClass={client.existing.status} />
                      <span className="font-mono font-bold text-[var(--bim-orange-text)]">{client.existing.upgrade_number}</span>
                    </a>
                  ) : null}
                </li>
              ))}
              {matches.length ? null : (
                <li className="px-3 py-4 text-sm text-zinc-400">
                  {candidates.loading ? "Loading clients..." : candidates.error || "No clients match."}
                </li>
              )}
            </ul>
          </FormSection>

          {perClient && chosen.length ? (
            <FormSection icon="clock-3" title="Planned Dates" subtitle="One date per selected client; leave empty for no date.">
              <div className="grid gap-4 md:grid-cols-2">
                {chosen.map((client) => (
                  <Field key={client.id} label={clientNameWithMarkers(client.existing ? `${client.name} (will be skipped)` : client.name, client.id)}>
                    <DateInput
                      value={dateFor(client.id)}
                      disabled={Boolean(client.existing)}
                      onChange={(value) => setClientDates((current) => ({ ...current, [client.id]: value }))}
                    />
                  </Field>
                ))}
              </div>
            </FormSection>
          ) : null}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-5 xl:h-fit">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Rollout Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Planned Date" value={perClient ? "Per client" : sharedDate ? formatDate(sharedDate) : "No date"} />
              <DetailRow label="Clients Selected" value={formatCount(chosen.length)} strong />
              <DetailRow label="Updater" value={updater.number} />
              <DetailRow label="To Be Planned" value={formatCount(chosen.length - skipCount)} highlight />
              <DetailRow label="Will Be Skipped" value={formatCount(skipCount)} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}
