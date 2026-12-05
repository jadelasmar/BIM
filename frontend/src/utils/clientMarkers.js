// Which clients are Silverlight, Closed or Blacklisted, by id. The page data
// carries it once ({id: letters}), so any place that only knows a client's id
// can badge it. Clients loaded from the API carry the same flags themselves.
let markersById = {};

export function setClientMarkers(map) {
  markersById = map || {};
}

export function clientFlags(id) {
  const letters = (id && markersById[String(id)]) || "";
  return {
    is_silverlight: letters.includes("s"),
    is_closed: letters.includes("c"),
    is_blacklisted: letters.includes("b")
  };
}

export const CLIENT_MARKERS = [
  { field: "is_silverlight", label: "Silverlight", tone: "info" },
  { field: "is_closed", label: "Closed", tone: "neutral" },
  { field: "is_blacklisted", label: "Blacklisted", tone: "danger" }
];

// "Acme (Closed)": for places that can only hold text, like a native dropdown.
export function clientNameWithMarkers(name, id) {
  const flags = clientFlags(id);
  const labels = CLIENT_MARKERS.filter((marker) => flags[marker.field]).map((marker) => marker.label);
  return labels.length ? `${name} (${labels.join(", ")})` : name;
}
