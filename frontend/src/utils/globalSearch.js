export const GLOBAL_SEARCH_MIN_QUERY_LENGTH = 2;

// Whether the results on screen belong to the query typed now. Right after the
// query changes they are still the previous query's until the new ones load,
// so the palette's Enter must not open one of them. A query too short to
// search shows no results, only actions, which always match it.
export function searchResultsCurrent({ query, resultsQuery, loading }) {
  if (query.length < GLOBAL_SEARCH_MIN_QUERY_LENGTH) return true;
  return !loading && resultsQuery === query;
}
