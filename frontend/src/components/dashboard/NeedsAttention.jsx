import { ChevronRight } from "../../constants/icons";
import Icon from "../common/Icon";
import { toneClasses } from "../../constants/uiRegistry";
import { formatCount } from "../../utils/formatters";
import { PanelHeader } from "../common/display";
import { Button } from "../ui";

function waitingText(days) {
  if (days === null || days === undefined) return "";
  if (days === 0) return "today";
  return days === 1 ? "1 day" : `${formatCount(days)} days`;
}

// One record waiting on the team, with the one button that moves it on.
function NeedsActionRow({ item }) {
  const late = item.tone === "danger";
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-nexus-line px-4 py-3 last:border-b-0 sm:flex-nowrap">
      <span className={`shrink-0 rounded-md p-2 ${toneClasses[item.tone] || toneClasses.neutral}`}>
        <Icon name={item.icon} className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <a href={item.href} className="font-mono text-xs font-bold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            {item.title}
          </a>
          {item.subtitle ? <span className="truncate text-sm font-semibold text-zinc-100">{item.subtitle}</span> : null}
        </span>
        <span className="mt-0.5 block text-xs text-zinc-400">
          {item.label}
          {item.days !== null && item.days !== undefined ? (
            <span className={late ? "font-semibold text-[var(--tone-red-text)]" : ""}> · waiting {waitingText(item.days)}</span>
          ) : null}
        </span>
      </span>
      <Button as="a" href={item.href} variant="outline" size="sm" className="ml-auto shrink-0">
        {item.actionLabel}
      </Button>
    </li>
  );
}

// What someone has to act on, from every module the user can see (built by
// apps/core/dashboard.py from each module's provider): first one row per record
// waiting on the team (Needs action), then the counts behind the lists. Red rows
// come first; with nothing to do it says so instead of disappearing.
export function NeedsAttention({ items, actions = [], actionsTotal = 0, moreHref, moreLabel, title = "Needs Attention" }) {
  const count = Math.max(actionsTotal, actions.length) + items.length;
  return (
    <section className="mb-5 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel" aria-label={title}>
      <PanelHeader title={title} badge={count ? formatCount(count) : null} />
      {actions.length ? (
        <ul className="border-t border-nexus-line" aria-label="Records waiting on the team">
          {actions.map((item) => (
            <NeedsActionRow key={item.key} item={item} />
          ))}
          {actionsTotal > actions.length ? (
            <li className="px-4 py-2 text-xs text-zinc-400">
              And {formatCount(actionsTotal - actions.length)} more waiting.
            </li>
          ) : null}
        </ul>
      ) : null}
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
      ) : null}
      {!items.length && !actions.length ? (
        <p className="flex items-center gap-2 border-t border-nexus-line px-4 py-4 text-sm text-zinc-400">
          <Icon name="check-circle-2" className="h-4 w-4 text-[var(--tone-green-text)]" />
          All clear: nothing needs action right now.
        </p>
      ) : null}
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
