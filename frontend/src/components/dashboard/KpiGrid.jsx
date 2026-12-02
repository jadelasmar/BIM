import { ChevronRight } from "../../constants/icons";
import Icon from "../common/Icon";
import { toneClasses } from "../../constants/uiRegistry";

function parseCardCount(value) {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value !== "string") {
    return NaN;
  }
  const parsed = Number(value.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : NaN;
}

// One colour per KPI card, looked up by label. The same tone drives the card's
// icon, border and number, so to recolour a card change its line here and nothing
// else. Rules: every card on a page has a different colour (check the page's whole
// set when adding or changing a line); amber and red are reserved for the severity
// cards; "Latest ..." cards and any card not listed stay neutral (white border).
const KPI_CARD_TONES = {
  // Command Center and Inventory
  "Total Products": "green",
  "Pending Actions": "blue",
  "Total Stock": "blue",
  "Available Stock": "teal",
  "Reserved Stock": "purple",
  "Issued Stock": "cyan",
  "Repair Stock": "pink",
  // System Overview
  "Suppliers": "purple",
  "Clients": "sky",
  // Receiving (also the System Overview card)
  "Receiving Records": "teal",
  "Received Quantity": "blue",
  "Supplier Sources": "purple",
  // Reservations
  "Reservations": "purple",
  "Active Holds": "indigo",
  "Reserved Units": "blue",
  // Assignments
  "Assignments": "cyan",
  "Temporary Assignments": "indigo",
  "Assigned Units": "blue",
  // Repairs
  "Repair Records": "pink",
  "Active Repairs": "yellow",
  "Repair Units": "blue",
  // Client upgrades
  "Upgraded": "green",
  "Scheduled": "cyan",
  // Removals
  "Removal Records": "danger",
  "Removed Units": "blue",
  "This Month": "yellow",
  // Client returns
  "Client Returns": "yellow",
  "Returned Units": "blue",
  "Sent To Repair": "pink",
  // Deliveries (also the System Overview card)
  "Delivery Records": "indigo",
  "Delivered Units": "blue",
  "Completed": "green"
};

// Cards that only light up while there is something to look at; at zero they fall
// back to neutral (white border).
const KPI_SEVERITY_TONES = {
  "Low Stock Alerts": "warning",
  "Out of Stock Products": "danger",
  "Needs Upgrade": "warning",
  "Overdue": "danger"
};

// Border + number colour for each tone (the icon uses toneClasses in uiRegistry.js).
const KPI_TONE_ACCENTS = {
  neutral: { border: "border-[var(--bim-card-border-neutral)]", value: "text-white" },
  green: { border: "border-[rgb(var(--bim-green-rgb)/70%)]", value: "text-nexus-green" },
  blue: { border: "border-[rgb(var(--bim-blue-rgb)/70%)]", value: "text-nexus-blue" },
  danger: { border: "border-[rgb(var(--bim-red-rgb)/70%)]", value: "text-nexus-red" },
  warning: { border: "border-[rgb(var(--bim-orange-focus-rgb)/70%)]", value: "text-[var(--bim-orange-text)]" },
  purple: { border: "border-violet-500/70", value: "text-nexus-purple" },
  indigo: { border: "border-indigo-500/70", value: "text-[var(--tone-indigo-text)]" },
  sky: { border: "border-sky-500/70", value: "text-[var(--tone-sky-text)]" },
  cyan: { border: "border-cyan-500/70", value: "text-[var(--tone-cyan-text)]" },
  yellow: { border: "border-yellow-500/70", value: "text-[var(--tone-yellow-text)]" },
  teal: { border: "border-teal-500/70", value: "text-[var(--tone-teal-text)]" },
  pink: { border: "border-pink-500/70", value: "text-[var(--tone-pink-text)]" }
};

function dynamicIconTone(item) {
  const severity = KPI_SEVERITY_TONES[item.label];
  if (severity) {
    return parseCardCount(item.value) > 0 ? severity : "neutral";
  }
  return KPI_CARD_TONES[item.label] || "neutral";
}

export function KpiGrid({ items }) {
  return (
    <section className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Key metrics">
      {items.map((item) => {
        const iconTone = dynamicIconTone(item);
        const accent = KPI_TONE_ACCENTS[iconTone] || KPI_TONE_ACCENTS.neutral;
        const className = `group block min-h-28 min-w-0 rounded-lg border bg-nexus-panel p-3 shadow-panel sm:min-h-32 sm:p-4 ${accent.border} ${
            item.href || item.onClick ? "cursor-pointer hover:bg-nexus-panel2 hover:shadow-[var(--bim-card-shadow-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--bim-orange-focus)]" : ""} ${item.active ? "ring-2 ring-[var(--bim-orange-focus)]" : ""}`;
        const content = (
          <>
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 text-sm font-medium text-zinc-400">{item.label}</p>
              <span className={`shrink-0 rounded-md p-1.5 sm:p-2 ${toneClasses[iconTone] || toneClasses.neutral}`}>
                <Icon name={item.icon} />
              </span>
            </div>
            <p className={`mt-3 break-words text-2xl font-semibold tracking-tight sm:mt-6 sm:text-3xl ${accent.value}`}>
              {item.value}
            </p>
            <div className="mt-1 flex items-center justify-between gap-2 text-xs text-zinc-400 sm:gap-3 sm:text-sm">
              <span>{item.detail}</span>
              {item.href || item.onClick ? <ChevronRight className="h-4 w-4 shrink-0 text-zinc-600" /> : null}
            </div>
            {item.namesPreview ? (
              <p className="mt-1 truncate text-xs text-zinc-500" title={item.namesPreview}>
                {item.namesPreview}
              </p>
            ) : null}
            {item.trend ? (
              <p className={`mt-2 text-xs font-semibold ${item.tone === "stock" ? "text-nexus-red" : "text-nexus-green"}`}>
                {item.trend}
              </p>
            ) : null}
          </>
        );

        if (item.onClick) {
          return (
            <button key={item.label} type="button" onClick={item.onClick} aria-pressed={Boolean(item.active)} className={`${className} w-full text-left`}>
              {content}
            </button>
          );
        }

        return item.href ? (
          <a key={item.label} href={item.href} className={className}>
            {content}
          </a>
        ) : (
          <article key={item.label} className={className}>
            {content}
          </article>
        );
      })}
    </section>
  );
}
