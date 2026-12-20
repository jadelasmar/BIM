import { useCallback, useEffect, useState } from "react";
import { NeedsAttention } from "../../components/dashboard/NeedsAttention";
import { Shell } from "../../components/layout/Shell";
import { ModuleSummaryCards } from "./ModuleSummaryCards";
import { RecentActivity } from "./RecentActivity";

export function CommandCenter({ data }) {
  const [dashboardData, setDashboardData] = useState(data);
  const commandCenterEndpoint = data.api?.commandCenter;
  const pollIntervalMs = Number(data.pollIntervalMs) || 60000;

  const refreshDashboardData = useCallback(async () => {
    if (!commandCenterEndpoint) {
      return;
    }

    try {
      const response = await fetch(commandCenterEndpoint, {
        headers: { Accept: "application/json" }
      });

      if (!response.ok) {
        return;
      }

      setDashboardData(await response.json());
    } catch {
      // Keep the current dashboard data if a background refresh fails.
    }
  }, [commandCenterEndpoint]);

  useEffect(() => {
    if (!commandCenterEndpoint) {
      return undefined;
    }

    const intervalId = window.setInterval(() => {
      if (!document.hidden) {
        refreshDashboardData();
      }
    }, pollIntervalMs);
    return () => window.clearInterval(intervalId);
  }, [commandCenterEndpoint, pollIntervalMs, refreshDashboardData]);

  // Attention rows whose records already have a Needs action row are left out,
  // so each record counts once.
  const actionsCover = dashboardData.dashboard?.actionsCover || [];
  const attentionItems = (dashboardData.dashboard?.attention || []).filter((item) => !actionsCover.includes(item.key));

  return (
    <Shell data={dashboardData}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Command Center</h1>
        <p className="bim-page-description">What needs attention, and a live summary of every module.</p>
      </header>
      <NeedsAttention
        title="Needs action"
        items={attentionItems}
        actions={dashboardData.dashboard?.actions || []}
        actionsTotal={dashboardData.dashboard?.actionsTotal || 0}
      />
      <ModuleSummaryCards sections={dashboardData.dashboard?.sections || []} />

      <section className="mt-5">
        <RecentActivity items={dashboardData.recentActivity} endpoint={dashboardData.api?.recentActivity} />
      </section>
    </Shell>
  );
}
