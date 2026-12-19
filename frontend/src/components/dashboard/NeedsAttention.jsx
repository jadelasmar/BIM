import { ChevronRight } from "../../constants/icons";
import Icon from "../common/Icon";
import { toneClasses } from "../../constants/uiRegistry";
import { formatCount } from "../../utils/formatters";
import { PanelHeader } from "../common/display";

// What someone has to act on, from every module the user can see (built by
// apps/core/dashboard.py from each module's provider). Red rows come first;
// with nothing to do it says so instead of disappearing.
export function NeedsAttention({ items, moreHref, moreLabel }) {
  return (
    <section className="mb-5 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel" aria-label="Needs attention">
      <PanelHeader title="Needs Attention" badge={items.length ? formatCount(items.length) : null} />
      {items.length ? (
        <ul className="border-t border-nexus-line">
          {items.map((item) => {
            // A row with no page behind it (backup status) is not a link.
            const Row = item.href ? "a" : "div";
            return (
              <li key={item.key} className="border-b border-nexus-line last:border-b-0">
                <Row href={item.href || undefined} className={`flex items-center gap-3 px-4 py-3 ${item.href ? "hover:bg-nexus-panel2" : ""}`}>
                  <span className={`shrink-0 rounded-md p-2 ${toneClasses[item.tone] || toneClasses.neutral}`}>
                    <Icon name={item.icon} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 text-sm text-zinc-300">
                    <span className={`mr-1.5 text-base font-bold ${item.tone === "danger" ? "text-[var(--tone-red-text)]" : "text-[var(--bim-orange-text)]"}`}>
                      {formatCount(item.count)}
                    </span>
                    {item.label}
                  </span>
                  {item.href ? <ChevronRight className="h-4 w-4 shrink-0 text-zinc-600" /> : null}
                </Row>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex items-center gap-2 border-t border-nexus-line px-4 py-4 text-sm text-zinc-400">
          <Icon name="check-circle-2" className="h-4 w-4 text-[var(--tone-green-text)]" />
          All clear: nothing needs action right now.
        </p>
      )}
      {moreHref ? (
        <a
          href={moreHref}
          className="flex items-center justify-between gap-3 border-t border-nexus-line px-4 py-3 text-sm font-semibold text-[var(--bim-orange-text)] hover:bg-nexus-panel2"
        >
          {moreLabel}
          <ChevronRight className="h-4 w-4 shrink-0" />
        </a>
      ) : null}
    </section>
  );
}
