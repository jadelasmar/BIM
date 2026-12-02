import { assignmentStatusLabel } from "./formatters";

// A receiving record's status badge: the list and the product page share it.
export function receivingStatus(record) {
  const cancelled = record.status === "cancelled" || !record.isactive;
  return { status: cancelled ? "Cancelled" : "Recorded", statusClass: cancelled ? "inactive" : "received" };
}

// An assignment that is pending work: active with an expected return date. One
// with no date is permanent; it only shows as Assigned on units and products.
export function isTemporaryAssignment(record) {
  return record.status === "active" && Boolean(record.expected_return_date);
}

export function repairStatusLabel(record) {
  if (!record?.status) return "-";
  if (record.status === "resolved" && record.resolution) {
    return `Resolved to ${record.resolution}`;
  }
  return record.status.charAt(0).toUpperCase() + record.status.slice(1);
}

export function issueStatusLabel(record) {
  return assignmentStatusLabel(record);
}

// A reservation released by assigning it reads "Assigned", the way a delivered
// one reads "Delivered".
function wasAssigned(record) {
  return record?.status === "released" && Boolean(record.assignment);
}

export function reservationStatusLabel(record) {
  if (!record?.status) return "-";
  if (wasAssigned(record)) return "Assigned";
  return record.status.charAt(0).toUpperCase() + record.status.slice(1);
}

export function reservationStatusClass(record) {
  return wasAssigned(record) ? "issued" : record.status;
}

export function clientReturnStatusLabel(record) {
  return record.status === "cancelled" || record.isactive === false ? "Cancelled" : "Recorded";
}

export function clientReturnStatusClass(record) {
  return record.status === "cancelled" || record.isactive === false ? "inactive" : "received";
}

export function clientReturnResolutionLabel(resolution) {
  if (resolution === "repair") return "Send to repair";
  if (resolution === "available") return "Return to available";
  return resolution || "-";
}

export function deliveryStatusLabel(record) {
  if (record.status === "cancelled" || record.isactive === false) return "Cancelled";
  if (record.status === "draft") return "Draft";
  return "Delivered";
}

export function deliveryStatusClass(record) {
  if (record.status === "cancelled" || record.isactive === false) return "inactive";
  if (record.status === "draft") return "reserved";
  return "delivered";
}
