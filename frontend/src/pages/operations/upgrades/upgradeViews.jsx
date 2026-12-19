import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Copy, Printer } from "../../../constants/icons";
import { TONE_COLORS } from "../../../constants/toneColors";
import Icon from "../../../components/common/Icon";
import { Button, DateInput, EmptyState, useToast } from "../../../components/ui";
import { Field } from "../../../components/common/forms";
import { TableMessage } from "../../../components/common/display";
import { ClickableRow, EntityLink, RecordNumberLink } from "../../../components/common/links";
import { UpdaterLink, upgradeTime } from "../../../components/upgrades/UpgradeTable";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import logoPrimary from "../../../assets/brand/logo-primary.svg";
import { copyText } from "../../../utils/clipboard";
import { downloadCsv } from "../../../utils/csv";
import { formatCount, formatDate, todayLocal } from "../../../utils/formatters";
import {
  UPGRADED_REPORT_CSV_HEADER,
  addDays,
  dayParts,
  personInitials,
  upgradeWeekText,
  upgradedReportCsvRows,
  upgradedReportText,
  weekDays
} from "../../../utils/upgrades";

const AVATAR_TONES = [
  TONE_COLORS.blueSoft15,
  TONE_COLORS.purpleSoft15,
  TONE_COLORS.greenSoft15,
  TONE_COLORS.cyanSoft15,
  TONE_COLORS.indigoSoft15,
  TONE_COLORS.pinkSoft10
];

// The technician's initials in a tinted circle; the same name always gets the same tint.
function TechnicianAvatar({ name }) {
  const tone = name
    ? AVATAR_TONES[[...name].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % AVATAR_TONES.length]
    : TONE_COLORS.zincSoft15;
  return (
    <span aria-hidden="true" className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${tone}`}>
      {personInitials(name)}
    </span>
  );
}

// One upgrade on the board: a link to its record, the left edge coloured by
// state (red overdue, green done, orange planned) and the state also in words.
function WeekUpgradeCard({ record, overdue = false }) {
  const done = record.status === "upgraded";
  const edge = overdue ? "bg-[rgb(var(--bim-red-rgb))]" : done ? "bg-[rgb(var(--bim-green-rgb))]" : "bg-[rgb(var(--bim-orange-rgb))]";
  const state = overdue ? `Overdue, planned ${formatDate(record.upgrade_date)}` : done ? "Done" : "Planned";
  const stateClass = overdue ? "text-[var(--tone-red-text)]" : done ? "text-[var(--tone-green-text)]" : "text-zinc-400";
  const time = upgradeTime(record);
  return (
    <li>
      <a
        href={`/operations/upgrades/${record.id}/`}
        className="relative block overflow-hidden rounded-control border border-nexus-line bg-nexus-panel py-2.5 pl-4 pr-3 transition-colors hover:bg-nexus-panel2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bim-orange-focus)]"
      >
        <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${edge}`} />
        <span className="block truncate text-sm font-semibold text-white">{record.client_name}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-400">
          <span className="font-mono">{record.updater_number ? `Updater ${record.updater_number}` : "Updater not set"}</span>
          {time && !done ? <span className="tabular-nums">{time}</span> : null}
        </span>
        <span className="mt-2 flex items-center gap-2">
          <TechnicianAvatar name={record.assigned_to_name} />
          <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">{record.assigned_to_name || "Not assigned"}</span>
        </span>
        <span className={`mt-1.5 block text-[11px] font-medium ${stateClass}`}>{state}</span>
      </a>
    </li>
  );
}

function BoardColumn({ label, heading, tone = "", count, children, current = false }) {
  return (
    <section
      aria-label={label}
      aria-current={current ? "date" : undefined}
      className={`flex min-w-0 flex-col rounded-panel border p-2 ${tone || "border-nexus-line bg-nexus-panel2"}`}
    >
      <header className="flex items-end justify-between gap-2 px-1.5 pb-2 pt-1">
        {heading}
        <span className="text-xs tabular-nums text-zinc-400">{formatCount(count)}</span>
      </header>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}

function weekLabel(week) {
  const start = dayParts(week.week_start);
  return `${start.day} ${start.month} to ${formatDate(week.week_end)}`;
}

// "This week": overdue lane plus Monday to Sunday of the chosen week, from the
// server (its date decides today and overdue). weekDate "" is the current week.
export function UpgradeWeekView({ data, weekDate, onWeekDate, onOpenReport }) {
  const { showSuccess, showError } = useToast();
  const url = `${data.api.clientUpgradeWeek}${weekDate ? `?${new URLSearchParams({ date: weekDate })}` : ""}`;
  const { value: week, loading, error } = useUpgradeResource(url, "Could not load this week's upgrades.");
  const isCurrent = week ? week.today >= week.week_start && week.today <= week.week_end : true;

  async function shareWeek() {
    try {
      await copyText(upgradeWeekText(week));
      showSuccess("Week copied. Paste it into a message or email.");
    } catch {
      showError("Could not copy the week.");
    }
  }

  return (
    <section className="mt-4" aria-label="This week">
      <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            aria-label="Previous week"
            disabled={!week}
            onClick={() => onWeekDate(addDays(week.week_start, -7))}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button type="button" variant="outline" disabled={isCurrent} onClick={() => onWeekDate("")}>
            This week
          </Button>
          <Button
            type="button"
            variant="outline"
            aria-label="Next week"
            disabled={!week}
            onClick={() => onWeekDate(addDays(week.week_start, 7))}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <h2 className="ml-1 text-base font-semibold text-white tabular-nums">{week ? weekLabel(week) : "Loading week..."}</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!week} onClick={shareWeek}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Share week
          </Button>
          <Button type="button" variant="outline" onClick={onOpenReport}>
            <Icon name="check-circle-2" className="h-4 w-4" />
            Upgraded report
          </Button>
        </div>
      </div>

      {error ? (
        <EmptyState className="rounded-panel border border-nexus-line bg-nexus-panel" title={error} />
      ) : !week ? (
        <p className="rounded-panel border border-nexus-line bg-nexus-panel px-4 py-8 text-center text-sm text-zinc-400">
          {loading ? "Loading this week's upgrades..." : ""}
        </p>
      ) : (
        <div className="overflow-x-auto pb-1">
          <div className="grid gap-2 md:min-w-[1120px] md:grid-cols-8">
            <BoardColumn
              label="Overdue"
              count={week.overdue.length}
              tone="border-[rgb(var(--bim-red-rgb)/40%)] bg-red-500/5"
              heading={
                <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--tone-red-text)]">
                  <Icon name="triangle-alert" className="h-4 w-4" />
                  Overdue
                </span>
              }
            >
              {week.overdue.length ? (
                week.overdue.map((record) => <WeekUpgradeCard key={record.id} record={record} overdue />)
              ) : (
                <li className="px-1.5 py-2 text-xs text-zinc-400">Nothing overdue.</li>
              )}
            </BoardColumn>
            {weekDays(week.week_start).map((day) => {
              const rows = week.upgrades.filter((record) => record.upgrade_date === day);
              const parts = dayParts(day);
              const today = day === week.today;
              return (
                <BoardColumn
                  key={day}
                  label={`${parts.weekday} ${parts.day} ${parts.month}${today ? ", today" : ""}`}
                  current={today}
                  count={rows.length}
                  tone={today ? "border-[var(--bim-orange-focus)] bg-[var(--bim-orange-soft)]" : ""}
                  heading={
                    <span className="flex flex-col">
                      <span className={`text-[11px] font-semibold uppercase tracking-wide ${today ? "text-[var(--bim-orange-text)]" : "text-zinc-400"}`}>
                        {today ? `Today, ${parts.weekday}` : parts.weekday}
                      </span>
                      <span className="flex items-baseline gap-1.5">
                        <span className={`text-3xl font-semibold leading-none tracking-tight tabular-nums ${today ? "text-[var(--bim-orange-text)]" : "text-white"}`}>
                          {parts.day}
                        </span>
                        <span className="text-xs text-zinc-400">{parts.month}</span>
                      </span>
                    </span>
                  }
                >
                  {rows.length ? (
                    rows.map((record) => <WeekUpgradeCard key={record.id} record={record} />)
                  ) : (
                    <li className="px-1.5 py-2 text-xs text-zinc-400">Nothing planned.</li>
                  )}
                </BoardColumn>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

// The report on a white A4 sheet, through the same print portal as the record
// notes. Versions, dates and technicians only; never a price.
function UpgradedReportSheet({ report, onClose }) {
  useEffect(() => {
    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="print-portal" role="dialog" aria-modal="true" aria-label="Print preview">
      <div className="print-toolbar">
        <button type="button" className="print-toolbar-primary" onClick={() => window.print()}>
          Print
        </button>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="print-stage">
        <article className="print-sheet" aria-label="Upgraded report">
          <header className="print-note-header">
            <img src={logoPrimary} alt="BIMPOS" className="print-note-logo" />
            <div className="print-note-heading">
              <h1>Upgraded Report</h1>
              <p className="print-note-number">
                {formatDate(report.from)} to {formatDate(report.to)}
              </p>
              <p>Printed: {formatDate(todayLocal())}</p>
            </div>
          </header>
          <table className="print-note-table">
            <caption>Upgrades done ({report.rows.length})</caption>
            <thead>
              <tr>
                <th>Date</th>
                <th>Client</th>
                <th>From</th>
                <th>To</th>
                <th>Technician</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row) => (
                <tr key={row.id}>
                  <td>{formatDate(row.upgrade_date)}</td>
                  <td>{row.client_name}</td>
                  <td className="print-note-sku">{row.from_version || "-"}</td>
                  <td className="print-note-sku">{row.updater_number || "-"}</td>
                  <td>{row.assigned_to_name || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <footer className="print-note-footer">Built for BIMPOS</footer>
        </article>
      </div>
    </div>,
    document.body
  );
}

// "Upgraded": completed upgrades between two dates (empty means the server's
// current month), with Copy as text, Print and Download CSV.
export function UpgradedReportView({ data, from, to, onRange }) {
  const { showSuccess, showError } = useToast();
  const [printing, setPrinting] = useState(false);
  const reversed = Boolean(from && to && from > to);
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const url = reversed ? "" : `${data.api.clientUpgradeReport}${params.toString() ? `?${params}` : ""}`;
  const { value: report, loading, error } = useUpgradeResource(url, "Could not load the Upgraded report.");
  const shown = reversed ? null : report;

  async function copyReport() {
    try {
      await copyText(upgradedReportText(shown));
      showSuccess("Report copied.");
    } catch {
      showError("Could not copy the report.");
    }
  }

  return (
    <section className="mt-4" aria-label="Upgraded report">
      <div className="mb-3 flex flex-col gap-3 rounded-panel border border-nexus-line bg-nexus-panel p-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="grid gap-3 sm:grid-cols-[repeat(2,minmax(0,11rem))_auto] sm:items-end">
          <Field label="From">
            <DateInput value={from || shown?.from || ""} max={to || undefined} onChange={(value) => onRange(value, to || shown?.to || "")} />
          </Field>
          <Field label="To">
            <DateInput value={to || shown?.to || ""} min={from || undefined} onChange={(value) => onRange(from || shown?.from || "", value)} />
          </Field>
          <Button type="button" variant="ghost" disabled={!from && !to} onClick={() => onRange("", "")}>
            This month
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!shown} onClick={copyReport}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy as text
          </Button>
          <Button type="button" variant="outline" disabled={!shown} onClick={() => setPrinting(true)}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!shown}
            onClick={() => downloadCsv(`upgraded-${shown.from}-to-${shown.to}.csv`, UPGRADED_REPORT_CSV_HEADER, upgradedReportCsvRows(shown))}
          >
            <Icon name="download" className="h-4 w-4" />
            Download CSV
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
        {shown ? (
          <p className="border-b border-nexus-line px-4 py-3 text-sm text-zinc-400">
            <span className="font-semibold text-white tabular-nums">{formatCount(shown.rows.length)}</span>{" "}
            {shown.rows.length === 1 ? "upgrade" : "upgrades"} done from {formatDate(shown.from)} to {formatDate(shown.to)}
          </p>
        ) : null}
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Client</th>
                <th className="px-4 py-3 font-medium">From version</th>
                <th className="px-4 py-3 font-medium">To version</th>
                <th className="px-4 py-3 font-medium">Technician</th>
                <th className="px-4 py-3 font-medium">Record</th>
              </tr>
            </thead>
            <tbody>
              {reversed ? (
                <TableMessage message="The From date must be on or before the To date." />
              ) : error ? (
                <TableMessage message={error} />
              ) : !shown ? (
                <TableMessage message={loading ? "Loading the Upgraded report..." : ""} />
              ) : !shown.rows.length ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState title="No upgrades done in these dates." description="Pick other dates, or mark an upgrade as Upgraded from its record." />
                  </td>
                </tr>
              ) : (
                shown.rows.map((row) => {
                  const href = `/operations/upgrades/${row.id}/`;
                  return (
                    <ClickableRow key={row.id} href={href} className="border-t border-nexus-line hover:bg-nexus-panel2">
                      <td className="whitespace-nowrap px-4 py-3 text-zinc-300">{formatDate(row.upgrade_date)}</td>
                      <td className="px-4 py-3 font-semibold text-white">
                        <EntityLink href={row.client ? `/clients/${row.client}/` : null}>{row.client_name}</EntityLink>
                      </td>
                      <td className="px-4 py-3 font-mono text-zinc-400">{row.from_version || "-"}</td>
                      <td className="px-4 py-3 font-mono text-zinc-200">
                        <UpdaterLink data={data} id={row.updater} number={row.updater_number} />
                      </td>
                      <td className="px-4 py-3 text-zinc-300">
                        <span className="flex items-center gap-2">
                          <TechnicianAvatar name={row.assigned_to_name} />
                          {row.assigned_to_name || "Not assigned"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <RecordNumberLink href={href}>{row.upgrade_number}</RecordNumberLink>
                      </td>
                    </ClickableRow>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      {printing && shown ? <UpgradedReportSheet report={shown} onClose={() => setPrinting(false)} /> : null}
    </section>
  );
}
