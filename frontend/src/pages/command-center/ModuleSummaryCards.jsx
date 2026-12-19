import { useEffect, useState } from "react";
import { ChevronRight } from "../../constants/icons";
import Icon from "../../components/common/Icon";
import { STOCK_STATUS_COLORS } from "../../constants/stockStatusColors";
import { toneClasses } from "../../constants/uiRegistry";
import { currentTheme } from "../../hooks/useTheme";
import { formatCount } from "../../utils/formatters";

// One card per module the user can see. Each module's backend provider decides
// its numbers (apps/stock/dashboard.py, ...), so a new module shows up here
// without a frontend change.
export function ModuleSummaryCards({ sections }) {
  if (!sections.length) return null;

  const statTone = (tone) =>
    tone === "danger" ? "text-[var(--tone-red-text)]" : tone === "warning" ? "text-[var(--bim-orange-text)]" : "text-white";

  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Modules">
      {sections.map((section) => (
        <article key={section.key} className="flex min-w-0 flex-col rounded-panel border border-nexus-line bg-nexus-panel p-4">
          <div className="flex items-center gap-3">
            <span className={`rounded-md p-2 ${toneClasses[section.tone] || toneClasses.neutral}`}>
              <Icon name={section.icon} />
            </span>
            <h2 className="bim-section-title">{section.title}</h2>
          </div>
          {section.headline ? (
            <a href={section.headline.href} className="mt-4 flex flex-wrap items-baseline gap-x-2 hover:opacity-90">
              <span className="text-3xl font-semibold tracking-tight text-white">{formatCount(section.headline.value)}</span>
              <span className="text-sm text-zinc-400">{section.headline.label}</span>
            </a>
          ) : null}
          {section.bars?.length ? <StockStatusBars bars={section.bars} /> : null}
          <div className="mt-3 divide-y divide-nexus-line">
            {section.stats.map((stat) => {
              const Row = stat.href ? "a" : "div";
              return (
                <Row key={stat.label} href={stat.href || undefined} className={`flex items-center justify-between gap-3 py-2.5 text-sm ${stat.href ? "hover:bg-nexus-panel2" : ""}`}>
                  <span className="text-zinc-400">{stat.label}</span>
                  <span className={`text-right font-semibold ${statTone(stat.tone)}`}>{formatCount(stat.value)}</span>
                </Row>
              );
            })}
          </div>
          {section.href ? (
            <a href={section.href} className="mt-auto inline-flex items-center gap-1 pt-3 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
              {section.linkLabel}
              <ChevronRight className="h-4 w-4" />
            </a>
          ) : null}
        </article>
      ))}
    </section>
  );
}

// Reserved / Issued / Repair as compact bars inside the Stock card; each row
// opens Inventory filtered to that status.
function StockStatusBars({ bars }) {
  const [theme, setTheme] = useState(() => currentTheme());

  useEffect(() => {
    function handleThemeChange(event) {
      setTheme(event.detail === "light" ? "light" : "dark");
    }
    document.addEventListener("bim-nexus-theme-change", handleThemeChange);
    return () => document.removeEventListener("bim-nexus-theme-change", handleThemeChange);
  }, []);

  const maxCount = Math.max(1, ...bars.map((bar) => bar.count));

  return (
    <div className="mt-3 space-y-1" aria-label="Stock status breakdown">
      {bars.map((bar) => {
        const color = STOCK_STATUS_COLORS[bar.status]?.[theme] || "#898781";
        // A zero count draws no bar at all; a non-zero one keeps a visible minimum.
        const widthPct = bar.count > 0 ? Math.max(2, Math.round((bar.count / maxCount) * 100)) : 0;
        return (
          <a
            key={bar.status}
            href={bar.href}
            title={`${bar.label}: ${bar.count} unit${bar.count === 1 ? "" : "s"}`}
            className="-mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-nexus-panel2"
          >
            <span className="w-20 shrink-0 text-sm text-zinc-400">{bar.label}</span>
            <span className="h-2.5 flex-1 rounded-full bg-nexus-panel2">
              <span className="block h-2.5 rounded-r-[4px]" style={{ width: `${widthPct}%`, backgroundColor: color }} />
            </span>
            <span className="w-8 shrink-0 text-right text-sm font-semibold text-white">{bar.count}</span>
          </a>
        );
      })}
    </div>
  );
}
