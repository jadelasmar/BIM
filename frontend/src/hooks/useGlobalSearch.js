import { useEffect, useState } from "react";
import { GLOBAL_SEARCH_MIN_QUERY_LENGTH, searchResultsCurrent } from "../utils/globalSearch";

const GLOBAL_SEARCH_DEBOUNCE_MS = 250;

// Debounced results of the global search endpoint (/api/stock/search/) for a
// query: the topbar field and the Ctrl K palette both read it.
export function useGlobalSearch(endpoint, query) {
  const [groups, setGroups] = useState([]);
  // The query `groups` were loaded for.
  const [resultsQuery, setResultsQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const trimmedQuery = query.trim();

  useEffect(() => {
    if (!endpoint || trimmedQuery.length < GLOBAL_SEARCH_MIN_QUERY_LENGTH) {
      setGroups([]);
      setResultsQuery("");
      setLoading(false);
      setError("");
      return undefined;
    }

    const controller = new AbortController();
    setLoading(true);
    setError("");

    const timeoutId = window.setTimeout(async () => {
      try {
        const response = await fetch(`${endpoint}?q=${encodeURIComponent(trimmedQuery)}`, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Search failed.");
        }
        const payload = await response.json();
        setGroups(payload.groups || []);
        setResultsQuery(trimmedQuery);
        setLoading(false);
      } catch (searchError) {
        if (searchError.name !== "AbortError") {
          setError("Could not load search results.");
          setLoading(false);
        }
      }
    }, GLOBAL_SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [endpoint, trimmedQuery]);

  return {
    groups,
    loading,
    error,
    trimmedQuery,
    hasQuery: trimmedQuery.length >= GLOBAL_SEARCH_MIN_QUERY_LENGTH,
    hasResults: groups.some((group) => group.results.length),
    // False while the groups shown are still an earlier query's.
    resultsCurrent: !endpoint || searchResultsCurrent({ query: trimmedQuery, resultsQuery, loading })
  };
}
