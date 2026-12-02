

export function compareUpdaterNumbers(a, b) {
  return b.number.localeCompare(a.number, undefined, { numeric: true });
}

// A client typed into a picker's "create" option is held locally (not saved to
// the server) until the record itself saves, same as a new Client on
// CreateDeliveryPage.
export function clientUpgradeClientPayload(value, clients) {
  if (!value) return {};
  const selected = clients.find((client) => String(client.id) === String(value));
  if (!selected) return {};
  return selected.__pending ? { client_name_input: selected.name } : { client: selected.id };
}
