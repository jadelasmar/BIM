import { useEffect, useState } from "react";
import { Plus } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { Button, SearchBar } from "../../../components/ui";
import { formatCount } from "../../../utils/formatters";
import { SelectInput } from "../../../components/common/forms";
import { KpiGrid } from "../../../components/dashboard/KpiGrid";
import { Shell } from "../../../components/layout/Shell";
import { UpgradeTable } from "../../../components/upgrades/UpgradeTable";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import { clientNameWithMarkers } from "../../../utils/clientMarkers";
import { UpgradeWeekView, UpgradedReportView } from "./upgradeViews";

// The server puts each record in a due_group by its own date, the same rule the
// Command Center counts with (selectors.upgrade_due_group).
const UPGRADE_LIST_GROUPS = [
  ["overdue", "Overdue"],
  ["today", "Today"],
  ["week", "This week"],
  ["later", "Later"],
  ["upgraded", "Upgraded"],
  ["cancelled", "Cancelled"]
];

// The page's three views; the List keeps every filter below.
const UPGRADE_VIEWS = [
  ["list", "List"],
  ["week", "This week"],
  ["report", "Upgraded report"]
];

const UPGRADE_FILTERS = [
  ["all", "All", (record) => record.status !== "cancelled"],
  ["needs_upgrade", "Needs Upgrade", (record) => record.status === "needs_upgrade"],
  ["scheduled", "Scheduled", (record) => record.status === "needs_upgrade" && Boolean(record.upgrade_date)],
  ["overdue", "Overdue", (record) => record.due_group === "overdue"],
  ["today", "Today", (record) => record.due_group === "today"],
  ["week", "This week", (record) => record.due_group === "week"],
  ["later", "Later", (record) => record.due_group === "later"],
  ["upgraded", "Upgraded", (record) => record.status === "upgraded"],
  ["cancelled", "Cancelled", (record) => record.status === "cancelled"]
];

export function ClientUpgradeRecordsPage({ data }) {
  const canCreateUpgrade = Boolean(data.permissions?.canCreateClientUpgrade);
  // Every filter lives in the URL, so it survives refresh and can be linked.
  const [initial] = useState(() => new URLSearchParams(window.location.search));
  const [query, setQuery] = useState(initial.get("q") || "");
  const [filter, setFilter] = useState(() =>
    UPGRADE_FILTERS.some(([value]) => value === initial.get("filter")) ? initial.get("filter") : "all"
  );
  const [clientFilter, setClientFilter] = useState(initial.get("client") || "");
  const [updaterFilter, setUpdaterFilter] = useState(initial.get("updater") || "");
  const [mineOnly, setMineOnly] = useState(initial.get("mine") === "1");
  const [view, setView] = useState(() =>
    UPGRADE_VIEWS.some(([value]) => value === initial.get("view")) ? initial.get("view") : "list"
  );
  const [weekDate, setWeekDate] = useState(initial.get("week") || "");
  const [reportRange, setReportRange] = useState({ from: initial.get("from") || "", to: initial.get("to") || "" });
  const listEndpoint = query.trim()
    ? `${data.api.clientUpgrades}?${new URLSearchParams({ q: query.trim() })}`
    : data.api.clientUpgrades;
  // The list is only loaded while it is shown; the other views load their own data.
  const endpoint = view === "list" ? listEndpoint : "";
  const { value, loading, error } = useUpgradeResource(endpoint, "Could not load client upgrade records.");
  const records = value || [];

  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (filter !== "all") params.set("filter", filter);
    if (clientFilter) params.set("client", clientFilter);
    if (updaterFilter) params.set("updater", updaterFilter);
    if (mineOnly) params.set("mine", "1");
    if (view !== "list") params.set("view", view);
    if (view === "week" && weekDate) params.set("week", weekDate);
    if (view === "report" && reportRange.from) params.set("from", reportRange.from);
    if (view === "report" && reportRange.to) params.set("to", reportRange.to);
    const search = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  }, [query, filter, clientFilter, updaterFilter, mineOnly, view, weekDate, reportRange]);

  // Counts follow the client, updater and My upgrades choices.
  const scope = records.filter(
    (record) =>
      (!mineOnly || record.assigned_to_me) &&
      (!clientFilter || record.client_name === clientFilter) &&
      (!updaterFilter || record.updater_number === updaterFilter)
  );
  const countFor = Object.fromEntries(UPGRADE_FILTERS.map(([key, , matches]) => [key, scope.filter(matches).length]));
  const myOpenCount = records.filter((record) => record.assigned_to_me && record.status === "needs_upgrade").length;
  const matchesFilter = UPGRADE_FILTERS.find(([key]) => key === filter)[2];
  const visibleRecords = scope.filter(matchesFilter);
  // "All" shows the five working groups, even empty ones; a filter shows its own rows.
  const groups = UPGRADE_LIST_GROUPS.map(([key, label]) => ({
    key,
    label,
    rows: visibleRecords.filter((record) => record.due_group === key)
  })).filter((group) => (filter === "all" ? group.key !== "cancelled" : group.rows.length));

  // Clicking the active card again clears it.
  function toggleFilter(next) {
    setFilter((current) => (current === next ? "all" : next));
  }

  const upgradeKpis = [
    {
      label: "Needs Upgrade",
      value: formatCount(countFor.needs_upgrade),
      detail: "upgrades still to do",
      icon: "clock-3",
      tone: countFor.needs_upgrade > 0 ? "warning" : "neutral",
      onClick: () => toggleFilter("needs_upgrade"),
      active: filter === "needs_upgrade"
    },
    {
      label: "Upgraded",
      value: formatCount(countFor.upgraded),
      detail: "completed upgrades",
      icon: "check-circle-2",
      tone: "green",
      onClick: () => toggleFilter("upgraded"),
      active: filter === "upgraded"
    },
    {
      label: "Scheduled",
      value: formatCount(countFor.scheduled),
      detail: "open upgrades with a planned date",
      icon: "refresh-cw",
      tone: "cyan",
      onClick: () => toggleFilter("scheduled"),
      active: filter === "scheduled"
    },
    {
      label: "Overdue",
      value: formatCount(countFor.overdue),
      detail: "planned date has passed",
      icon: "triangle-alert",
      tone: countFor.overdue > 0 ? "danger" : "neutral",
      onClick: () => toggleFilter("overdue"),
      active: filter === "overdue"
    }
  ];

  // A value taken from the URL stays selectable even while no row carries it.
  const optionsFor = (values, selected) =>
    [...new Set([...values, selected].filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((name) => [name, name]);
  const clientOptions = optionsFor(records.map((record) => record.client_name), clientFilter).map(([name]) => [
    name,
    clientNameWithMarkers(name, records.find((record) => record.client_name === name)?.client)
  ]);
  const updaterOptions = optionsFor(records.map((record) => record.updater_number), updaterFilter).reverse();
  const hasActiveFilters =
    filter !== "all" || mineOnly || Boolean(clientFilter) || Boolean(updaterFilter) || Boolean(query.trim());

  function clearFilters() {
    setFilter("all");
    setMineOnly(false);
    setClientFilter("");
    setUpdaterFilter("");
    setQuery("");
  }

  const chipClass = (active) =>
    `rounded-control border px-3 py-1.5 text-xs font-semibold ${
      active
        ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]"
        : "border-nexus-line text-zinc-400 hover:text-zinc-200"
    }`;

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Client Upgrades</h1>
          <p className="bim-page-description">Which clients still need an upgrade and which have been upgraded, with the updater, date and who is assigned.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {data.permissions?.canViewUpdater ? (
            <Button as="a" href={data.routes.updaters} variant="outline">
              <Icon name="layers" className="h-4 w-4" />
              Updaters
            </Button>
          ) : null}
          {canCreateUpgrade ? (
            <Button as="a" href={data.routes.createClientUpgrade} variant="primary">
              <Plus className="h-4 w-4" />
              Add Client Upgrade
            </Button>
          ) : null}
        </div>
      </header>

      <div role="group" aria-label="View" className="inline-flex rounded-control border border-nexus-line bg-nexus-panel p-1">
        {UPGRADE_VIEWS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => setView(key)}
            className={`rounded-[8px] px-3 py-1.5 text-sm font-medium transition-colors ${
              view === key ? "bg-[var(--bim-orange-soft)] text-[var(--bim-orange-text)]" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === "week" ? (
        <UpgradeWeekView data={data} weekDate={weekDate} onWeekDate={setWeekDate} onOpenReport={() => setView("report")} />
      ) : view === "report" ? (
        <UpgradedReportView
          data={data}
          from={reportRange.from}
          to={reportRange.to}
          onRange={(from, to) => setReportRange({ from, to })}
        />
      ) : (
        <>
          <div className="mt-4">
            <KpiGrid items={upgradeKpis} />
          </div>

          <section className="mt-4 rounded-panel border border-nexus-line bg-nexus-panel p-3">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <SearchBar
                  className="md:flex-1"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search client, updater number, upgrade number, or notes..."
                />
                <div className="grid gap-3 sm:grid-cols-2 md:w-96">
                  <SelectInput value={clientFilter} onChange={setClientFilter} options={clientOptions} placeholder="All clients" />
                  <SelectInput value={updaterFilter} onChange={setUpdaterFilter} options={updaterOptions} placeholder="All updaters" />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {UPGRADE_FILTERS.map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={chipClass(filter === key)}>
                    {label} ({formatCount(countFor[key])})
                  </button>
                ))}
                <span className="mx-1 h-5 w-px bg-nexus-line" aria-hidden="true" />
                <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly((current) => !current)} className={chipClass(mineOnly)}>
                  My upgrades ({formatCount(myOpenCount)})
                </button>
                {hasActiveFilters ? (
                  <button type="button" onClick={clearFilters} className="rounded-control px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:text-zinc-200">
                    Clear filters
                  </button>
                ) : null}
                <span className="ml-auto text-xs text-zinc-400">{visibleRecords.length} shown</span>
              </div>
            </div>
          </section>

          <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
            <UpgradeTable
              data={data}
              groups={visibleRecords.length ? groups : []}
              loading={loading && !value}
              error={error}
              empty={
                hasActiveFilters
                  ? { title: "No upgrades match these filters.", description: "Clear the filters to see every upgrade." }
                  : {
                      title: "No client upgrades here yet.",
                      description: "Add Client Upgrade records a client that needs an upgrade, or one that has already been upgraded."
                    }
              }
            />
          </section>
        </>
      )}
    </Shell>
  );
}
