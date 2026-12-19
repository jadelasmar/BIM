import Icon from "../common/Icon";
import { Button, EmptyState } from "../ui";
import { formatCount, formatDate } from "../../utils/formatters";
import { useUpgradeResource } from "../../hooks/useUpgradeResource";
import { TableMessage, Status } from "../common/display";
import { EntityLink, RecordNumberLink, ClickableRow } from "../common/links";

export function upgradeStatusLabel(record) {
  if (record.status === "cancelled") return "Cancelled";
  return record.status === "upgraded" ? "Upgraded" : "Needs Upgrade";
}

export function upgradeTime(record) {
  return record.upgrade_time ? record.upgrade_time.slice(0, 5) : "";
}

// Open upgrades soonest first (undated last); finished ones newest first.
function sortUpgradeRows(records) {
  return [...records].sort((a, b) => {
    if (a.status !== "needs_upgrade" || b.status !== "needs_upgrade") {
      return (b.upgrade_date || "").localeCompare(a.upgrade_date || "") || b.id - a.id;
    }
    const first = `${a.upgrade_date || "9999-12-31"} ${a.upgrade_time || "99"}`;
    const second = `${b.upgrade_date || "9999-12-31"} ${b.upgrade_time || "99"}`;
    return first.localeCompare(second) || a.client_name.localeCompare(b.client_name);
  });
}

function canAddToCalendar(record) {
  return record.status === "needs_upgrade" && Boolean(record.upgrade_date);
}

// Downloads the .ics file the server builds for one open upgrade.
export function AddToCalendarLink({ data, record }) {
  if (!canAddToCalendar(record)) return null;
  return (
    <Button as="a" href={data.api.clientUpgradeCalendar.replace("{id}", record.id)} download variant="outline" className="whitespace-nowrap">
      <Icon name="download" className="h-4 w-4" />
      Add to calendar
    </Button>
  );
}

export function UpdaterLink({ data, id, number }) {
  if (!number) return "-";
  return (
    <EntityLink href={data.permissions?.canViewUpdater && id ? `/operations/updaters/${id}/` : null}>
      {number}
    </EntityLink>
  );
}

// The one upgrade table: the upgrades list, an updater's clients and a client's
// history. groups: [{ key, label, rows }]; a group without a label has no heading.
export function UpgradeTable({ data, groups, showClient = true, showUpdater = true, loading = false, error = "", empty }) {
  const canEdit = Boolean(data.permissions?.canEditClientUpgrade);
  const columns = 6 + (showClient ? 1 : 0) + (showUpdater ? 1 : 0);
  const hasRows = groups.some((group) => group.rows.length);

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-zinc-800/80 text-zinc-400">
          <tr>
            {showClient ? <th className="px-4 py-3 font-medium">Client</th> : null}
            <th className="px-4 py-3 font-medium">Status</th>
            {showUpdater ? <th className="px-4 py-3 font-medium">Updater</th> : null}
            <th className="px-4 py-3 font-medium">Date</th>
            <th className="px-4 py-3 font-medium">Assigned To</th>
            <th className="px-4 py-3 font-medium">Notes</th>
            <th className="px-4 py-3 font-medium">Record</th>
            <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        {loading || error || !hasRows ? (
          <tbody>
            {loading ? (
              <TableMessage message="Loading client upgrade records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : (
              <tr>
                <td colSpan={columns}>
                  <EmptyState className="border-t border-nexus-line" {...empty} />
                </td>
              </tr>
            )}
          </tbody>
        ) : (
          groups.map((group) => (
            <tbody key={group.key}>
              {group.label ? (
                <tr className="border-t border-nexus-line bg-nexus-panel2">
                  <th scope="colgroup" colSpan={columns} className="px-4 py-2 text-left text-sm font-semibold text-white">
                    {group.label} ({formatCount(group.rows.length)})
                  </th>
                </tr>
              ) : null}
              {sortUpgradeRows(group.rows).map((record) => {
                const href = `/operations/upgrades/${record.id}/`;
                return (
                  <ClickableRow key={record.id} href={href} className="border-t border-nexus-line hover:bg-nexus-panel2">
                    {showClient ? (
                      <td className="px-4 py-4 font-semibold text-white">
                        <EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name}</EntityLink>
                      </td>
                    ) : null}
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Status status={upgradeStatusLabel(record)} statusClass={record.status} />
                        {record.due_group === "overdue" ? <Status status="Overdue" statusClass="overdue" /> : null}
                      </div>
                    </td>
                    {showUpdater ? (
                      <td className="px-4 py-4 font-mono text-zinc-200">
                        <UpdaterLink data={data} id={record.updater} number={record.updater_number} />
                      </td>
                    ) : null}
                    <td className="whitespace-nowrap px-4 py-4 text-zinc-300">
                      {record.upgrade_date ? formatDate(record.upgrade_date) : "No date"}
                      {upgradeTime(record) ? `, ${upgradeTime(record)}` : ""}
                      {record.upgrade_date && record.status !== "cancelled" ? (
                        <p className="mt-1 text-xs text-zinc-400">{record.status === "upgraded" ? "done" : "planned"}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-4 text-zinc-300">{record.assigned_to_name || "-"}</td>
                    <td className="px-4 py-4 text-zinc-300">{record.notes || "-"}</td>
                    <td className="whitespace-nowrap px-4 py-4">
                      <RecordNumberLink href={href}>{record.upgrade_number}</RecordNumberLink>
                      <p className="mt-1 text-xs text-zinc-400">by {record.created_by_name || "-"}</p>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex justify-end gap-2">
                        <AddToCalendarLink data={data} record={record} />
                        {canEdit && record.status === "needs_upgrade" ? (
                          <Button as="a" href={`${href}?upgraded=1`} variant="outline" className="whitespace-nowrap">
                            <Icon name="check-circle-2" className="h-4 w-4" />
                            Mark Upgraded
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </ClickableRow>
                );
              })}
            </tbody>
          ))
        )}
      </table>
    </div>
  );
}

// A client's current version (updater of the latest Upgraded record, chosen by
// the server) and every upgrade it has had.
export function ClientUpgradeSection({ data, clientId }) {
  const { value, loading, error } = useUpgradeResource(
    data.api.clientUpgradeHistory.replace("{id}", clientId),
    "Could not load this client's upgrades."
  );
  const current = value?.current_version;

  return (
    <section className="mt-5 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel" aria-label="Upgrades">
      <div className="px-4 py-4">
        <h2 className="bim-section-title">Upgrades</h2>
        {loading || error ? null : (
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2 text-sm text-zinc-400">
            Current version
            {current ? (
              <>
                <span className="font-mono text-2xl font-semibold text-white">
                  <UpdaterLink data={data} id={current.updater} number={current.updater_number} />
                </span>
                upgraded {formatDate(current.upgrade_date)}
              </>
            ) : (
              <span className="font-semibold text-zinc-200">not recorded yet</span>
            )}
          </p>
        )}
      </div>
      <div className="border-t border-nexus-line">
        <UpgradeTable
          data={data}
          groups={[{ key: "history", rows: value?.upgrades || [] }]}
          showClient={false}
          loading={loading}
          error={error}
          empty={{ title: "No upgrades for this client yet.", description: "Upgrades added for this client are listed here." }}
        />
      </div>
    </section>
  );
}
