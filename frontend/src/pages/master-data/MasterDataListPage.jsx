import { useEffect, useState } from "react";
import { Plus } from "../../constants/icons";
import { Button, EmptyState, SearchBar } from "../../components/ui";
import { TableMessage, Status } from "../../components/common/display";
import { ClickableRow } from "../../components/common/links";
import { Shell } from "../../components/layout/Shell";
import { ClientMarkers } from "../../components/common/ClientMarkers";
import { formatCount } from "../../utils/formatters";
import { SearchableCreatableSelect } from "../../components/common/SearchableCreatableSelect";
import {
  CLIENT_FILTERS,
  clientFilterFromUrl,
  clientGroupFromUrl,
  clientGroupOptions,
  writeClientFiltersToUrl
} from "./clientFilters";
import { MASTER_DATA_CONFIG } from "./masterDataConfig";
import { TaskloggerSyncPanel } from "./TaskloggerSyncPanel";
import { useRefocusKey } from "../../hooks/useRefocusKey";

export function MasterDataListPage({ data, type }) {
  const config = MASTER_DATA_CONFIG[type];
  const canCreate = Boolean(data.permissions?.[config.createPermission]);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const refocus = useRefocusKey();
  const isClients = type === "clients";
  const [filter, setFilter] = useState(clientFilterFromUrl);
  const matchesFilter = CLIENT_FILTERS.find(([key]) => key === filter)[2];
  const [group, setGroup] = useState(clientGroupFromUrl);
  // The chip counts follow the chosen group.
  const scope = isClients && group ? records.filter((record) => record.group === group) : records;
  const shown = isClients ? scope.filter(matchesFilter) : records;

  function chooseFilter(key) {
    setFilter(key);
    writeClientFiltersToUrl(key, group);
  }

  function chooseGroup(value) {
    setGroup(value);
    writeClientFiltersToUrl(filter, value);
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadRecords() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api[config.apiKey]}?${params.toString()}`
          : data.api[config.apiKey];
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`Could not load ${config.title.toLowerCase()}.`);
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRecords();
    return () => controller.abort();
  }, [config.apiKey, config.title, data.api, query, reloadKey, refocus]);

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">{config.title}</h1>
          <p className="bim-page-description">{config.description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isClients && data.permissions?.canMergeClient ? (
            <Button as="a" href={data.routes.clientMerge} variant="outline">
              Find duplicates
            </Button>
          ) : null}
          {canCreate ? (
            <Button as="a" href={data.routes[config.newRouteKey]} variant="primary">
              <Plus className="h-4 w-4" />
              Add {config.singular}
            </Button>
          ) : null}
        </div>
      </header>

      {isClients ? <TaskloggerSyncPanel data={data} onDone={() => setReloadKey((count) => count + 1)} /> : null}

      <section className="rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={config.searchPlaceholder}
          />
          {isClients ? (
            <div className="md:w-72">
              <SearchableCreatableSelect
                ariaLabel="Group"
                value={group}
                onChange={chooseGroup}
                options={clientGroupOptions(records, group)}
                getOptionLabel={(option) => option[1]}
                getOptionValue={(option) => option[0]}
                maxOptions={Infinity}
                clearLabel="All groups"
                placeholder="All groups"
              />
            </div>
          ) : null}
          <span className="text-xs text-zinc-500">{formatCount(shown.length)} {isClients ? "shown" : "active"}</span>
        </div>
        {isClients ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {CLIENT_FILTERS.map(([key, label, matches]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => chooseFilter(key)}
                className={`rounded-control border px-3 py-1.5 text-xs font-semibold ${
                  filter === key
                    ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]"
                    : "border-nexus-line text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {label} ({loading ? "-" : formatCount(scope.filter(matches).length)})
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <MasterDataTable
        config={config}
        records={shown}
        loading={loading}
        error={error}
        isClients={isClients}
        filtered={shown.length !== records.length}
      />
    </Shell>
  );
}

function MasterDataTable({ config, records, loading, error, isClients, filtered }) {
  return (
    <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="bim-stack min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">{config.singular}</th>
              {isClients ? <th className="px-4 py-3 font-medium">Client ID</th> : null}
              {isClients ? <th className="px-4 py-3 font-medium">Group</th> : null}
              <th className="px-4 py-3 font-medium">Contact</th>
              <th className="px-4 py-3 font-medium">Phone</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message={`Loading ${config.title.toLowerCase()}...`} colSpan={isClients ? 7 : 5} />
            ) : error ? (
              <TableMessage message={error} colSpan={isClients ? 7 : 5} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`${config.path}${record.id}/`} className="border-t border-nexus-line hover:bg-nexus-panel2">
                  <td data-label={config.singular} className="px-4 py-4">
                    <a href={`${config.path}${record.id}/`} className="font-semibold text-white hover:text-[var(--bim-orange-hover)]">
                      {record.name}
                    </a>
                    {isClients ? <ClientMarkers client={record} className="ml-2" /> : null}
                    <p className="mt-1 text-xs text-zinc-500">{record.notes || "Operational master data"}</p>
                  </td>
                  {isClients ? <td data-label="Client ID" className="px-4 py-4 font-mono text-xs text-zinc-300">{record.client_code || "-"}</td> : null}
                  {isClients ? <td data-label="Group" className="px-4 py-4 text-zinc-300">{record.group || "-"}</td> : null}
                  <td data-label="Contact" className="px-4 py-4 text-zinc-300">{record.contact_person || "-"}</td>
                  <td data-label="Phone" className="px-4 py-4 text-zinc-300">{record.phone || "-"}</td>
                  <td data-label="Email" className="px-4 py-4 text-zinc-300">{record.email || "-"}</td>
                  <td data-label="Status" className="px-4 py-4">
                    <Status status={record.isactive ? "Active" : "Inactive"} statusClass={record.isactive ? "available" : "inactive"} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan={isClients ? 7 : 5}>
                  <EmptyState
                    className="border-t border-nexus-line"
                    title={filtered ? "No clients match this filter." : `No ${config.title.toLowerCase()} yet.`}
                    description={filtered ? "Choose another filter." : `Add a ${config.singular.toLowerCase()} to use it in stock workflows.`}
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
