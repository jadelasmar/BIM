import { useState } from "react";
import { Plus } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { Button, EmptyState, SearchBar } from "../../../components/ui";
import { formatCount, formatDate } from "../../../utils/formatters";
import { TableMessage, Status } from "../../../components/common/display";
import { RecordNumberLink, ClickableRow } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import { compareUpdaterNumbers } from "../../../utils/upgrades";

export function updaterActiveStatus(updater) {
  return <Status status={updater.isactive ? "Active" : "Inactive"} statusClass={updater.isactive ? "available" : "inactive"} />;
}

export function UpdaterRecordsPage({ data }) {
  const canCreate = Boolean(data.permissions?.canCreateUpdater);
  const [query, setQuery] = useState("");
  const endpoint = query.trim() ? `${data.api.updaters}?${new URLSearchParams({ q: query.trim() })}` : data.api.updaters;
  const { value, loading, error } = useUpgradeResource(endpoint, "Could not load updaters.");
  const updaters = [...(value || [])].sort(compareUpdaterNumbers);
  const countCell = (count, tone = "text-zinc-200") => (
    <td className={`px-4 py-4 font-semibold ${count ? tone : "text-zinc-400"}`}>{count === null ? "-" : formatCount(count)}</td>
  );

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Updaters</h1>
          <p className="bim-page-description">The software updaters clients are upgraded to, and how far each rollout has got.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {data.permissions?.canViewClientUpgrade ? (
            <Button as="a" href={data.routes.clientUpgradeRecords} variant="outline">
              <Icon name="refresh-cw" className="h-4 w-4" />
              Client Upgrades
            </Button>
          ) : null}
          {canCreate ? (
            <Button as="a" href={data.routes.createUpdater} variant="primary">
              <Plus className="h-4 w-4" />
              Add Updater
            </Button>
          ) : null}
        </div>
      </header>

      <section className="rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="md:flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search updater number or notes..."
          />
          <span className="text-xs text-zinc-400">{updaters.length} shown</span>
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Updater</th>
                <th className="px-4 py-3 font-medium">Release Date</th>
                <th className="px-4 py-3 font-medium">Overdue</th>
                <th className="px-4 py-3 font-medium">Planned</th>
                <th className="px-4 py-3 font-medium">Upgraded</th>
                <th className="px-4 py-3 font-medium">Notes</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading && !value ? (
                <TableMessage message="Loading updaters..." />
              ) : error ? (
                <TableMessage message={error} />
              ) : updaters.length ? (
                updaters.map((updater) => {
                  const href = `/operations/updaters/${updater.id}/`;
                  return (
                    <ClickableRow key={updater.id} href={href} className="border-t border-nexus-line hover:bg-nexus-panel2">
                      <td className="px-4 py-4">
                        <RecordNumberLink href={href}>{updater.number}</RecordNumberLink>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-zinc-300">{formatDate(updater.release_date)}</td>
                      {countCell(updater.overdue_count, "text-[var(--tone-red-text)]")}
                      {countCell(updater.planned_count)}
                      {countCell(updater.upgraded_count, "text-[var(--tone-green-text)]")}
                      <td className="px-4 py-4 text-zinc-300">{updater.notes || "-"}</td>
                      <td className="px-4 py-4">{updaterActiveStatus(updater)}</td>
                    </ClickableRow>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="7">
                    <EmptyState
                      className="border-t border-nexus-line"
                      title={query.trim() ? "No updaters match this search." : "No updaters yet."}
                      description="Add Updater records a version that clients can be upgraded to."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </Shell>
  );
}
