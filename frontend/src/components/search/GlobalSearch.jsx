import { useEffect, useRef, useState } from "react";
import { Search } from "../../constants/icons";
import { ScanButton } from "../ui";
import { stockCountText, AvailableCount } from "../common/AvailableCount";
import { ClientMarkers } from "../common/ClientMarkers";

const GLOBAL_SEARCH_MIN_QUERY_LENGTH = 2;
const GLOBAL_SEARCH_DEBOUNCE_MS = 300;

export function GlobalSearch({ data }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [groups, setGroups] = useState([]);
  const inputRef = useRef(null);
  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length >= GLOBAL_SEARCH_MIN_QUERY_LENGTH;
  const hasResults = groups.some((group) => group.results.length);
  const searchEndpoint = data.api?.search;

  useEffect(() => {
    function handleShortcut(event) {
      if ((event.ctrlKey || event.metaKey) && (event.code === "KeyK" || event.key?.toLowerCase() === "k")) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }

    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    if (!searchEndpoint || trimmedQuery.length < GLOBAL_SEARCH_MIN_QUERY_LENGTH) {
      setGroups([]);
      setLoading(false);
      setError("");
      return undefined;
    }

    const controller = new AbortController();
    setLoading(true);
    setError("");

    const timeoutId = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `${searchEndpoint}?q=${encodeURIComponent(trimmedQuery)}`,
          { signal: controller.signal }
        );
        if (!response.ok) {
          throw new Error("Search failed.");
        }
        const payload = await response.json();
        setGroups(payload.groups || []);
      } catch (searchError) {
        if (searchError.name !== "AbortError") {
          setError("Could not load search results.");
        }
      } finally {
        setLoading(false);
      }
    }, GLOBAL_SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [searchEndpoint, trimmedQuery]);

  return (
    <div className="relative order-last min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-auto sm:max-w-md">
      <label className="flex h-9 items-center gap-2 rounded-control border border-nexus-line bg-nexus-panel px-3 text-zinc-500 transition-colors focus-within:border-[var(--bim-orange-focus)] focus-within:ring-2 focus-within:ring-[rgb(var(--bim-orange-focus-rgb)/20%)]">
        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setOpen(false);
              event.currentTarget.blur();
            }
          }}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          placeholder="Search products, records, suppliers..."
          aria-label="Global search"
          className="w-full bg-transparent text-sm text-zinc-200 outline-none placeholder:text-zinc-600"
        />
        <kbd className="hidden shrink-0 rounded-[5px] border border-nexus-line bg-nexus-panel2 px-1.5 text-[11px] font-medium text-zinc-400 sm:inline">{/Mac|iPhone|iPad/.test(navigator.platform) ? "\u2318 K" : "Ctrl K"}</kbd>
        <ScanButton
          onScan={(code) => {
            setQuery(code);
            setOpen(true);
          }}
          className="h-7 w-7"
        />
      </label>

      {open && hasQuery ? (
        <div className="absolute z-30 mt-2 max-h-96 w-full overflow-auto rounded-md border border-nexus-line bg-nexus-panel p-1 text-left shadow-panel">
          {loading ? <div className="px-3 py-3 text-sm text-zinc-400">Searching...</div> : null}
          {!loading && error ? (
            <div className="px-3 py-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</div>
          ) : null}
          {!loading && !error && !hasResults ? (
            <div className="px-3 py-3 text-sm text-zinc-400">No results for &quot;{trimmedQuery}&quot;.</div>
          ) : null}
          {!loading && !error
            ? groups.map((group) => (
                <div key={group.key} className="py-1">
                  <p className="px-3 py-1 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                    {group.label} ({group.count})
                  </p>
                  {group.results.map((result) => (
                    <div key={`${group.key}-${result.id}`} className="flex flex-col rounded hover:bg-nexus-panel2 sm:flex-row sm:items-center">
                      <a
                        href={result.href}
                        onMouseDown={(event) => event.preventDefault()}
                        className="flex min-w-0 flex-col items-start px-3 py-2 text-left sm:flex-1"
                      >
                        <span className="max-w-full truncate text-sm font-semibold text-white">{result.title}</span>
                        {result.subtitle ? (
                          <span className="max-w-full truncate text-xs text-zinc-400">{result.subtitle}</span>
                        ) : null}
                        <ClientMarkers id={result.client_id} />
                      </a>
                      {result.available_units === undefined ? null : result.units_href ? (
                        <a
                          href={result.units_href}
                          onMouseDown={(event) => event.preventDefault()}
                          aria-label={`View available units of ${result.title}: ${stockCountText(result.available_units, result.total_units)}`}
                          title="View available units"
                          className="mx-3 mb-2 shrink-0 self-start rounded border border-nexus-line px-2 py-1 hover:border-[var(--bim-orange-focus)] sm:mx-0 sm:mb-0 sm:mr-1 sm:self-center"
                        >
                          <AvailableCount available={result.available_units} total={result.total_units} />
                        </a>
                      ) : (
                        <AvailableCount available={result.available_units} total={result.total_units} className="mx-3 mb-2 shrink-0 sm:mx-0 sm:mb-0 sm:mr-3" />
                      )}
                    </div>
                  ))}
                </div>
              ))
            : null}
        </div>
      ) : null}
    </div>
  );
}
