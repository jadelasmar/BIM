import { useEffect, useState } from "react";
import { Search } from "../../constants/icons";
import { timelineKindMeta, toneClasses } from "../../constants/uiRegistry";
import Icon from "../../components/common/Icon";
import { EntityLink, RecordNumberLink } from "../../components/common/links";
import { Shell } from "../../components/layout/Shell";
import { UnitSerial, UnitWhere } from "../../components/stock/genericUnits";
import { Badge, Card, EmptyState, ScanButton } from "../../components/ui";
import { formatCount, formatDate } from "../../utils/formatters";

const SERIAL_LOOKUP_MIN_QUERY_LENGTH = 2;
const SERIAL_LOOKUP_DEBOUNCE_MS = 250;

function readLookupParams() {
  const params = new URLSearchParams(window.location.search);
  return { query: params.get("q") || "", unitId: params.get("unit") || "" };
}

function writeLookupParams(query, unitId) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (unitId) params.set("unit", unitId);
  const search = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
}

function useJson(url) {
  const [state, setState] = useState({ value: null, loading: false, error: "" });
  useEffect(() => {
    if (!url) {
      setState({ value: null, loading: false, error: "" });
      return undefined;
    }
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: "" }));
    fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } })
      .then((response) => {
        if (!response.ok) throw new Error(response.status === 403 ? "You do not have access to this." : "Could not load it.");
        return response.json();
      })
      .then((value) => setState({ value, loading: false, error: "" }))
      .catch((loadError) => {
        if (loadError.name !== "AbortError") setState({ value: null, loading: false, error: loadError.message });
      });
    return () => controller.abort();
  }, [url]);
  return state;
}

// Find any unit by a full or partial serial (typed or scanned), sold, removed
// and long-delivered ones included, and read its whole life as a timeline.
export function SerialLookupPage({ data }) {
  const permissions = data.permissions || {};
  const [initial] = useState(readLookupParams);
  const [query, setQuery] = useState(initial.query);
  const [debounced, setDebounced] = useState(initial.query.trim());
  const [unitId, setUnitId] = useState(initial.unitId);
  const endpoint = data.api?.serialLookup;
  const canSearch = Boolean(permissions.canViewStockUnits && endpoint);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setDebounced(query.trim()), SERIAL_LOOKUP_DEBOUNCE_MS);
    return () => window.clearTimeout(timeoutId);
  }, [query]);

  const searchUrl =
    canSearch && debounced.length >= SERIAL_LOOKUP_MIN_QUERY_LENGTH ? `${endpoint}?${new URLSearchParams({ q: debounced })}` : null;
  const lookup = useJson(searchUrl);
  const results = searchUrl ? lookup.value?.results || [] : [];
  const count = searchUrl ? lookup.value?.count || 0 : 0;

  // Keep the chosen unit while it is in the results; otherwise open the best match.
  useEffect(() => {
    if (!lookup.value || !searchUrl) return;
    const rows = lookup.value.results;
    if (rows.some((row) => String(row.id) === String(unitId))) return;
    const exact = rows.find((row) => row.serial_number.toLowerCase() === debounced.toLowerCase());
    setUnitId(exact || rows.length === 1 ? String((exact || rows[0]).id) : "");
  }, [lookup.value, searchUrl, debounced, unitId]);

  useEffect(() => {
    writeLookupParams(debounced, unitId);
  }, [debounced, unitId]);

  const selected = results.find((row) => String(row.id) === String(unitId)) || null;

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Serial Lookup</h1>
        <p className="bim-page-description">Find any unit by its serial, even sold, removed or delivered years ago, and see its whole history.</p>
      </header>

      {!canSearch ? (
        <Card>
          <EmptyState icon="scan-barcode" title="No access to stock units" description="Ask an administrator for stock unit access to look up serials." />
        </Card>
      ) : (
        <>
          <label className="flex h-14 items-center gap-3 rounded-panel border border-nexus-line bg-nexus-panel px-4 text-zinc-400 shadow-panel transition-colors focus-within:border-[var(--bim-orange-focus)] focus-within:ring-2 focus-within:ring-[rgb(var(--bim-orange-focus-rgb)/20%)]">
            <Search className="h-5 w-5 shrink-0" aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Type or scan a serial, full or partial"
              aria-label="Serial number"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              className="w-full bg-transparent font-mono text-lg text-zinc-100 outline-none placeholder:font-sans placeholder:text-base placeholder:text-zinc-500"
            />
            <ScanButton onScan={(code) => setQuery(code)} label="Scan a serial" className="h-10 w-10" />
          </label>

          {!searchUrl ? (
            <Card className="mt-4">
              <EmptyState
                icon="scan-barcode"
                title="Type or scan a serial"
                description="At least 2 characters. Every unit is searched: in stock, delivered, sold, returned and removed."
              />
            </Card>
          ) : lookup.error ? (
            <p className="mt-4 text-sm font-semibold text-[var(--tone-red-text)]">{lookup.error}</p>
          ) : lookup.value && !results.length ? (
            <Card className="mt-4">
              <EmptyState icon="package-x" title={`No unit has a serial containing "${debounced}"`} description="Check the characters, or scan the barcode instead." />
            </Card>
          ) : (
            <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
              <LookupResults results={results} count={count} loading={lookup.loading} selectedId={unitId} onSelect={setUnitId} />
              {selected ? (
                <UnitHistory data={data} unit={selected} canViewHistory={Boolean(permissions.canViewMovementHistory)} />
              ) : (
                <Card className="hidden lg:block">
                  <EmptyState icon="scan-barcode" title="Pick a unit" description="Its history shows here." />
                </Card>
              )}
            </div>
          )}
        </>
      )}
    </Shell>
  );
}

function LookupResults({ results, count, loading, selectedId, onSelect }) {
  return (
    <Card className="self-start overflow-hidden" aria-label="Matching units">
      <div className="flex items-center justify-between gap-3 border-b border-nexus-line px-4 py-3">
        <h2 className="bim-section-title">Matching units</h2>
        <span className="text-xs text-zinc-400">{loading ? "Searching..." : `${formatCount(count)} ${count === 1 ? "unit" : "units"}`}</span>
      </div>
      <ul className="max-h-[60vh] overflow-y-auto p-2">
        {results.map((unit) => {
          const active = String(unit.id) === String(selectedId);
          return (
            <li key={unit.id}>
              <button
                type="button"
                onClick={() => onSelect(String(unit.id))}
                aria-pressed={active}
                className={`w-full rounded-control px-3 py-2.5 text-left hover:bg-nexus-panel2 ${active ? "bg-nexus-panel2 shadow-[inset_0_0_0_1px_rgb(var(--bim-orange-focus-rgb)/45%)]" : ""}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className={`min-w-0 truncate font-mono text-sm font-semibold ${active ? "text-[var(--bim-orange-text)]" : "text-zinc-100"}`}>
                    {unit.serial_is_generated ? "No serial" : unit.serial_number}
                  </span>
                  <Badge status={unit.status}>{unit.status_label}</Badge>
                </span>
                <span className="mt-1 block truncate text-xs text-zinc-400">{unit.product.name}</span>
                <span className="block truncate text-xs text-zinc-400">{unit.location?.text}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {count > results.length ? (
        <p className="border-t border-nexus-line px-4 py-2 text-xs text-zinc-400">
          Showing the closest {formatCount(results.length)} of {formatCount(count)}. Type more of the serial to narrow it.
        </p>
      ) : null}
    </Card>
  );
}

function UnitHistory({ data, unit, canViewHistory }) {
  const history = useJson(canViewHistory ? `${data.api.serialLookup}${unit.id}/` : null);
  const steps = history.value?.steps || [];

  return (
    <Card className="self-start" aria-label={`History of ${unit.serial_number}`}>
      <div className="flex flex-col gap-3 border-b border-nexus-line px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-xl font-semibold text-zinc-100">
            <UnitSerial unit={unit} />
          </p>
          <p className="mt-1 text-sm text-zinc-400">
            <EntityLink href={unit.product.href}>{unit.product.name}</EntityLink>
            {unit.product.sku ? <span className="ml-2 font-mono text-xs text-zinc-400">{unit.product.sku}</span> : null}
          </p>
        </div>
        <Badge status={unit.status} className="self-start">
          {unit.status_label}
        </Badge>
      </div>
      <div className="border-b border-nexus-line px-5 py-3 text-sm">
        <span className="mr-2 text-zinc-400">Where now</span>
        <span className="text-zinc-200">
          <UnitWhere location={unit.location} />
        </span>
      </div>

      <div className="px-5 py-4">
        <h2 className="bim-section-title">History</h2>
        {!canViewHistory ? (
          <p className="mt-2 text-sm text-zinc-400">You can see where this unit is, not its history (stock movement access is needed).</p>
        ) : history.loading ? (
          <p className="mt-2 text-sm text-zinc-400">Loading history...</p>
        ) : history.error ? (
          <p className="mt-2 text-sm font-semibold text-[var(--tone-red-text)]">{history.error}</p>
        ) : !steps.length ? (
          <p className="mt-2 text-sm text-zinc-400">No history recorded for this unit.</p>
        ) : (
          <ol className="mt-4" aria-label="Unit history, oldest first">
            {steps.map((step, index) => (
              <TimelineStep key={`${step.kind}-${step.reference}-${index}`} step={step} last={index === steps.length - 1} />
            ))}
          </ol>
        )}
      </div>
    </Card>
  );
}

function TimelineStep({ step, last }) {
  const meta = timelineKindMeta[step.kind] || timelineKindMeta.other;
  // The record number is shown as its own link, so it is cut from the label.
  const suffix = step.reference ? ` (${step.reference})` : "";
  const label = suffix && step.label.endsWith(suffix) ? step.label.slice(0, -suffix.length) : step.label;
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {last ? null : <span className="absolute bottom-0 left-4 top-9 w-px bg-nexus-line" aria-hidden="true" />}
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${toneClasses[meta.tone] || toneClasses.gray}`}>
        <Icon name={meta.icon} className="h-4 w-4" />
      </span>
      <div className="min-w-0 pt-1">
        <p className="text-sm font-semibold text-zinc-100">
          {label}
          {step.reference ? (
            <span className="ml-2">
              {step.href ? <RecordNumberLink href={step.href}>{step.reference}</RecordNumberLink> : <span className="font-mono text-xs">{step.reference}</span>}
            </span>
          ) : null}
        </p>
        <p className="mt-0.5 text-xs text-zinc-400">
          {meta.label} · {formatDate(step.date)}
          {step.by ? ` · by ${step.by}` : ""}
        </p>
      </div>
    </li>
  );
}
