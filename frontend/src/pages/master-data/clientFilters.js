// The Clients list chips: key (kept in the URL), label, which clients it shows.
export const CLIENT_FILTERS = [
  ["open", "Open", (client) => !client.is_closed],
  ["closed", "Closed", (client) => client.is_closed],
  ["silverlight", "Silverlight", (client) => client.is_silverlight],
  ["blacklisted", "Blacklisted", (client) => client.is_blacklisted],
  ["all", "All", () => true]
];

export function clientFilterFromUrl() {
  const value = new URLSearchParams(window.location.search).get("filter");
  return CLIENT_FILTERS.some(([key]) => key === value) ? value : "open";
}

export function clientGroupFromUrl() {
  return new URLSearchParams(window.location.search).get("group") || "";
}

// The groups the listed clients belong to. One taken from the URL stays
// selectable even while no row carries it.
export function clientGroupOptions(clients, selected) {
  return [...new Set([...clients.map((client) => client.group), selected].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b))
    .map((group) => [group, group]);
}

export function writeClientFiltersToUrl(filter, group) {
  const url = new URL(window.location.href);
  if (filter === "open") url.searchParams.delete("filter");
  else url.searchParams.set("filter", filter);
  if (group) url.searchParams.set("group", group);
  else url.searchParams.delete("group");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
}
