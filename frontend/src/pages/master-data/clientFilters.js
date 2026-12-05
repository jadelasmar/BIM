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

export function writeClientFilterToUrl(filter) {
  const url = new URL(window.location.href);
  if (filter === "open") url.searchParams.delete("filter");
  else url.searchParams.set("filter", filter);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
}
