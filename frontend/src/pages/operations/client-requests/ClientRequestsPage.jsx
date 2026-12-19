import { useEffect, useState } from "react";
import { Plus, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { Button, SearchBar } from "../../../components/ui";
import { formatCount } from "../../../utils/formatters";
import { ClientRequestTable } from "../../../components/client-requests/ClientRequestTable";
import { SelectInput } from "../../../components/common/forms";
import { Shell } from "../../../components/layout/Shell";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import {
  CLIENT_REQUEST_ALL_STAGES,
  CLIENT_REQUEST_OPEN_STAGES,
  CLIENT_REQUEST_FILTERS,
  CLIENT_REQUEST_ATTENTION_LABELS,
  clientRequestMatchesStage
} from "../../../utils/clientRequests";
import { clientNameWithMarkers } from "../../../utils/clientMarkers";

export function ClientRequestsPage({ data }) {
  const canCreate = Boolean(data.permissions?.canCreateClientRequest);
  // Every filter lives in the URL, so it survives refresh and can be linked.
  const [initial] = useState(() => new URLSearchParams(window.location.search));
  const [query, setQuery] = useState(initial.get("q") || "");
  const [attention, setAttention] = useState(() =>
    CLIENT_REQUEST_ATTENTION_LABELS[initial.get("attention")] ? initial.get("attention") : ""
  );
  const [stage, setStage] = useState(() =>
    CLIENT_REQUEST_FILTERS.some(([key]) => key === initial.get("stage")) ? initial.get("stage") : "open"
  );
  const [handledBy, setHandledBy] = useState(initial.get("handled_by") || "");
  const [clientFilter, setClientFilter] = useState(initial.get("client") || "");
  const [mineOnly, setMineOnly] = useState(initial.get("mine") === "1");
  const endpoint = query.trim()
    ? `${data.api.clientRequests}?${new URLSearchParams({ q: query.trim() })}`
    : data.api.clientRequests;
  const { value, loading, error } = useUpgradeResource(endpoint, "Could not load client requests.");
  const records = value || [];

  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (stage !== "open") params.set("stage", stage);
    if (handledBy) params.set("handled_by", handledBy);
    if (clientFilter) params.set("client", clientFilter);
    if (mineOnly) params.set("mine", "1");
    if (attention) params.set("attention", attention);
    const search = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  }, [query, stage, handledBy, clientFilter, mineOnly, attention]);

  // Chip counts follow the other filters.
  const scope = records.filter(
    (record) =>
      (!mineOnly || record.handled_by_me) &&
      (!handledBy || String(record.handled_by) === handledBy) &&
      (!clientFilter || String(record.client) === clientFilter) &&
      (!attention || record.attention.includes(attention))
  );
  const countFor = Object.fromEntries(
    CLIENT_REQUEST_FILTERS.map(([key]) => [key, scope.filter((record) => clientRequestMatchesStage(record, key)).length])
  );
  const visible = scope.filter((record) => clientRequestMatchesStage(record, stage));
  // "Open" shows its five stages even when empty; other choices show what has rows.
  const groups = CLIENT_REQUEST_ALL_STAGES.map(([key, label]) => ({
    key,
    label,
    rows: visible.filter((record) => record.status === key)
  })).filter((group) => (stage === "open" ? CLIENT_REQUEST_OPEN_STAGES.includes(group.key) : group.rows.length));
  const myOpenCount = records.filter(
    (record) => record.handled_by_me && CLIENT_REQUEST_OPEN_STAGES.includes(record.status)
  ).length;

  // A value taken from the URL stays selectable even while no row carries it.
  const optionsFor = (idKey, nameKey, selected, fallback) => {
    const names = new Map(records.filter((record) => record[idKey]).map((record) => [String(record[idKey]), record[nameKey]]));
    if (selected && !names.has(selected)) names.set(selected, fallback);
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  };
  const hasActiveFilters =
    stage !== "open" || mineOnly || Boolean(handledBy || clientFilter || attention || query.trim());

  function clearFilters() {
    setStage("open");
    setMineOnly(false);
    setHandledBy("");
    setClientFilter("");
    setAttention("");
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
          <h1 className="bim-page-title">Client Requests</h1>
          <p className="bim-page-description">What clients have asked for, from the email to the delivery.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {data.permissions?.canViewIncomingQuotations ? (
            <Button as="a" href={data.routes.incomingQuotations}>
              <Icon name="inbox" className="h-4 w-4" />
              Incoming Quotations
            </Button>
          ) : null}
          {canCreate ? (
            <Button as="a" href={data.routes.createClientRequest} variant="primary">
              <Plus className="h-4 w-4" />
              New Request
            </Button>
          ) : null}
        </div>
      </header>

      <section className="rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <SearchBar
              className="md:flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search number, client, reference, quotation, supplier, or PO number..."
            />
            <div className="grid gap-3 sm:grid-cols-2 md:w-96">
              <SelectInput value={handledBy} onChange={setHandledBy} options={optionsFor("handled_by", "handled_by_name", handledBy, "Selected user")} placeholder="Handled by anyone" />
              <SelectInput value={clientFilter} onChange={setClientFilter} options={optionsFor("client", "client_name", clientFilter, "Selected client").map(([id, name]) => [id, clientNameWithMarkers(name, id)])} placeholder="All clients" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {CLIENT_REQUEST_FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={stage === key} onClick={() => setStage(key)} className={chipClass(stage === key)}>
                {label} ({formatCount(countFor[key])})
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-nexus-line" aria-hidden="true" />
            <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly((current) => !current)} className={chipClass(mineOnly)}>
              Mine ({formatCount(myOpenCount)})
            </button>
            {attention ? (
              <button type="button" aria-pressed="true" onClick={() => setAttention("")} className={`${chipClass(true)} inline-flex items-center gap-1`}>
                {CLIENT_REQUEST_ATTENTION_LABELS[attention]}
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
            {hasActiveFilters ? (
              <button type="button" onClick={clearFilters} className="rounded-control px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:text-zinc-200">
                Clear filters
              </button>
            ) : null}
            <span className="ml-auto text-xs text-zinc-400">{visible.length} shown</span>
          </div>
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
        <ClientRequestTable
          groups={visible.length ? groups : []}
          loading={loading && !value}
          error={error}
          empty={
            hasActiveFilters
              ? { title: "No requests match these filters.", description: "Clear the filters to see the open requests." }
              : { title: "No open client requests.", description: "New Request starts tracking one from the client's email." }
          }
        />
      </section>
    </Shell>
  );
}
