// The client picker's search rules, kept free of imports so tests can run them.

// The client list before it arrives. The picker offers nothing for it: an
// unloaded list would make every client look new.
export const NOT_LOADED = [];

// Three letters then digits is how a Client ID looks; nobody is named that.
const CLIENT_ID_PATTERN = /^[a-z]{3}\d+$/i;

const clientFields = (client) => [client.name, client.client_code, client.group].map((value) => (value || "").toLowerCase());

// The clients whose name, Client ID or Group contains the text: the one match
// rule for the picker and for tick-lists such as the updater rollout.
export function filterClients(options, query) {
  const term = query.trim().toLowerCase();
  return term ? options.filter((client) => clientFields(client).some((value) => value.includes(term))) : options;
}

// isHidden marks the closed clients while "Include closed" is off.
export function searchClients(options, query, isHidden) {
  const term = query.trim().toLowerCase();
  const fields = clientFields;
  const found = filterClients(options, query);
  const matches = isHidden ? found.filter((client) => !isHidden(client)) : found;
  const closed = term && isHidden ? found.filter((client) => isHidden(client)) : [];
  // Closed matches are pointed out when nothing open matches, or when one of
  // them is exactly what was typed (by name or Client ID).
  const exactClosed = closed.some((client) => fields(client).slice(0, 2).some((value) => value.trim() === term));
  const looksLikeId = CLIENT_ID_PATTERN.test(term);

  return {
    matches,
    closedMatches: !matches.length || exactClosed ? closed.length : 0,
    // Partial matches do not block Create; only a client already named exactly
    // this (open or closed) or something that looks like a Client ID does.
    canCreate: Boolean(term) && !looksLikeId && !options.some((client) => (client.name || "").trim().toLowerCase() === term),
    emptyText: looksLikeId ? "No client with that ID" : "No matches found."
  };
}
