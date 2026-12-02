

const API_FIELD_LABELS = {
  descript: "Product Name",
  model_name_input: "Model",
  reorder_stock_level: "Low Stock Alert",
  group_name_input: "Group",
  group_low_stock_alert_input: "Group Low Stock Alert"
};

function humanizeFieldName(field) {
  if (API_FIELD_LABELS[field]) {
    return API_FIELD_LABELS[field];
  }
  return field
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function firstApiError(details) {
  if (typeof details === "string") {
    return details;
  }
  if (Array.isArray(details)) {
    return details[0] || "";
  }
  if (!details || typeof details !== "object") {
    return "";
  }
  const firstKey = Object.keys(details)[0];
  if (!firstKey) {
    return "";
  }
  const firstValue = details[firstKey];
  const message = Array.isArray(firstValue) ? firstValue[0] : typeof firstValue === "string" ? firstValue : "";
  if (!message) {
    return "";
  }
  if (firstKey === "non_field_errors" || firstKey === "detail" || /^\d+$/.test(firstKey)) {
    return message;
  }
  if (/^this field /i.test(message)) {
    return `${humanizeFieldName(firstKey)} ${message.replace(/^this field /i, "")}`;
  }
  return message;
}
