import { useEffect, useState } from "react";
import { Plus } from "../../constants/icons";
import { Button, EmptyState, SearchBar } from "../../components/ui";
import { TableMessage, Status } from "../../components/common/display";
import { ClickableRow } from "../../components/common/links";
import { Shell } from "../../components/layout/Shell";
import { MASTER_DATA_CONFIG } from "./masterDataConfig";

export function MasterDataListPage({ data, type }) {
  const config = MASTER_DATA_CONFIG[type];
  const canCreate = Boolean(data.permissions?.[config.createPermission]);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
  }, [config.apiKey, config.title, data.api, query]);

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">{config.title}</h1>
          <p className="bim-page-description">{config.description}</p>
        </div>
        {canCreate ? (
          <Button as="a" href={data.routes[config.newRouteKey]} variant="primary">
            <Plus className="h-4 w-4" />
            Add {config.singular}
          </Button>
        ) : null}
      </header>

      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={config.searchPlaceholder}
          />
          <span className="text-xs text-zinc-500">{records.length} active</span>
        </div>
      </section>

      <MasterDataTable config={config} records={records} loading={loading} error={error} />
    </Shell>
  );
}

function MasterDataTable({ config, records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">{config.singular}</th>
              <th className="px-4 py-3 font-medium">Contact</th>
              <th className="px-4 py-3 font-medium">Phone</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message={`Loading ${config.title.toLowerCase()}...`} />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`${config.path}${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <a href={`${config.path}${record.id}/`} className="font-semibold text-white hover:text-[var(--bim-orange-hover)]">
                      {record.name}
                    </a>
                    <p className="mt-1 text-xs text-zinc-500">{record.notes || "Operational master data"}</p>
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{record.contact_person || "-"}</td>
                  <td className="px-4 py-4 text-zinc-300">{record.phone || "-"}</td>
                  <td className="px-4 py-4 text-zinc-300">{record.email || "-"}</td>
                  <td className="px-4 py-4">
                    <Status status={record.isactive ? "Active" : "Inactive"} statusClass={record.isactive ? "available" : "inactive"} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="5">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title={`No ${config.title.toLowerCase()} yet.`}
                    description={`Add a ${config.singular.toLowerCase()} to use it in stock workflows.`}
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
