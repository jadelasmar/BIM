import { ChevronRight, Plus } from "../../constants/icons";
import Icon from "../../components/common/Icon";
import { toneClasses, workflowMeta } from "../../constants/uiRegistry";
import { formatCount } from "../../utils/formatters";
import { NeedsAttention } from "../../components/dashboard/NeedsAttention";
import { Shell } from "../../components/layout/Shell";
import { Button } from "../../components/ui";

// The page has three tiers: open work first, the four workflows used every day as
// big cards, and everything else as compact rows grouped by purpose. Live counts come
// from the same dashboard providers as the Command Center (apps/stock/dashboard.py
// stat keys). `primary: true` marks a daily workflow; the rest go to the list.
const MORE_GROUPS = ["Holds & loans", "Repairs & returns", "Corrections & setup"];

export function OperationsPage({ data }) {
  const enabled = (label) => data.quickActions.some((action) => action.label === label && action.enabled);
  const stats = Object.fromEntries(
    (data.dashboard?.sections || []).flatMap((section) => section.stats).map((stat) => [stat.key, stat])
  );
  const count = (key, suffix) => (stats[key] ? { value: stats[key].value, suffix, href: stats[key].href } : null);
  const openWork = (data.dashboard?.attention || []).filter((item) => item.module === "operations" || item.module === "clients");
  const openRequests = (data.dashboard?.sections || []).find((section) => section.key === "client_requests")?.headline;

  const workflows = [
    {
      group: "Daily",
      primary: true,
      title: "Receive Stock",
      detail: "Record supplier receipts with delivery or reference details.",
      href: data.routes.receiveStock,
      recordsHref: data.routes.receivingRecords,
      enabled: enabled("Receive Stock"),
      count: count("received_30_days", "received in the last 30 days"),
      ...workflowMeta.receive_stock
    },
    {
      group: "Corrections & setup",
      title: "Add Unit",
      detail: "Create manual stock units from count or correction.",
      href: data.routes.addStockUnit,
      recordsHref: data.routes.inventory,
      enabled: enabled("Add Unit"),
      ...workflowMeta.add_stock_unit
    },
    {
      group: "Daily",
      primary: true,
      title: "Create Delivery",
      detail: "Dispatch available stock units.",
      href: data.routes.createDelivery,
      recordsHref: data.routes.deliveryRecords,
      enabled: enabled("Create Delivery"),
      count: count("deliveries", "deliveries so far"),
      ...workflowMeta.create_delivery
    },
    {
      group: "Corrections & setup",
      title: "Remove Unit",
      detail: "Permanently remove a unit for damage, loss, theft, or write-off.",
      href: data.routes.createRemoval,
      recordsHref: data.routes.removalRecords,
      enabled: enabled("Remove Unit"),
      ...workflowMeta.create_removal
    },
    {
      group: "Holds & loans",
      title: "Create Reservation",
      detail: "Hold available units for a person, client, or job.",
      href: data.routes.createReservation,
      recordsHref: data.routes.reservationRecords,
      enabled: enabled("Create Reservation"),
      count: count("active_reservations", "active"),
      ...workflowMeta.create_reservation
    },
    {
      group: "Holds & loans",
      title: "Create Assignment",
      detail: "Assign available units to an employee, with a return date if they are coming back.",
      href: data.routes.createIssue,
      recordsHref: data.routes.issueRecords,
      enabled: enabled("Create Assignment"),
      count: count("active_assignments", "temporary, out now"),
      ...workflowMeta.create_issue
    },
    {
      group: "Repairs & returns",
      title: "Create Repair",
      detail: "Move available units into repair, testing, or diagnosis.",
      href: data.routes.createRepair,
      recordsHref: data.routes.repairRecords,
      enabled: enabled("Create Repair"),
      count: count("open_repairs", "open"),
      ...workflowMeta.create_repair
    },
    {
      group: "Repairs & returns",
      title: "Create Client Return",
      detail: "Record sold stock that came back from a client.",
      href: data.routes.createClientReturn,
      recordsHref: data.routes.clientReturnRecords,
      enabled: enabled("Create Client Return"),
      ...workflowMeta.create_client_return
    },
    {
      group: "Daily",
      primary: true,
      title: "New Client Request",
      detail: "Track what a client asked for, from the email to the delivery.",
      href: data.routes.createClientRequest,
      recordsHref: data.routes.clientRequests,
      enabled: enabled("New Client Request"),
      count: openRequests ? { value: openRequests.value, suffix: openRequests.label, href: openRequests.href } : null,
      ...workflowMeta.create_client_request
    },
    {
      group: "Daily",
      primary: true,
      title: "Add Client Upgrade",
      detail: "Track clients that need an upgrade and those already upgraded.",
      href: data.routes.createClientUpgrade,
      recordsHref: data.routes.clientUpgradeRecords,
      enabled: enabled("Add Client Upgrade"),
      count: count("upgrades_needed", "upgrades to do"),
      ...workflowMeta.create_client_upgrade
    },
    {
      group: "Corrections & setup",
      title: "Add Updater",
      detail: "Keep the catalogue of updaters and plan their rollout.",
      href: data.routes.createUpdater,
      recordsHref: data.routes.updaters,
      enabled: enabled("Add Updater"),
      count: count("updaters", "active"),
      ...workflowMeta.create_updater
    }
  ];
  const visibleWorkflows = workflows.filter((workflow) => workflow.enabled || !workflow.href);

  const primaryWorkflows = visibleWorkflows.filter((workflow) => workflow.primary);

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Operations</h1>
        <p className="bim-page-description">Open work first, the everyday workflows next, everything else below.</p>
      </header>

      <NeedsAttention
        items={openWork}
        moreHref={data.routes.operationsPending}
        moreLabel="View all open reservations, temporary assignments and repairs"
      />

      {primaryWorkflows.length ? (
        <section className="mt-6" aria-label="Everyday workflows">
          <h2 className="bim-section-title mb-3">Everyday</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {primaryWorkflows.map((workflow) => (
              <article key={workflow.title} className="flex min-w-0 flex-col rounded-panel border border-nexus-line bg-nexus-panel p-4">
                <div className="flex items-start gap-3">
                  <span className={`shrink-0 rounded-lg p-2.5 ${toneClasses[workflow.tone] || toneClasses.neutral}`}>
                    <Icon name={workflow.icon} className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-semibold text-white">{workflow.title}</h3>
                    <p className="mt-1 text-sm text-zinc-400">{workflow.detail}</p>
                  </div>
                </div>
                {workflow.count ? (
                  <a href={workflow.count.href} className="mt-3 text-sm text-zinc-400 hover:text-zinc-200">
                    <span className="text-lg font-semibold text-white">{formatCount(workflow.count.value)}</span> {workflow.count.suffix}
                  </a>
                ) : null}
                <div className="mt-auto flex items-center gap-2 pt-4 text-sm font-semibold">
                  <Button as="a" href={workflow.href} variant="primary" iconLeft={<Plus className="h-4 w-4" />}>
                    New
                  </Button>
                  {workflow.recordsHref ? (
                    <a
                      href={workflow.recordsHref}
                      className="ml-auto inline-flex h-9 items-center gap-1 rounded-md px-2 text-zinc-400 hover:text-[var(--bim-orange-text)]"
                    >
                      Records
                      <ChevronRight className="h-4 w-4" />
                    </a>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section className="mt-6" aria-label="More workflows">
        <h2 className="bim-section-title mb-3">More workflows</h2>
        <div className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
          {MORE_GROUPS.map((group) => {
            const groupWorkflows = visibleWorkflows.filter((workflow) => !workflow.primary && workflow.group === group);
            if (!groupWorkflows.length) return null;
            return (
              <div key={group} className="border-t border-nexus-line first:border-t-0">
                <h3 className="bg-nexus-panel2 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">{group}</h3>
                <ul className="divide-y divide-nexus-line">
                  {groupWorkflows.map((workflow) => (
                    <li key={workflow.title} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <span className={`shrink-0 rounded-md p-1.5 ${toneClasses[workflow.tone] || toneClasses.neutral}`}>
                        <Icon name={workflow.icon} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1 basis-56">
                        <p className="font-medium text-white">{workflow.title}</p>
                        <p className="text-sm text-zinc-400">{workflow.detail}</p>
                      </div>
                      {workflow.count ? (
                        <a href={workflow.count.href} className="text-sm text-zinc-400 hover:text-zinc-200">
                          <span className="font-semibold text-white">{formatCount(workflow.count.value)}</span> {workflow.count.suffix}
                        </a>
                      ) : null}
                      <div className="ml-auto flex items-center gap-2 text-sm font-semibold">
                        <Button as="a" href={workflow.href} variant="outline" size="sm" iconLeft={<Plus className="h-4 w-4" />}>
                          New
                        </Button>
                        {workflow.recordsHref ? (
                          <a
                            href={workflow.recordsHref}
                            className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-zinc-400 hover:text-[var(--bim-orange-text)]"
                          >
                            Records
                            <ChevronRight className="h-4 w-4" />
                          </a>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    </Shell>
  );
}
