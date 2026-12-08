// The client picker's search rules, kept free of imports so tests can run them.

// The client list before it arrives. The picker offers nothing for it: an
// unloaded list would make every client look new.
export const NOT_LOADED = [];

// Three letters then digits is how a Client ID looks; nobody is named that.
const CLIENT_ID_PATTERN = /^[a-z]{3}\d+$/i;

// isHidden marks the closed clients while "Include closed" is off.
export function searchClients(options, query, isHidden) {
  const term = query.trim().toLowerCase();
  const fields = (client) => [client.name, client.client_code, client.group].map((value) => (value || "").toLowerCase());
  const found = term ? options.filter((client) => fields(client).some((value) => value.includes(term))) : options;
  const matches = isHidden ? found.filter((client) => !isHidden(client)) : found;
  const closed = term && isHidden ? found.filter((client) => isHidden(client)) : [];
  // Closed matches are pointed out when nothing open matches, or when one of
  // them is exactly what was typed (by name or Client ID).
  const exactClosed = closed.some((client) => fields(client).slice(0, 2).some((value) => value.trim() === term));
  const looksLikeId = CLIENT_ID_PATTERN.test(term);

  return {
    matches,
    closedMatches: !matches.length || exactClosed ? closed.length : 0,
    canCreate: Boolean(term) && !found.length && !looksLikeId,
    emptyText: looksLikeId ? "No client with that ID" : "No matches found."
  };
}
