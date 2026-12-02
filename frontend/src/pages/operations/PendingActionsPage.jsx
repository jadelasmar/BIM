import { useEffect, useState } from "react";
import { ChevronRight } from "../../constants/icons";
import { formatCount } from "../../utils/formatters";
import { Shell } from "../../components/layout/Shell";
import { isTemporaryAssignment } from "../../utils/recordStatus";
import { IssueRecordsTable } from "./issues/IssueRecordsPage";
import { RepairRecordsTable } from "./repairs/RepairRecordsPage";
import { ReservationRecordsTable } from "./reservations/ReservationRecordsPage";

// Everything on the Command Center "Pending Actions" card, in one place: the
// active reservations, temporary assignments and repairs, newest work that needs
// attention first (overdue assignments, repairs with no supplier).
export function PendingActionsPage({ data }) {
  const [sections, setSections] = useState({
    reservations: { records: [], loading: true, error: "" },
    issues: { records: [], loading: true, error: "" },
    repairs: { records: [], loading: true, error: "" }
  });

  useEffect(() => {
    const controller = new AbortController();
    const sources = [
      ["reservations", data.api.reservations, "reservation records"],
      ["issues", data.api.issues, "assignment records", isTemporaryAssignment],
      ["repairs", data.api.repairs, "repair records"]
    ];

    sources.forEach(async ([key, url, label, isPending = (record) => record.status === "active"]) => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (response.status === 403) {
          setSections((current) => ({ ...current, [key]: { records: [], loading: false, error: "", hidden: true } }));
          return;
        }
        if (!response.ok) throw new Error(`Could not load ${label}.`);
        const records = (await response.json()).filter(isPending);
        setSections((current) => ({ ...current, [key]: { records, loading: false, error: "" } }));
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setSections((current) => ({ ...current, [key]: { records: [], loading: false, error: loadError.message } }));
        }
      }
    });

    return () => controller.abort();
  }, [data.api.reservations, data.api.issues, data.api.repairs]);

  const issueRecords = [...sections.issues.records].sort((a, b) => Number(Boolean(b.is_overdue)) - Number(Boolean(a.is_overdue)));
  const repairRecords = [...sections.repairs.records].sort((a, b) => Number(!b.vendor) - Number(!a.vendor));
  const overdueCount = issueRecords.filter((record) => record.is_overdue).length;
  const noVendorCount = repairRecords.filter((record) => !record.vendor).length;
  const blocks = [
    {
      key: "reservations",
      title: "Active Reservations",
      detail: "Held stock that has not been delivered or released yet.",
      href: "/operations/reservations/",
      section: sections.reservations,
      table: <ReservationRecordsTable records={sections.reservations.records} loading={sections.reservations.loading} error={sections.reservations.error} />
    },
    {
      key: "issues",
      title: "Temporary Assignments",
      detail: overdueCount ? `${formatCount(overdueCount)} overdue, shown first.` : "Units lent to staff with a return date, not returned yet.",
      href: "/operations/issues/",
      section: sections.issues,
      table: (
        <IssueRecordsTable
          records={issueRecords}
          loading={sections.issues.loading}
          error={sections.issues.error}
          emptyTitle="No temporary assignments are open."
          emptyDescription="Assignments with no expected return date are not pending work."
        />
      )
    },
    {
      key: "repairs",
      title: "Active Repairs",
      detail: noVendorCount ? `${formatCount(noVendorCount)} without a supplier, shown first.` : "Units still at repair that have not been resolved.",
      href: "/operations/repairs/",
      section: sections.repairs,
      table: <RepairRecordsTable records={repairRecords} loading={sections.repairs.loading} error={sections.repairs.error} />
    }
  ].filter((block) => !block.section.hidden);

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <a href={data.routes.operations || "/operations/"} className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
          <ChevronRight className="h-4 w-4 rotate-180" />
          Back to Operations
        </a>
        <h1 className="mt-3 bim-page-title">Pending Actions</h1>
        <p className="bim-page-description">Open jobs that still need to be delivered, returned, or resolved.</p>
      </header>

      {blocks.map((block) => (
        <section key={block.key} className="mb-8">
          <div className="flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 className="bim-section-title">
                {block.title} ({block.section.loading ? "-" : formatCount(block.section.records.length)})
              </h2>
              <p className="bim-helper-text mt-1">{block.detail}</p>
            </div>
            <a href={block.href} className="text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
              View all records
            </a>
          </div>
          {block.table}
        </section>
      ))}
    </Shell>
  );
}
