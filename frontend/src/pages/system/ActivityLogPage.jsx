import { useCallback, useEffect, useState } from "react";
import { Field, SelectInput } from "../../components/common/forms";
import { TableMessage } from "../../components/common/display";
import { EntityLink } from "../../components/common/links";
import { Shell } from "../../components/layout/Shell";
import { Badge, Button, DateInput, Input } from "../../components/ui";

const PAGE_SIZE = 50;
const KIND_OPTIONS = [
  ["movement", "Stock movements"],
  ["edit", "Record edits"]
];

function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

function readFilters() {
  const params = new URLSearchParams(window.location.search);
  return { kind: params.get("kind") || "", user: params.get("user") || "", from: params.get("from") || "", to: params.get("to") || "", q: params.get("q") || "" };
}

function queryString(filters, offset) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => value && params.set(key, value));
  if (offset) params.set("offset", offset);
  return params.toString();
}

// The activity log: what people did, newest first. Stock movements (unit status
// changes) and record edits in one feed, each shown only if the user may view
// it. Costs never appear. Filters live in the URL.
export function ActivityLogPage({ data }) {
  const [filters, setFilters] = useState(readFilters);
  const [typed, setTyped] = useState(filters.q);
  const [state, setState] = useState({ rows: [], hasMore: false, people: [], loading: true, error: "" });
  const reversed = Boolean(filters.from && filters.to && filters.from > filters.to);

  const load = useCallback(
    async (offset) => {
      setState((current) => ({ ...current, loading: true, error: "" }));
      try {
        const response = await fetch(`${data.api.activity}?${queryString(filters, offset)}`, { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error(response.status === 403 ? "You do not have access to this." : "Could not load the activity log.");
        const body = await response.json();
        setState((current) => ({
          rows: offset ? [...current.rows, ...body.rows] : body.rows,
          hasMore: body.has_more,
          people: body.people || current.people,
          loading: false,
          error: ""
        }));
      } catch (loadError) {
        setState((current) => ({ ...current, loading: false, error: loadError.message }));
      }
    },
    [data.api.activity, filters]
  );

  useEffect(() => {
    if (reversed) return;
    load(0);
  }, [load, reversed]);

  useEffect(() => {
    const search = queryString(filters, 0);
    window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  }, [filters]);

  useEffect(() => {
    const timer = window.setTimeout(() => setFilters((current) => (current.q === typed.trim() ? current : { ...current, q: typed.trim() })), 300);
    return () => window.clearTimeout(timer);
  }, [typed]);

  const set = (key) => (value) => setFilters((current) => ({ ...current, [key]: value }));
  const filtered = Object.values(filters).some(Boolean);

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Activity log</h1>
        <p className="bim-page-description">Who did what, newest first: stock movements and edits to records. Costs are never shown here.</p>
      </header>

      <div className="mb-3 grid gap-3 rounded-panel border border-nexus-line bg-nexus-panel p-3 sm:grid-cols-2 lg:grid-cols-[repeat(2,minmax(0,1fr))_repeat(2,minmax(0,10rem))_minmax(0,1.4fr)_auto] lg:items-end">
        <Field label="Type">
          <SelectInput value={filters.kind} onChange={set("kind")} options={KIND_OPTIONS} placeholder="All activity" />
        </Field>
        <Field label="Who">
          <SelectInput value={filters.user} onChange={set("user")} options={state.people.map((person) => [person.id, person.name])} placeholder="Everyone" />
        </Field>
        <Field label="From">
          <DateInput value={filters.from} max={filters.to || undefined} onChange={set("from")} />
        </Field>
        <Field label="To">
          <DateInput value={filters.to} min={filters.from || undefined} onChange={set("to")} />
        </Field>
        <Input label="Search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Serial, record number, product..." autoComplete="off" />
        <Button
          type="button"
          variant="ghost"
          disabled={!filtered}
          onClick={() => {
            setTyped("");
            setFilters({ kind: "", user: "", from: "", to: "", q: "" });
          }}
        >
          Clear
        </Button>
      </div>

      <div className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
        <div className="overflow-x-auto">
          <table className="bim-stack min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">When</th>
                <th className="px-4 py-3 font-medium">Who</th>
                <th className="px-4 py-3 font-medium">What</th>
                <th className="px-4 py-3 font-medium">Record</th>
                <th className="px-4 py-3 font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {reversed ? (
                <TableMessage message="The From date must be on or before the To date." />
              ) : state.error ? (
                <TableMessage message={state.error} />
              ) : !state.rows.length ? (
                <TableMessage message={state.loading ? "Loading the activity log..." : "Nothing matches."} />
              ) : (
                state.rows.map((row, index) => (
                  <tr key={`${row.at}-${index}`} className="border-t border-nexus-line align-top hover:bg-nexus-panel2">
                    <td data-label="When" className="whitespace-nowrap px-4 py-3 text-zinc-400">
                      {formatWhen(row.at)}
                    </td>
                    <td data-label="Who" className="px-4 py-3 text-zinc-300">
                      {row.by || "-"}
                    </td>
                    <td data-label="What" className="px-4 py-3">
                      <Badge tone={row.kind === "movement" ? "info" : "neutral"}>{row.what}</Badge>
                    </td>
                    <td data-label="Record" className="px-4 py-3 font-semibold text-white">
                      <EntityLink href={row.href}>{row.reference}</EntityLink>
                    </td>
                    <td data-label="Details" className="px-4 py-3 text-zinc-300">
                      {row.detail}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {state.hasMore ? (
          <div className="border-t border-nexus-line p-3 text-center">
            <Button type="button" variant="outline" disabled={state.loading} onClick={() => load(state.rows.length)}>
              {state.loading ? "Loading..." : `Load ${PAGE_SIZE} more`}
            </Button>
          </div>
        ) : null}
      </div>
    </Shell>
  );
}
