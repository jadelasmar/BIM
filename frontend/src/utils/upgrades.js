import { formatDate } from "./formatters";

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

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isoToLocalDate(value) {
  const match = ISO_DATE.exec(value || "");
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

// "YYYY-MM-DD" plus a number of days, counted on the calendar (no UTC shift).
export function addDays(value, days) {
  const day = isoToLocalDate(value);
  if (!day) return "";
  day.setDate(day.getDate() + days);
  const pad = (number) => String(number).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

// The seven dates of a week from its Monday (the server's week_start).
export function weekDays(weekStart) {
  return Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
}

// { weekday: "Mon", day: "07", month: "Dec" } for a board column heading.
export function dayParts(value) {
  const day = isoToLocalDate(value);
  if (!day) return { weekday: "", day: "", month: "" };
  const part = (options) => new Intl.DateTimeFormat("en-GB", options).format(day);
  return { weekday: part({ weekday: "short" }), day: part({ day: "2-digit" }), month: part({ month: "short" }) };
}

// "AB" from "Alice Brown", "?" when nobody is assigned.
export function personInitials(name) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  return words.slice(0, 2).map((word) => word[0].toUpperCase()).join("");
}

function upgradeLine(record, { withDate = false } = {}) {
  const time = record.upgrade_time ? ` ${record.upgrade_time.slice(0, 5)}` : "";
  const parts = [record.updater_number ? `updater ${record.updater_number}` : "updater not set"];
  if (withDate) parts.push(`planned ${formatDate(record.upgrade_date)}`);
  if (record.status === "upgraded") parts.push("done");
  parts.push(record.assigned_to_name || "not assigned");
  return `- ${record.client_name}${withDate ? "" : time}: ${parts.join(", ")}`;
}

// Plain text of the "This week" board (the week endpoint's answer), for Share
// week: overdue first, then each day that has upgrades. No prices.
export function upgradeWeekText(week) {
  const heading = (value) => {
    const { weekday, day, month } = dayParts(value);
    return `${weekday} ${day} ${month}`;
  };
  const lines = [
    `Client upgrades, week of ${heading(week.week_start)} to ${heading(week.week_end)} ${week.week_end.slice(0, 4)}`
  ];
  if (week.overdue.length) {
    lines.push("", `Overdue (${week.overdue.length})`, ...week.overdue.map((record) => upgradeLine(record, { withDate: true })));
  }
  for (const day of weekDays(week.week_start)) {
    const rows = week.upgrades.filter((record) => record.upgrade_date === day);
    if (!rows.length) continue;
    lines.push("", `${heading(day)}${day === week.today ? " (today)" : ""}`, ...rows.map((record) => upgradeLine(record)));
  }
  if (!week.overdue.length && !week.upgrades.length) lines.push("", "No upgrades planned this week.");
  return lines.join("\n");
}

// The "Upgraded" report (the report endpoint's answer) as text and as CSV rows.
export function upgradedReportText(report) {
  const lines = [`Upgraded from ${formatDate(report.from)} to ${formatDate(report.to)} (${report.rows.length})`];
  for (const row of report.rows) {
    const versions = `${row.from_version || "?"} -> ${row.updater_number || "?"}`;
    lines.push(`- ${formatDate(row.upgrade_date)}, ${row.client_name}: ${versions}, ${row.assigned_to_name || "not assigned"}`);
  }
  if (!report.rows.length) lines.push("No upgrades done in these dates.");
  return lines.join("\n");
}

export const UPGRADED_REPORT_CSV_HEADER = ["Date", "Client", "From version", "To version", "Technician", "Record"];

export function upgradedReportCsvRows(report) {
  return report.rows.map((row) => [
    row.upgrade_date,
    row.client_name,
    row.from_version,
    row.updater_number,
    row.assigned_to_name,
    row.upgrade_number
  ]);
}
