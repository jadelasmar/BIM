import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search } from "../../constants/icons";
import { useGlobalSearch } from "../../hooks/useGlobalSearch";
import { navigate } from "../../utils/navigation";
import Icon from "../common/Icon";
import { ScanButton } from "../ui";

// Which palette section each global search group goes in, in this order.
// A group not listed here (a new record type) lands in "Other records".
const PALETTE_SECTIONS = [
  { key: "serials", label: "Serials", icon: "scan-barcode", groups: ["stock_units"] },
  {
    key: "clients_orders",
    label: "Clients and orders",
    icon: "clients",
    groups: ["clients", "client_requests", "delivery_records", "reservations", "client_returns", "client_upgrades"]
  },
  { key: "products", label: "Products", icon: "package", groups: ["products", "product_groups"] }
];
const OTHER_SECTION = { key: "other", label: "Other records", icon: "clipboard" };
const MONO_GROUPS = new Set([
  "stock_units",
  "client_requests",
  "delivery_records",
  "reservations",
  "client_returns",
  "client_upgrades",
  "receiving_records",
  "temporary_assignments",
  "repairs",
  "removals",
  "updaters"
]);

// What the palette can start, each only with the permission it needs.
export function paletteActions(data, query) {
  const permissions = data.permissions || {};
  const routes = data.routes || {};
  const lookupHref = routes.serialLookup && query ? `${routes.serialLookup}?${new URLSearchParams({ q: query })}` : routes.serialLookup;
  return [
    { id: "serial-lookup", title: "Serial lookup", subtitle: query ? `Look up "${query}"` : "A unit's whole history", icon: "scan-barcode", href: lookupHref, allowed: permissions.canViewStockUnits },
    { id: "receive-stock", title: "Receive stock", subtitle: "Record stock from a supplier", icon: "inbox", href: routes.receiveStock, allowed: permissions.canReceiveStock },
    { id: "new-request", title: "New request", subtitle: "A client order on the Orders board", icon: "clipboard", href: routes.createClientRequest, allowed: permissions.canCreateClientRequest },
    { id: "orders", title: "Orders board", subtitle: "Every open client order", icon: "kanban", href: routes.orders, allowed: permissions.canViewClientRequest },
    { id: "new-delivery", title: "New delivery", subtitle: "Deliver stock to a client", icon: "delivery", href: routes.createDelivery, allowed: permissions.canCreateDelivery }
  ].filter((action) => action.allowed && action.href);
}

function paletteSections(groups, actions, query) {
  const sections = PALETTE_SECTIONS.map((section) => ({ ...section, items: [] }));
  const other = { ...OTHER_SECTION, items: [] };
  for (const group of groups) {
    const section = sections.find((entry) => entry.groups.includes(group.key)) || other;
    for (const result of group.results) {
      section.items.push({
        id: `${group.key}-${result.id}`,
        title: result.title,
        subtitle: result.subtitle,
        href: result.href,
        icon: section.icon,
        mono: MONO_GROUPS.has(group.key)
      });
    }
  }
  const needle = query.toLowerCase();
  // With a query, the lookup action always shows; the others when their name matches.
  const shownActions = actions.filter(
    (action) => !needle || action.id === "serial-lookup" || action.title.toLowerCase().includes(needle)
  );
  return [...sections, other, { key: "actions", label: "Actions", items: shownActions }].filter((section) => section.items.length);
}

// The Ctrl/Cmd K palette: a centred search over the same endpoint as the
// topbar field, results grouped as Serials, Clients and orders, Products, other
// records and Actions. Arrow keys move, Enter opens, Escape closes.
export function SearchPalette({ data, onClose }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const search = useGlobalSearch(data.api?.search, query);
  const actions = useMemo(() => paletteActions(data, search.trimmedQuery), [data, search.trimmedQuery]);
  const sections = paletteSections(search.hasQuery ? search.groups : [], actions, search.trimmedQuery);
  const items = sections.flatMap((section) => section.items);

  useEffect(() => {
    const previous = document.activeElement;
    inputRef.current?.focus();
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  useEffect(() => {
    setActive(0);
  }, [search.trimmedQuery, search.groups]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function handleKeyDown(event) {
    // Keys in the barcode scanner (a portal, outside this box) are its own.
    if (!event.currentTarget.contains(event.target)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown" && items.length) {
      event.preventDefault();
      setActive((current) => (current + 1) % items.length);
    } else if (event.key === "ArrowUp" && items.length) {
      event.preventDefault();
      setActive((current) => (current - 1 + items.length) % items.length);
    } else if (event.key === "Enter" && items[active]) {
      event.preventDefault();
      // The list may still hold the previous query's results: open nothing until the new ones load.
      if (search.resultsCurrent) navigate(items[active].href);
    } else if (event.key === "Tab") {
      // Focus stays in the dialog: Tab cycles its field and buttons (arrows move in the list).
      const stops = [...event.currentTarget.querySelectorAll("input, button:not([disabled])")];
      const at = stops.indexOf(document.activeElement);
      event.preventDefault();
      stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
    }
  }

  let index = -1;
  // On the body: the sticky top bar's backdrop blur would otherwise be the
  // containing block of this fixed overlay.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-3 pt-[10vh]" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        className="flex max-h-[78vh] w-full max-w-[640px] flex-col overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel shadow-2xl"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-nexus-line px-4">
          <Search className="h-5 w-5 shrink-0 text-zinc-400" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search serials, clients, orders, products..."
            aria-label="Search"
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="search-palette-results"
            aria-activedescendant={items[active] ? `search-palette-${items[active].id}` : undefined}
            className="h-14 w-full bg-transparent text-base text-zinc-100 outline-none placeholder:text-zinc-500"
          />
          <ScanButton onScan={(code) => setQuery(code)} className="h-8 w-8" />
          <kbd className="hidden shrink-0 rounded-[5px] border border-nexus-line bg-nexus-panel2 px-1.5 text-[11px] font-medium text-zinc-400 sm:inline">Esc</kbd>
        </div>

        <div ref={listRef} id="search-palette-results" role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
          {search.loading ? <p className="px-3 py-2 text-sm text-zinc-400">Searching...</p> : null}
          {search.error ? <p className="px-3 py-2 text-sm font-semibold text-[var(--tone-red-text)]">{search.error}</p> : null}
          {search.hasQuery && !search.loading && !search.error && !search.hasResults ? (
            <p className="px-3 py-2 text-sm text-zinc-400">No records match &quot;{search.trimmedQuery}&quot;.</p>
          ) : null}
          {sections.map((section) => (
            <div key={section.key} className="py-1" role="group" aria-label={section.label}>
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-400">{section.label}</p>
              {section.items.map((item) => {
                index += 1;
                const itemIndex = index;
                const selected = itemIndex === active;
                return (
                  <a
                    key={item.id}
                    id={`search-palette-${item.id}`}
                    href={item.href}
                    role="option"
                    aria-selected={selected}
                    data-index={itemIndex}
                    onMouseMove={() => setActive(itemIndex)}
                    className={`flex items-center gap-3 rounded-control px-3 py-2 ${selected ? "bg-nexus-panel2 shadow-[inset_0_0_0_1px_rgb(var(--bim-orange-focus-rgb)/45%)]" : ""}`}
                  >
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-control border border-nexus-line ${selected ? "text-[var(--bim-orange-text)]" : "text-zinc-400"}`}>
                      <Icon name={item.icon} className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm font-semibold text-zinc-100 ${item.mono ? "font-mono" : ""}`}>{item.title}</span>
                      {item.subtitle ? <span className="block truncate text-xs text-zinc-400">{item.subtitle}</span> : null}
                    </span>
                    {selected ? <kbd className="hidden shrink-0 text-[11px] text-zinc-400 sm:inline">Enter</kbd> : null}
                  </a>
                );
              })}
            </div>
          ))}
        </div>

        <div className="hidden items-center gap-4 border-t border-nexus-line px-4 py-2 text-[11px] text-zinc-400 sm:flex">
          <span>
            <kbd className="font-sans">&uarr;</kbd> <kbd className="font-sans">&darr;</kbd> to move
          </span>
          <span>Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
