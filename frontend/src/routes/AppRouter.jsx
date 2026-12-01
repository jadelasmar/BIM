import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Edit3,
  Eye,
  Filter,
  Menu,
  Moon,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  Sun,
  X
} from "../constants/icons";

import Icon from "../components/common/Icon";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  DateInput,
  EmptyState,
  Input,
  ScanButton,
  SearchBar,
  useToast
} from "../components/ui";
import { statusMeta } from "../constants/statusStyles";
import { STOCK_STATUS_COLORS } from "../constants/stockStatusColors";
import { toneClasses, workflowMeta } from "../constants/uiRegistry";
import { DEFAULT_THEME_STORAGE_KEY, applyTheme, currentTheme } from "../hooks/useTheme";
import { LoginPage, PasswordSetupPage } from "../pages/auth/AuthPages";
import { assignmentStatusLabel, formatCount, formatCurrency, formatDate, todayLocal } from "../utils/formatters";
import { copyText } from "../utils/clipboard";
import SignaturePad from "../components/signature/SignaturePad";
import PrintPreview from "../components/print/PrintPreview";
import logoPrimary from "../assets/brand/logo-primary.svg";
import logoWhite from "../assets/brand/logo-white.svg";

function Shell({ data, children }) {
  const secondaryNavigation = data.navigation.secondary || [];
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const closeSidebar = useCallback(() => {
    setSidebarOpen(false);
  }, []);

  return (
    <div className="min-h-screen bg-nexus-page text-zinc-100 lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      {sidebarOpen ? (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
          aria-label="Close navigation"
          onClick={closeSidebar}
        />
      ) : null}

      <Sidebar
        data={data}
        secondaryNavigation={secondaryNavigation}
        isOpen={sidebarOpen}
        onClose={closeSidebar}
      />

      <main className="min-w-0 px-4 py-5 sm:px-6 lg:px-7">
        <Topbar data={data} onOpenSidebar={() => setSidebarOpen(true)} />
        {children}
      </main>
    </div>
  );
}

function Sidebar({ data, secondaryNavigation, isOpen, onClose }) {
  return (
    <aside
      className={`fixed inset-y-0 left-0 z-50 w-[min(82vw,248px)] overflow-y-auto border-r border-nexus-line bg-black/95 px-4 py-5 transition-transform duration-200 lg:static lg:z-auto lg:block lg:min-h-screen lg:w-auto lg:translate-x-0 ${
        isOpen ? "translate-x-0" : "-translate-x-full"
      }`}
      aria-label="Main navigation"
    >
      <div className="flex items-start justify-between gap-3 px-2">
        <div>
          <a href="/" className="inline-flex" aria-label="BIM Nexus Command Center" onClick={onClose}>
            <img src={logoWhite} alt="BIM Nexus" className="bim-sidebar-logo bim-sidebar-logo-dark h-8 w-auto max-w-[196px]" />
            <img src={logoPrimary} alt="BIM Nexus" className="bim-sidebar-logo bim-sidebar-logo-light h-8 w-auto max-w-[196px]" />
          </a>
          <p className="mt-2 text-xs text-zinc-500">Internal IT Operations</p>
          <p className="mt-1 text-xs text-zinc-600">
            Built for{" "}
            <a
              href="https://www.bimpos.com"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-zinc-500 hover:text-zinc-300 hover:underline"
            >
              BIMPOS
            </a>
          </p>
        </div>
        <button
          type="button"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-nexus-line text-zinc-300 hover:bg-nexus-panel lg:hidden"
          aria-label="Close navigation"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <nav className="mt-8 space-y-2" aria-label="Primary navigation">
        {data.navigation.primary.map((item) =>
          item.enabled === false || !item.href ? (
            <span
              key={item.name}
              className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-semibold text-zinc-600"
            >
              <Icon name={item.icon} className="h-4 w-4" />
              {item.name}
            </span>
          ) : (
            <a
              key={item.name}
              href={item.href}
              onClick={onClose}
              className={`group flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-semibold ${
                item.active
                  ? "border border-nexus-line bg-nexus-panel text-white"
                  : "text-zinc-400 hover:bg-nexus-panel hover:text-zinc-200"
              }`}
            >
              <Icon
                name={item.icon}
                className={`h-4 w-4 ${item.active ? "text-[var(--bim-orange-text)]" : "text-zinc-500 group-hover:text-zinc-300"}`}
              />
              {item.name}
            </a>
          )
        )}
      </nav>

      {secondaryNavigation.length ? (
        <>
          <div className="my-5 h-px bg-nexus-line" />

          <nav className="space-y-2" aria-label="Secondary navigation">
            {secondaryNavigation.map((item) =>
              item.enabled && item.href ? (
                <a
                  key={item.name}
                  href={item.href}
                  onClick={onClose}
                  className={`group flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-semibold ${
                    item.active
                      ? "border border-nexus-line bg-nexus-panel text-white"
                      : "text-zinc-400 hover:bg-nexus-panel hover:text-zinc-200"
                  }`}
                >
                  <Icon
                    name={item.icon}
                    className={`h-4 w-4 ${item.active ? "text-[var(--bim-orange-text)]" : "text-zinc-500 group-hover:text-zinc-300"}`}
                  />
                  {item.name}
                </a>
              ) : (
                <span
                  key={item.name}
                  className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-semibold text-zinc-600"
                  title={item.detail || undefined}
                >
                  <Icon name={item.icon} className="h-4 w-4" />
                  {item.name}
                </span>
              )
            )}
          </nav>
        </>
      ) : null}
    </aside>
  );
}

function Topbar({ data, onOpenSidebar }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3 border-b border-nexus-line pb-4 text-xs">
      <Button
        type="button"
        onClick={onOpenSidebar}
        className="lg:hidden"
        aria-label="Open navigation"
        variant="outline"
      >
        <Menu className="h-4 w-4" aria-hidden="true" />
        Menu
      </Button>
      <GlobalSearch data={data} />
      <div className="ml-auto flex items-center gap-2">
        <ThemeToggle storageKey={data.theme?.storageKey} />
        <AccountMenu data={data} />
      </div>
    </div>
  );
}

// "3 available", plus the in-stock total (available + reserved + issued +
// repair) when it differs.
function stockCountText(available, total) {
  const text = `${formatCount(available)} available`;
  return total === undefined || total === available ? text : `${text} · ${formatCount(total)} in stock`;
}

// The one way a product's stock is shown where it is picked from a list (global
// search, unit and product pickers). Zero is muted, never hidden.
function AvailableCount({ available, total, className = "" }) {
  return (
    <span
      className={`whitespace-nowrap font-sans text-xs font-semibold ${
        available ? "text-[var(--tone-green-text)]" : "text-zinc-400"
      } ${className}`}
    >
      {stockCountText(available, total)}
    </span>
  );
}

const GLOBAL_SEARCH_MIN_QUERY_LENGTH = 2;
const GLOBAL_SEARCH_DEBOUNCE_MS = 300;

function GlobalSearch({ data }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [groups, setGroups] = useState([]);
  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length >= GLOBAL_SEARCH_MIN_QUERY_LENGTH;
  const hasResults = groups.some((group) => group.results.length);
  const searchEndpoint = data.api?.search;

  useEffect(() => {
    if (!searchEndpoint || trimmedQuery.length < GLOBAL_SEARCH_MIN_QUERY_LENGTH) {
      setGroups([]);
      setLoading(false);
      setError("");
      return undefined;
    }

    const controller = new AbortController();
    setLoading(true);
    setError("");

    const timeoutId = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `${searchEndpoint}?q=${encodeURIComponent(trimmedQuery)}`,
          { signal: controller.signal }
        );
        if (!response.ok) {
          throw new Error("Search failed.");
        }
        const payload = await response.json();
        setGroups(payload.groups || []);
      } catch (searchError) {
        if (searchError.name !== "AbortError") {
          setError("Could not load search results.");
        }
      } finally {
        setLoading(false);
      }
    }, GLOBAL_SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [searchEndpoint, trimmedQuery]);

  return (
    <div className="relative order-last min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-auto sm:max-w-md">
      <label className="flex h-9 items-center gap-2 rounded-control border border-nexus-line bg-black px-3 text-zinc-500 transition-colors focus-within:border-[var(--bim-orange-focus)] focus-within:ring-2 focus-within:ring-[rgb(var(--bim-orange-focus-rgb)/20%)]">
        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setOpen(false);
              event.currentTarget.blur();
            }
          }}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          placeholder="Search products, records, suppliers..."
          aria-label="Global search"
          className="w-full bg-transparent text-sm text-zinc-200 outline-none placeholder:text-zinc-600"
        />
        <ScanButton
          onScan={(code) => {
            setQuery(code);
            setOpen(true);
          }}
          className="h-7 w-7"
        />
      </label>

      {open && hasQuery ? (
        <div className="absolute z-30 mt-2 max-h-96 w-full overflow-auto rounded-md border border-nexus-line bg-nexus-panel p-1 text-left shadow-panel">
          {loading ? <div className="px-3 py-3 text-sm text-zinc-400">Searching...</div> : null}
          {!loading && error ? (
            <div className="px-3 py-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</div>
          ) : null}
          {!loading && !error && !hasResults ? (
            <div className="px-3 py-3 text-sm text-zinc-400">No results for &quot;{trimmedQuery}&quot;.</div>
          ) : null}
          {!loading && !error
            ? groups.map((group) => (
                <div key={group.key} className="py-1">
                  <p className="px-3 py-1 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                    {group.label} ({group.count})
                  </p>
                  {group.results.map((result) => (
                    <div key={`${group.key}-${result.id}`} className="flex flex-col rounded hover:bg-nexus-panel2 sm:flex-row sm:items-center">
                      <a
                        href={result.href}
                        onMouseDown={(event) => event.preventDefault()}
                        className="flex min-w-0 flex-col items-start px-3 py-2 text-left sm:flex-1"
                      >
                        <span className="max-w-full truncate text-sm font-semibold text-white">{result.title}</span>
                        {result.subtitle ? (
                          <span className="max-w-full truncate text-xs text-zinc-400">{result.subtitle}</span>
                        ) : null}
                      </a>
                      {result.available_units === undefined ? null : result.units_href ? (
                        <a
                          href={result.units_href}
                          onMouseDown={(event) => event.preventDefault()}
                          aria-label={`View available units of ${result.title}: ${stockCountText(result.available_units, result.total_units)}`}
                          title="View available units"
                          className="mx-3 mb-2 shrink-0 self-start rounded border border-nexus-line px-2 py-1 hover:border-[var(--bim-orange-focus)] sm:mx-0 sm:mb-0 sm:mr-1 sm:self-center"
                        >
                          <AvailableCount available={result.available_units} total={result.total_units} />
                        </a>
                      ) : (
                        <AvailableCount available={result.available_units} total={result.total_units} className="mx-3 mb-2 shrink-0 sm:mx-0 sm:mb-0 sm:mr-3" />
                      )}
                    </div>
                  ))}
                </div>
              ))
            : null}
        </div>
      ) : null}
    </div>
  );
}

function ThemeToggle({ storageKey = DEFAULT_THEME_STORAGE_KEY }) {
  const [theme, setThemeState] = useState(() => currentTheme());

  useEffect(() => {
    function handleThemeChange(event) {
      setThemeState(event.detail === "light" ? "light" : "dark");
    }

    document.addEventListener("bim-nexus-theme-change", handleThemeChange);
    return () => document.removeEventListener("bim-nexus-theme-change", handleThemeChange);
  }, []);

  const isLight = theme === "light";

  return (
    <button
      type="button"
      onClick={() => setThemeState(applyTheme(isLight ? "dark" : "light", storageKey))}
      aria-label={isLight ? "Switch to dark mode" : "Switch to light mode"}
      title={isLight ? "Switch to dark mode" : "Switch to light mode"}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-nexus-line text-zinc-300 hover:bg-nexus-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bim-orange-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-nexus-page"
    >
      {isLight ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
    </button>
  );
}

function AccountMenu({ data }) {
  const accountLabel = data.user?.displayName || data.user?.username || "Account";

  return (
    <details className="relative">
      <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-2 rounded-md border border-nexus-line px-3 font-medium text-zinc-200 marker:hidden hover:bg-nexus-panel2">
        {accountLabel}
        <ChevronDown className="h-4 w-4 text-zinc-500" aria-hidden="true" />
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-44 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel shadow-2xl">
        <form method="post" action={data.logoutHref}>
          <input type="hidden" name="csrfmiddlewaretoken" value={data.csrfToken} />
          <button
            type="submit"
            className="flex w-full items-center px-3 py-3 text-left text-sm font-semibold text-zinc-200 hover:bg-nexus-panel2"
          >
            Log out
          </button>
        </form>
      </div>
    </details>
  );
}

function CommandCenter({ data }) {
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

  return (
    <Shell data={dashboardData}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Command Center</h1>
        <p className="bim-page-description">What needs attention, and a live summary of every module.</p>
      </header>
      <NeedsAttention items={dashboardData.dashboard?.attention || []} />
      <ModuleSummaryCards sections={dashboardData.dashboard?.sections || []} />

      <section className="mt-5">
        <RecentActivity items={dashboardData.recentActivity} endpoint={dashboardData.api?.recentActivity} />
      </section>
    </Shell>
  );
}
function SettingsPage({ data }) {
  const storageKey = data.theme?.storageKey || "bim-nexus-theme";
  const [theme, setThemeState] = useState(() => currentTheme());

  useEffect(() => {
    function handleThemeChange(event) {
      setThemeState(event.detail === "light" ? "light" : "dark");
    }

    document.addEventListener("bim-nexus-theme-change", handleThemeChange);
    return () => document.removeEventListener("bim-nexus-theme-change", handleThemeChange);
  }, []);

  function setTheme(nextTheme) {
    setThemeState(applyTheme(nextTheme, storageKey));
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Settings</h1>
        <p className="bim-page-description">Manage BIM Nexus display preferences.</p>
      </header>

      <section className="max-w-xl rounded-lg border border-nexus-line bg-nexus-panel p-5">
        <div className="flex items-start gap-3 border-b border-nexus-line pb-5">
          <span className="rounded-lg bg-[rgb(var(--bim-orange-rgb)/10%)] p-2 text-[var(--bim-orange-text)]">
            <Settings className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-bold text-white">Appearance</h2>
            <p className="mt-1 text-sm text-zinc-500">Choose the interface theme used across BIM Nexus pages.</p>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {[
            ["dark", "Dark Mode", "Black operational dashboard"],
            ["light", "Light Mode", "Bright administrative interface"]
          ].map(([value, label, detail]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTheme(value)}
              className={`rounded-lg border p-4 text-left ${
                theme === value
                  ? "border-[var(--bim-orange-focus)] bg-[rgb(var(--bim-orange-rgb)/10%)]"
                  : "border-nexus-line bg-nexus-panel2"
              }`}
            >
              <span className="block text-sm font-bold text-white">{label}</span>
              <span className="mt-1 block text-xs text-zinc-500">{detail}</span>
            </button>
          ))}
        </div>

        {data.user?.canAccessAdmin ? (
          <a
            href="/admin/"
            className="mt-5 inline-flex h-10 items-center rounded-md border border-nexus-line px-4 text-sm font-semibold text-zinc-200 hover:bg-nexus-panel2"
          >
            Open Django Admin
          </a>
        ) : null}
      </section>
    </Shell>
  );
}

function PlaceholderPage({ data, title }) {
  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">{title}</h1>
      </header>

      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-6">
        <p className="text-sm text-zinc-400">This module will be implemented in a later phase.</p>
      </section>
    </Shell>
  );
}

const MASTER_DATA_CONFIG = {
  suppliers: {
    title: "Suppliers",
    singular: "Supplier",
    icon: "suppliers",
    apiKey: "suppliers",
    routeKey: "suppliers",
    newRouteKey: "supplierNew",
    createPermission: "canCreateSupplier",
    editPermission: "canEditSupplier",
    path: "/suppliers/",
    searchPlaceholder: "Search suppliers by name, contact, phone, or email...",
    description: "Maintain supplier source details for receiving stock."
  },
  clients: {
    title: "Clients",
    singular: "Client",
    icon: "clients",
    apiKey: "clients",
    routeKey: "clients",
    newRouteKey: "clientNew",
    createPermission: "canCreateClient",
    editPermission: "canEditClient",
    path: "/clients/",
    searchPlaceholder: "Search clients by name, contact, phone, or email...",
    description: "Maintain client details used by delivery and return records."
  }
};

function MasterDataListPage({ data, type }) {
  const config = MASTER_DATA_CONFIG[type];
  const canCreate = Boolean(data.permissions?.[config.createPermission]);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRecords() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api[config.apiKey]}?${params.toString()}`
          : data.api[config.apiKey];
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`Could not load ${config.title.toLowerCase()}.`);
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRecords();
    return () => controller.abort();
  }, [config.apiKey, config.title, data.api, query]);

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">{config.title}</h1>
          <p className="bim-page-description">{config.description}</p>
        </div>
        {canCreate ? (
          <Button as="a" href={data.routes[config.newRouteKey]} variant="primary">
            <Plus className="h-4 w-4" />
            Add {config.singular}
          </Button>
        ) : null}
      </header>

      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={config.searchPlaceholder}
          />
          <span className="text-xs text-zinc-500">{records.length} active</span>
        </div>
      </section>

      <MasterDataTable config={config} records={records} loading={loading} error={error} />
    </Shell>
  );
}

function MasterDataTable({ config, records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">{config.singular}</th>
              <th className="px-4 py-3 font-medium">Contact</th>
              <th className="px-4 py-3 font-medium">Phone</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message={`Loading ${config.title.toLowerCase()}...`} />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`${config.path}${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <a href={`${config.path}${record.id}/`} className="font-semibold text-white hover:text-[var(--bim-orange-hover)]">
                      {record.name}
                    </a>
                    <p className="mt-1 text-xs text-zinc-500">{record.notes || "Operational master data"}</p>
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{record.contact_person || "-"}</td>
                  <td className="px-4 py-4 text-zinc-300">{record.phone || "-"}</td>
                  <td className="px-4 py-4 text-zinc-300">{record.email || "-"}</td>
                  <td className="px-4 py-4">
                    <Status status={record.isactive ? "Active" : "Inactive"} statusClass={record.isactive ? "available" : "inactive"} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="5">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title={`No ${config.title.toLowerCase()} yet.`}
                    description={`Add a ${config.singular.toLowerCase()} to use it in stock workflows.`}
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MasterDataDetailPage({ data, type, isNew = false }) {
  const config = MASTER_DATA_CONFIG[type];
  const recordId = isNew ? "" : (data.currentPath || window.location.pathname).match(new RegExp(`${config.path}(\\d+)/`))?.[1];
  const canSave = Boolean(data.permissions?.[isNew ? config.createPermission : config.editPermission]);
  const [form, setForm] = useState({
    name: "",
    contact_person: "",
    phone: "",
    email: "",
    notes: "",
    isactive: true
  });
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    if (isNew || !recordId) return undefined;
    const controller = new AbortController();

    async function loadRecord() {
      setLoading(true);
      setLoadError("");
      try {
        const response = await fetch(`${data.api[config.apiKey]}${recordId}/`, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`${config.singular} was not found.`);
        }
        const record = await response.json();
        setForm({
          name: record.name || "",
          contact_person: record.contact_person || "",
          phone: record.phone || "",
          email: record.email || "",
          notes: record.notes || "",
          isactive: record.isactive !== false
        });
      } catch (loadFailure) {
        if (loadFailure.name !== "AbortError") {
          setLoadError(loadFailure.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRecord();
    return () => controller.abort();
  }, [config.apiKey, config.singular, data.api, isNew, recordId]);

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function saveRecord() {
    if (!canSave) return;
    setSaving(true);
    try {
      if (!form.name.trim()) {
        throw new Error(`${config.singular} name is required.`);
      }
      const endpoint = isNew ? data.api[config.apiKey] : `${data.api[config.apiKey]}${recordId}/`;
      const response = await fetch(endpoint, {
        method: isNew ? "POST" : "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(form)
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || `Could not save ${config.singular.toLowerCase()}.`);
      }
      const saved = await response.json();
      showSuccess(`${config.singular} saved.`);
      navigateAfterDelay(`${config.path}${saved.id}/`);
      // saving intentionally stays true here -- SavingOverlay keeps the whole
      // page (Save button, Cancel link, sidebar nav) locked until the
      // navigateAfterDelay redirect above actually fires. Only reset it on
      // the error path below, where there's no navigation to wait for.
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes[config.routeKey]} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to {config.title}
          </a>
          <h1 className="bim-page-title">{isNew ? `Add ${config.singular}` : config.singular}</h1>
          <p className="bim-page-description">{config.description}</p>
        </div>
        {canSave ? (
          <Button type="button" variant="primary" loading={saving} onClick={saveRecord}>
            <Save className="h-4 w-4" />
            Save {config.singular}
          </Button>
        ) : null}
      </header>

      {loadError ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
          {loadError}
        </div>
      ) : null}
      {!canSave ? (
        <div className="mb-4 rounded-lg border border-nexus-line bg-nexus-panel2 px-4 py-3 text-sm font-semibold text-zinc-300">
          You can view this {config.singular.toLowerCase()}, but your role cannot {isNew ? "create" : "edit"} {config.title.toLowerCase()}.
        </div>
      ) : null}

      {loading ? (
        <section className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-sm text-zinc-500">
          Loading {config.singular.toLowerCase()}...
        </section>
      ) : (
        <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
          <FormSection icon={config.icon} title={`${config.singular} Information`} subtitle="Operational master data only. No accounting or CRM behavior is created here.">
            <div className="grid gap-5 md:grid-cols-2">
              <Field label={`${config.singular} Name`} required>
                <TextInput disabled={!canSave} value={form.name} onChange={(value) => updateField("name", value)} placeholder={`${config.singular} name`} />
              </Field>
              <Field label="Contact Person">
                <TextInput disabled={!canSave} value={form.contact_person} onChange={(value) => updateField("contact_person", value)} placeholder="Contact name" />
              </Field>
              <Field label="Phone">
                <TextInput disabled={!canSave} value={form.phone} onChange={(value) => updateField("phone", value)} placeholder="Phone number" />
              </Field>
              <Field label="Email">
                <TextInput disabled={!canSave} type="email" value={form.email} onChange={(value) => updateField("email", value)} placeholder="Email address" />
              </Field>
            </div>
            <div className="mt-5">
              <Field label="Notes">
                <TextInput disabled={!canSave} value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Internal notes" />
              </Field>
            </div>
            <label className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-zinc-300">
              <input
                type="checkbox"
                disabled={!canSave}
                checked={form.isactive}
                onChange={(event) => updateField("isactive", event.target.checked)}
                className="h-4 w-4 rounded border-nexus-line bg-black"
              />
              Active
            </label>
          </FormSection>
        </section>
      )}
      {type === "clients" && recordId && !loadError && data.permissions?.canViewClientRequest ? (
        <ClientRequestSection data={data} clientId={recordId} />
      ) : null}
      {type === "clients" && recordId && !loadError && data.permissions?.canViewClientUpgrade ? (
        <ClientUpgradeSection data={data} clientId={recordId} />
      ) : null}
    </Shell>
  );
}

// Stock workflows grouped by what they do, each with its live count (from the
// same dashboard providers as the Command Center: apps/stock/dashboard.py stat
// keys), plus the open work that needs attention.
const OPERATION_GROUPS = ["Stock in", "Stock out", "Holds & loans", "Repairs & returns", "Clients"];

function OperationsPage({ data }) {
  const enabled = (label) => data.quickActions.some((action) => action.label === label && action.enabled);
  const stats = Object.fromEntries(
    (data.dashboard?.sections || []).flatMap((section) => section.stats).map((stat) => [stat.key, stat])
  );
  const count = (key, suffix) => (stats[key] ? { value: stats[key].value, suffix, href: stats[key].href } : null);
  const openWork = (data.dashboard?.attention || []).filter((item) => item.module === "operations" || item.module === "clients");
  const openRequests = (data.dashboard?.sections || []).find((section) => section.key === "client_requests")?.headline;

  const workflows = [
    {
      group: "Stock in",
      title: "Receive Stock",
      detail: "Record supplier receipts with delivery or reference details.",
      href: data.routes.receiveStock,
      recordsHref: data.routes.receivingRecords,
      enabled: enabled("Receive Stock"),
      count: count("received_30_days", "received in the last 30 days"),
      ...workflowMeta.receive_stock
    },
    {
      group: "Stock in",
      title: "Add Unit",
      detail: "Create manual stock units from count or correction.",
      href: data.routes.addStockUnit,
      recordsHref: data.routes.inventory,
      enabled: enabled("Add Unit"),
      ...workflowMeta.add_stock_unit
    },
    {
      group: "Stock out",
      title: "Create Delivery",
      detail: "Dispatch available stock units.",
      href: data.routes.createDelivery,
      recordsHref: data.routes.deliveryRecords,
      enabled: enabled("Create Delivery"),
      count: count("deliveries", "deliveries so far"),
      ...workflowMeta.create_delivery
    },
    {
      group: "Stock out",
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
      group: "Clients",
      title: "New Client Request",
      detail: "Track what a client asked for, from the email to the delivery.",
      href: data.routes.createClientRequest,
      recordsHref: data.routes.clientRequests,
      enabled: enabled("New Client Request"),
      count: openRequests ? { value: openRequests.value, suffix: openRequests.label, href: openRequests.href } : null,
      ...workflowMeta.create_client_request
    },
    {
      group: "Clients",
      title: "Add Client Upgrade",
      detail: "Track clients that need an upgrade and those already upgraded.",
      href: data.routes.createClientUpgrade,
      recordsHref: data.routes.clientUpgradeRecords,
      enabled: enabled("Add Client Upgrade"),
      count: count("upgrades_needed", "upgrades to do"),
      ...workflowMeta.create_client_upgrade
    },
    {
      group: "Clients",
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

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Operations</h1>
        <p className="bim-page-description">Open work first, then every stock workflow grouped by what it does.</p>
      </header>

      <NeedsAttention
        items={openWork}
        moreHref={data.routes.operationsPending}
        moreLabel="View all open reservations, temporary assignments and repairs"
      />

      {OPERATION_GROUPS.map((group) => {
        const groupWorkflows = visibleWorkflows.filter((workflow) => workflow.group === group);
        if (!groupWorkflows.length) return null;
        return (
          <section key={group} className="mt-6" aria-label={group}>
            <h2 className="bim-section-title mb-3">{group}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {groupWorkflows.map((workflow) => (
                <article
                  key={workflow.title}
                  className="flex min-w-0 flex-col rounded-lg border border-nexus-line bg-nexus-panel p-4 hover:border-[rgb(var(--bim-orange-focus-rgb)/80%)]"
                >
                  <div className="flex items-start gap-3">
                    <span className={`shrink-0 rounded-lg p-2.5 ${toneClasses[workflow.tone] || toneClasses.neutral}`}>
                      <Icon name={workflow.icon} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold text-white">{workflow.title}</h3>
                      <p className="mt-1 text-sm text-zinc-400">{workflow.detail}</p>
                    </div>
                  </div>
                  {workflow.count ? (
                    <a href={workflow.count.href} className="mt-3 text-sm text-zinc-400 hover:text-zinc-200">
                      <span className="text-lg font-bold text-white">{formatCount(workflow.count.value)}</span> {workflow.count.suffix}
                    </a>
                  ) : null}
                  <div className="mt-auto flex items-center gap-2 pt-4 text-sm font-semibold">
                    <a
                      href={workflow.href}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[rgb(var(--bim-orange-focus-rgb)/60%)] px-3 text-[var(--bim-orange-text)] hover:bg-nexus-panel2"
                    >
                      <Plus className="h-4 w-4" />
                      New
                    </a>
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
        );
      })}
    </Shell>
  );
}

// Client requests: one request tracked from the client's email to delivery. The
// stages up to Ordered are moved by hand; Received and Delivered are set by the
// server from the reservation, receiving and delivery records, which these pages
// only link to. No prices, costs or approvals appear here.
const CLIENT_REQUEST_STAGES = [
  ["requested", "Requested"],
  ["waiting_po", "Waiting for PO"],
  ["po_approved", "PO approved"],
  ["ordered", "Ordered"],
  ["received", "Received"],
  ["delivered", "Delivered"]
];
const CLIENT_REQUEST_ALL_STAGES = [...CLIENT_REQUEST_STAGES, ["cancelled", "Cancelled"]];
const CLIENT_REQUEST_OPEN_STAGES = ["requested", "waiting_po", "po_approved", "ordered", "received"];
const CLIENT_REQUEST_FILTERS = [["open", "Open"], ...CLIENT_REQUEST_ALL_STAGES, ["all", "All"]];
// The server decides which of these apply (selectors.CLIENT_REQUEST_ATTENTION),
// the same rule the Command Center counts with.
const CLIENT_REQUEST_ATTENTION_LABELS = {
  waiting_po: "PO overdue",
  overdue_order: "Order overdue",
  undelivered: "Delivery overdue"
};
// The next manual stage, what its button says and what it asks for.
const CLIENT_REQUEST_NEXT_STEPS = {
  requested: { toStage: "waiting_po", title: "Send for a PO", action: "Mark Waiting for PO" },
  waiting_po: { toStage: "po_approved", title: "Record the approved PO", action: "Mark PO Approved" },
  po_approved: { toStage: "ordered", title: "Record the supplier order", action: "Mark Ordered" }
};

function clientRequestHref(id) {
  return `/operations/client-requests/${id}/`;
}

function clientRequestMatchesStage(record, stage) {
  if (stage === "all") return true;
  if (stage === "open") return CLIENT_REQUEST_OPEN_STAGES.includes(record.status);
  return record.status === stage;
}

// One line saying where an open request is, for lists.
function clientRequestStanding(record) {
  switch (record.status) {
    case "requested":
      return `Requested ${formatDate(record.request_date)}`;
    case "waiting_po":
      return `PO sent ${formatDate(record.po_sent_date)}`;
    case "po_approved":
      return `PO ${record.po_number}, approved ${formatDate(record.po_approved_date)}`;
    case "ordered":
      return `${record.supplier_name || "Supplier"}, expected ${formatDate(record.expected_date)}`;
    case "received":
      return `${record.filled_from_stock ? "Ready from stock" : "Received"} ${formatDate(record.received_date)}`;
    case "delivered":
      return `Delivered ${formatDate(record.delivered_date)}`;
    default:
      return record.cancel_reason || "Cancelled";
  }
}

// POST or PATCH JSON; throws with the API's own message.
async function sendClientRequest(data, url, body, failureMessage, method = "POST") {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw new Error(firstApiError(details) || failureMessage);
  }
  return response.json();
}

function ClientRequestTable({ records, groups, showClient = true, loading = false, error = "", empty }) {
  const columns = showClient ? 6 : 5;
  const rowGroups = groups || [{ key: "rows", label: "", rows: records || [] }];
  const hasRows = rowGroups.some((group) => group.rows.length);

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-zinc-800/80 text-zinc-400">
          <tr>
            <th className="px-4 py-3 font-medium">Request</th>
            {showClient ? <th className="px-4 py-3 font-medium">Client</th> : null}
            <th className="px-4 py-3 font-medium">Reference</th>
            <th className="px-4 py-3 font-medium">Products</th>
            <th className="px-4 py-3 font-medium">Where It Stands</th>
            <th className="px-4 py-3 font-medium">Handled By</th>
          </tr>
        </thead>
        {loading || error || !hasRows ? (
          <tbody>
            {loading ? (
              <TableMessage message="Loading client requests..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : (
              <tr>
                <td colSpan={columns}>
                  <EmptyState className="border-t border-nexus-line" {...empty} />
                </td>
              </tr>
            )}
          </tbody>
        ) : (
          rowGroups.map((group) => (
            <tbody key={group.key}>
              {group.label ? (
                <tr className="border-t border-nexus-line bg-nexus-panel2">
                  <th scope="colgroup" colSpan={columns} className="px-4 py-2 text-left text-sm font-semibold text-white">
                    {group.label} ({formatCount(group.rows.length)})
                  </th>
                </tr>
              ) : null}
              {group.rows.map((record) => {
                const href = clientRequestHref(record.id);
                return (
                  <ClickableRow key={record.id} href={href} className="border-t border-nexus-line align-top hover:bg-zinc-900/70">
                    <td className="whitespace-nowrap px-4 py-4">
                      <RecordNumberLink href={href}>{record.request_number}</RecordNumberLink>
                      <p className="mt-1 text-xs text-zinc-400">{formatDate(record.request_date)}</p>
                    </td>
                    {showClient ? (
                      <td className="px-4 py-4 font-semibold text-white">
                        <EntityLink href={`/clients/${record.client}/`}>{record.client_name}</EntityLink>
                      </td>
                    ) : null}
                    <td className="px-4 py-4 text-zinc-300">{record.reference || "-"}</td>
                    <td className="px-4 py-4 text-zinc-300">
                      {record.lines.map((line) => (
                        <p key={line.id} className="mb-1 last:mb-0">
                          <EntityLink href={productHref(line.product)}>{line.product_name}</EntityLink>
                          <span className="block text-xs text-zinc-400">{line.progress}</span>
                        </p>
                      ))}
                    </td>
                    <td className="px-4 py-4 text-zinc-300">
                      <div className="flex flex-wrap items-center gap-2">
                        {group.label ? null : <Status status={record.status_label} statusClass={record.status} />}
                        {record.attention.map((name) => (
                          <Status key={name} status={CLIENT_REQUEST_ATTENTION_LABELS[name]} statusClass="overdue" />
                        ))}
                      </div>
                      <p className={record.attention.length || !group.label ? "mt-1" : ""}>{clientRequestStanding(record)}</p>
                    </td>
                    <td className="px-4 py-4 text-zinc-300">{record.handled_by_name || "-"}</td>
                  </ClickableRow>
                );
              })}
            </tbody>
          ))
        )}
      </table>
    </div>
  );
}

function ClientRequestsPage({ data }) {
  const canCreate = Boolean(data.permissions?.canCreateClientRequest);
  // Every filter lives in the URL, so it survives refresh and can be linked.
  const [initial] = useState(() => new URLSearchParams(window.location.search));
  const [query, setQuery] = useState(initial.get("q") || "");
  const [attention, setAttention] = useState(() =>
    CLIENT_REQUEST_ATTENTION_LABELS[initial.get("attention")] ? initial.get("attention") : ""
  );
  const [stage, setStage] = useState(() =>
    CLIENT_REQUEST_FILTERS.some(([key]) => key === initial.get("stage")) ? initial.get("stage") : "open"
  );
  const [handledBy, setHandledBy] = useState(initial.get("handled_by") || "");
  const [clientFilter, setClientFilter] = useState(initial.get("client") || "");
  const [mineOnly, setMineOnly] = useState(initial.get("mine") === "1");
  const endpoint = query.trim()
    ? `${data.api.clientRequests}?${new URLSearchParams({ q: query.trim() })}`
    : data.api.clientRequests;
  const { value, loading, error } = useUpgradeResource(endpoint, "Could not load client requests.");
  const records = value || [];

  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (stage !== "open") params.set("stage", stage);
    if (handledBy) params.set("handled_by", handledBy);
    if (clientFilter) params.set("client", clientFilter);
    if (mineOnly) params.set("mine", "1");
    if (attention) params.set("attention", attention);
    const search = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  }, [query, stage, handledBy, clientFilter, mineOnly, attention]);

  // Chip counts follow the other filters.
  const scope = records.filter(
    (record) =>
      (!mineOnly || record.handled_by_me) &&
      (!handledBy || String(record.handled_by) === handledBy) &&
      (!clientFilter || String(record.client) === clientFilter) &&
      (!attention || record.attention.includes(attention))
  );
  const countFor = Object.fromEntries(
    CLIENT_REQUEST_FILTERS.map(([key]) => [key, scope.filter((record) => clientRequestMatchesStage(record, key)).length])
  );
  const visible = scope.filter((record) => clientRequestMatchesStage(record, stage));
  // "Open" shows its five stages even when empty; other choices show what has rows.
  const groups = CLIENT_REQUEST_ALL_STAGES.map(([key, label]) => ({
    key,
    label,
    rows: visible.filter((record) => record.status === key)
  })).filter((group) => (stage === "open" ? CLIENT_REQUEST_OPEN_STAGES.includes(group.key) : group.rows.length));
  const myOpenCount = records.filter(
    (record) => record.handled_by_me && CLIENT_REQUEST_OPEN_STAGES.includes(record.status)
  ).length;

  // A value taken from the URL stays selectable even while no row carries it.
  const optionsFor = (idKey, nameKey, selected, fallback) => {
    const names = new Map(records.filter((record) => record[idKey]).map((record) => [String(record[idKey]), record[nameKey]]));
    if (selected && !names.has(selected)) names.set(selected, fallback);
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  };
  const hasActiveFilters =
    stage !== "open" || mineOnly || Boolean(handledBy || clientFilter || attention || query.trim());

  function clearFilters() {
    setStage("open");
    setMineOnly(false);
    setHandledBy("");
    setClientFilter("");
    setAttention("");
    setQuery("");
  }

  const chipClass = (active) =>
    `rounded-control border px-3 py-1.5 text-xs font-semibold ${
      active
        ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]"
        : "border-nexus-line text-zinc-400 hover:text-zinc-200"
    }`;

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Client Requests</h1>
          <p className="bim-page-description">What clients have asked for, from the email to the delivery.</p>
        </div>
        {canCreate ? (
          <Button as="a" href={data.routes.createClientRequest} variant="primary">
            <Plus className="h-4 w-4" />
            New Request
          </Button>
        ) : null}
      </header>

      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <SearchBar
              className="md:flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search number, client, reference, supplier, or PO number..."
            />
            <div className="grid gap-3 sm:grid-cols-2 md:w-96">
              <SelectInput value={handledBy} onChange={setHandledBy} options={optionsFor("handled_by", "handled_by_name", handledBy, "Selected user")} placeholder="Handled by anyone" />
              <SelectInput value={clientFilter} onChange={setClientFilter} options={optionsFor("client", "client_name", clientFilter, "Selected client")} placeholder="All clients" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {CLIENT_REQUEST_FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={stage === key} onClick={() => setStage(key)} className={chipClass(stage === key)}>
                {label} ({formatCount(countFor[key])})
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-nexus-line" aria-hidden="true" />
            <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly((current) => !current)} className={chipClass(mineOnly)}>
              Mine ({formatCount(myOpenCount)})
            </button>
            {attention ? (
              <button type="button" aria-pressed="true" onClick={() => setAttention("")} className={`${chipClass(true)} inline-flex items-center gap-1`}>
                {CLIENT_REQUEST_ATTENTION_LABELS[attention]}
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
            {hasActiveFilters ? (
              <button type="button" onClick={clearFilters} className="rounded-control px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:text-zinc-200">
                Clear filters
              </button>
            ) : null}
            <span className="ml-auto text-xs text-zinc-400">{visible.length} shown</span>
          </div>
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
        <ClientRequestTable
          groups={visible.length ? groups : []}
          loading={loading && !value}
          error={error}
          empty={
            hasActiveFilters
              ? { title: "No requests match these filters.", description: "Clear the filters to see the open requests." }
              : { title: "No open client requests.", description: "New Request starts tracking one from the client's email." }
          }
        />
      </section>
    </Shell>
  );
}

// A client's open requests, on the client page.
function ClientRequestSection({ data, clientId }) {
  const { value, loading, error } = useUpgradeResource(
    `${data.api.clientRequests}?client=${clientId}&open=1`,
    "Could not load this client's requests."
  );

  return (
    <section className="mt-5 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Open requests">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <h2 className="bim-section-title">Open Requests</h2>
        <div className="flex flex-wrap items-center gap-3">
          <a href={`${data.routes.clientRequests}?client=${clientId}&stage=all`} className="text-xs font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            All requests of this client
          </a>
          {data.permissions?.canCreateClientRequest ? (
            <Button as="a" href={`${data.routes.createClientRequest}?client=${clientId}`} variant="outline">
              <Plus className="h-4 w-4" />
              New Request
            </Button>
          ) : null}
        </div>
      </div>
      <div className="border-t border-nexus-line">
        <ClientRequestTable
          records={value || []}
          showClient={false}
          loading={loading && !value}
          error={error}
          empty={{ title: "No open requests for this client.", description: "Requests still being worked on show here." }}
        />
      </div>
    </section>
  );
}

// Users a request can be handled by, plus whoever the record already has.
function useClientRequestHandlers(data, record) {
  const allowed = Boolean(data.permissions?.canCreateClientRequest || data.permissions?.canEditClientRequest);
  const users = useUpgradeResource(allowed ? data.api.clientRequestHandlers : "", "Could not load users.").value;
  const options = (users || []).map((user) => [String(user.id), user.name]);
  if (record?.handled_by && !options.some(([id]) => id === String(record.handled_by))) {
    options.push([String(record.handled_by), `${record.handled_by_name}${users ? " (unavailable)" : ""}`]);
  }
  return options;
}

function useProductCatalogue(data) {
  const [products, setProducts] = useState([]);
  const resource = useUpgradeResource(data.api.products, "Could not load products.");
  useEffect(() => {
    if (resource.value) setProducts(resource.value);
  }, [resource.value]);
  return { products, setProducts, loading: resource.loading };
}

function clientRequestLineFor(product) {
  return {
    product: product.id,
    name: product.display_name,
    sku: product.sku,
    available: product.available_units,
    quantity: 1
  };
}

function clientRequestLinePayload(lines) {
  if (!lines.length) throw new Error("Add at least one product.");
  return lines.map((line) => {
    const quantity = Number(line.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error(`Quantity must be at least 1 for ${line.name}.`);
    return { product: line.product, quantity };
  });
}

// The product lines of a request: search the catalogue, set quantities, and see
// what is in stock before anything is ordered.
function ClientRequestLinesEditor({ data, catalogue, lines, onChange }) {
  const [query, setQuery] = useState("");
  const [newProductOpen, setNewProductOpen] = useState(false);
  const { showSuccess } = useToast();
  const canCreateProduct = Boolean(data.permissions?.canCreateProduct);
  const added = new Set(lines.map((line) => line.product));
  const matches = catalogue.products
    .filter((product) => {
      const text = `${product.display_name} ${product.sku} ${product.barcode || ""}`.toLowerCase();
      return query && !added.has(product.id) && text.includes(query.toLowerCase());
    })
    .slice(0, 6);

  function addProduct(product) {
    if (!added.has(product.id)) onChange([...lines, clientRequestLineFor(product)]);
    setQuery("");
  }

  function handleScan(code) {
    const wanted = code.trim().toLowerCase();
    const exact = catalogue.products.filter((product) =>
      [product.barcode, product.sku].some((value) => String(value || "").trim().toLowerCase() === wanted)
    );
    if (exact.length === 1) {
      addProduct(exact[0]);
      showSuccess(`Added ${exact[0].display_name}.`);
    } else {
      setQuery(code);
    }
  }

  return (
    <>
      <div className="relative">
        <div className="flex flex-col gap-3 sm:flex-row">
          <SearchBar
            className="flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={handleScan}
            placeholder="Search product by name, SKU, or barcode..."
          />
          {canCreateProduct ? (
            <Button type="button" variant="outline" onClick={() => setNewProductOpen(true)}>
              <Plus className="h-4 w-4" />
              New Product
            </Button>
          ) : null}
        </div>
        {query && !matches.length && !catalogue.loading ? (
          <div className="absolute z-20 mt-2 w-full rounded-lg border border-nexus-line bg-nexus-panel px-4 py-3 text-sm text-zinc-400 shadow-2xl">
            No other product matches &quot;{query}&quot;.
          </div>
        ) : null}
        {matches.length ? (
          <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel shadow-2xl">
            {matches.map((product) => (
              <button
                key={product.id}
                onClick={() => addProduct(product)}
                type="button"
                className="flex w-full items-center justify-between gap-3 border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-white">{product.display_name}</span>
                  <span className="font-mono text-xs text-[var(--bim-orange-text)]">{product.sku}</span>
                  <AvailableCount available={product.available_units} total={product.total_units} className="ml-2" />
                </span>
                <Plus className="h-4 w-4 shrink-0 text-zinc-500" />
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mt-4 rounded-lg border border-dashed border-nexus-line bg-black/30">
        {lines.length ? (
          lines.map((line) => (
            <div key={line.product} className="flex items-start gap-3 border-b border-nexus-line p-4 last:border-b-0">
              <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">
                <div className="min-w-0 flex-[1_1_12rem]">
                  <p className="font-bold text-white">{line.name}</p>
                  <p className="mt-1 font-mono text-xs text-[var(--bim-orange-text)]">{line.sku}</p>
                  <AvailableCount available={line.available} className="mt-1 block" />
                </div>
                <div className="max-w-[8rem] flex-[1_1_6rem]">
                  <CompactField label="Quantity">
                    <TextInput
                      type="number"
                      value={line.quantity}
                      onChange={(quantity) =>
                        onChange(lines.map((other) => (other.product === line.product ? { ...other, quantity } : other)))
                      }
                    />
                  </CompactField>
                </div>
              </div>
              <button
                onClick={() => onChange(lines.filter((other) => other.product !== line.product))}
                type="button"
                className="shrink-0 text-zinc-500 hover:text-nexus-red"
                aria-label={`Remove ${line.name}`}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))
        ) : (
          <div className="grid min-h-36 place-items-center text-center text-sm text-zinc-400">
            Search above to add what the client asked for.
          </div>
        )}
      </div>

      {newProductOpen ? (
        <QuickAddProductModal
          data={data}
          initialName={query}
          onClose={() => setNewProductOpen(false)}
          onCreated={(product) => {
            catalogue.setProducts((current) => [...current, product]);
            addProduct(product);
            setNewProductOpen(false);
            showSuccess(`Product ${product.display_name} created and added.`);
          }}
        />
      ) : null}
    </>
  );
}

function CreateClientRequestPage({ data }) {
  const [form, setForm] = useState(() => ({
    requestDate: todayLocal(),
    client: new URLSearchParams(window.location.search).get("client") || "",
    reference: "",
    handledBy: "",
    notes: ""
  }));
  const partyLookups = usePartyLookups(data, { clients: true });
  const handlerOptions = useClientRequestHandlers(data, null);
  const catalogue = useProductCatalogue(data);
  const [lines, setLines] = useState([]);
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const clientName = partyLookups.clients.find((client) => String(client.id) === String(form.client))?.name;
  const totalUnits = lines.reduce((total, line) => total + Math.max(Number(line.quantity) || 0, 0), 0);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveRequest() {
    setSaving(true);
    try {
      if (!form.requestDate) throw new Error("Request Date is required.");
      if (!clientName) throw new Error("Choose the client.");
      const created = await sendClientRequest(
        data,
        data.api.clientRequests,
        {
          request_date: form.requestDate,
          ...clientUpgradeClientPayload(form.client, partyLookups.clients),
          reference: form.reference,
          handled_by: form.handledBy ? Number(form.handledBy) : null,
          notes: form.notes,
          line_inputs: clientRequestLinePayload(lines)
        },
        "Could not create the client request."
      );
      showSuccess(`Request ${created.request_number} created.`);
      navigateAfterDelay(clientRequestHref(created.id));
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">New Client Request</h1>
              <p className="bim-page-description">Start tracking what a client asked for. Stock is checked here, reserved on the next screen.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href={data.routes.clientRequests} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <Button type="button" variant="primary" disabled={saving} onClick={saveRequest}>
                <Save className="h-4 w-4" />
                Save Request
              </Button>
            </div>
          </header>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="clipboard" title="Request Information" subtitle="Who asked, when, and who is following it up.">
              <div className="grid gap-5">
                <Field label="Request Date" required>
                  <DateInput value={form.requestDate} onChange={(value) => updateField("requestDate", value)} />
                </Field>
                <SearchableCreatableSelect
                  label="Client"
                  required
                  value={form.client}
                  onChange={(value) => updateField("client", value)}
                  options={partyLookups.clients}
                  onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
                  placeholder="Search or create client..."
                />
                <Field label="Reference">
                  <TextInput value={form.reference} onChange={(value) => updateField("reference", value)} placeholder="For example the email subject" />
                </Field>
                <Field label="Handled By">
                  <SelectInput value={form.handledBy} onChange={(value) => updateField("handledBy", value)} options={handlerOptions} placeholder="Nobody yet" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Anything worth remembering" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Products" subtitle="What was asked for, with what is available now.">
              <ClientRequestLinesEditor data={data} catalogue={catalogue} lines={lines} onChange={setLines} />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Request Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Request Date" value={form.requestDate ? formatDate(form.requestDate) : "-"} />
              <DetailRow label="Client" value={clientName || "-"} strong />
              <DetailRow label="Reference" value={form.reference || "-"} />
              <DetailRow label="Handled By" value={handlerOptions.find(([id]) => id === form.handledBy)?.[1] || "-"} />
              <DetailRow label="Notes" value={form.notes || "-"} />
              <DetailRow label="Products" value={lines.length} strong />
              <DetailRow label="Total Units" value={totalUnits} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

// The request's journey: where it is, and what each stage recorded.
function ClientRequestStageTrack({ record }) {
  const position = CLIENT_REQUEST_STAGES.findIndex(([key]) => key === record.status);
  const date = (value) => (value ? formatDate(value) : "");
  const facts = {
    requested: [date(record.request_date)],
    waiting_po: [record.po_sent_date ? `Sent ${date(record.po_sent_date)}` : ""],
    po_approved: [date(record.po_approved_date), record.po_number ? `PO ${record.po_number}` : ""],
    ordered: [
      date(record.order_date),
      record.supplier ? <EntityLink href={`/suppliers/${record.supplier}/`}>{record.supplier_name}</EntityLink> : "",
      record.expected_date ? `Expected ${date(record.expected_date)}` : ""
    ],
    received: [date(record.received_date), record.received_date && record.filled_from_stock ? "Filled from stock" : ""],
    delivered: [date(record.delivered_date)]
  };
  const reached = {
    requested: true,
    waiting_po: Boolean(record.po_sent_date),
    po_approved: Boolean(record.po_approved_date),
    ordered: Boolean(record.order_date),
    received: Boolean(record.received_date),
    delivered: Boolean(record.delivered_date)
  };

  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4" aria-label="Stages">
      <ol className="grid gap-4 md:grid-cols-6 md:gap-2">
        {CLIENT_REQUEST_STAGES.map(([key, label], index) => {
          const current = record.status === key;
          const done = reached[key] && !current;
          // Stock on the shelf can take a request past the purchase stages.
          const skipped = !reached[key] && position > index;
          const bar = done || (current && key === "delivered") ? "bg-nexus-green" : current ? "bg-nexus-orange" : "bg-[var(--bim-card-border-neutral)] opacity-30";
          return (
            <li key={key} className="flex min-w-0 gap-3 md:block" aria-current={current ? "step" : undefined}>
              <span className={`block w-1 shrink-0 self-stretch rounded-full md:h-1 md:w-full ${bar}`} aria-hidden="true" />
              <div className="min-w-0 md:mt-2">
                <p className={`flex items-center gap-1.5 text-sm font-semibold ${current ? "text-[var(--bim-orange-text)]" : done ? "text-white" : "text-zinc-400"}`}>
                  {done ? <Check className="h-4 w-4 shrink-0 text-nexus-green" aria-hidden="true" /> : null}
                  {label}
                </p>
                {skipped ? <p className="text-xs text-zinc-400">Skipped</p> : null}
                {reached[key]
                  ? facts[key].filter(Boolean).map((fact, factIndex) => (
                      <p key={factIndex} className="break-words text-xs text-zinc-400">{fact}</p>
                    ))
                  : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// The one thing to do next, with only that stage's fields.
function ClientRequestNextStep({ data, record, busy, onAdvance }) {
  const step = CLIENT_REQUEST_NEXT_STEPS[record.status];
  const canEdit = Boolean(data.permissions?.canEditClientRequest);
  const [form, setForm] = useState({ date: todayLocal(), poNumber: "", supplier: "", expectedDate: "" });
  const partyLookups = usePartyLookups(data, { suppliers: true, enabled: canEdit && record.status === "po_approved" });
  const receiveHref = `${data.routes.receiveStock}?request=${record.id}`;
  const activeReservations = (record.reservations || []).filter((reservation) => reservation.status === "active");

  useEffect(() => {
    setForm({ date: todayLocal(), poNumber: "", supplier: "", expectedDate: "" });
  }, [record.status]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function submit() {
    const payload = { to_stage: step.toStage };
    if (step.toStage === "waiting_po") payload.po_sent_date = form.date || null;
    if (step.toStage === "po_approved") {
      payload.po_approved_date = form.date || null;
      payload.po_number = form.poNumber;
    }
    if (step.toStage === "ordered") {
      payload.order_date = form.date || null;
      Object.assign(payload, supplierPayload(form.supplier, partyLookups.suppliers, "supplier", "supplier_name_input"));
      payload.expected_date = form.expectedDate || null;
    }
    onAdvance(payload);
  }

  const receiveLink =
    data.permissions?.canReceiveFromRequest && ["po_approved", "ordered"].includes(record.status) ? (
      <Button as="a" href={receiveHref} variant={record.status === "ordered" ? "primary" : "outline"} className="w-full justify-center">
        <Icon name={workflowMeta.receive_stock.icon} className="h-4 w-4" />
        Receive Stock for This Request
      </Button>
    ) : null;

  if (record.status === "received") {
    return (
      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
        <h2 className="bim-section-title">Deliver to the Client</h2>
        <p className="mt-2 text-sm text-zinc-400">
          Create a delivery from each reservation. The request becomes Delivered when every unit has gone out.
        </p>
        {data.permissions?.canCreateDelivery
          ? activeReservations.map((reservation) => (
              <Button key={reservation.id} as="a" href={`/operations/deliveries/new/?reservation=${reservation.id}`} variant="primary" className="mt-3 w-full justify-center">
                <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                Deliver {reservation.reservation_number} ({formatCount(reservation.units)})
              </Button>
            ))
          : null}
      </section>
    );
  }
  if (record.status === "ordered") {
    return (
      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
        <h2 className="bim-section-title">Waiting for the Items</h2>
        <p className="mt-2 mb-4 text-sm text-zinc-400">
          Receive them in Receive Stock. They are reserved for {record.client_name} automatically.
        </p>
        {receiveLink}
      </section>
    );
  }
  if (!step || !canEdit) return null;

  const dateLabel = { waiting_po: "PO Sent Date", po_approved: "PO Approved Date", ordered: "Order Date" }[step.toStage];
  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
      <h2 className="bim-section-title">{step.title}</h2>
      <div className="mt-4 grid gap-4">
        <Field label={dateLabel} required>
          <DateInput value={form.date} onChange={(value) => updateField("date", value)} />
        </Field>
        {step.toStage === "po_approved" ? (
          <Field label="PO Number" required>
            <TextInput value={form.poNumber} onChange={(value) => updateField("poNumber", value)} placeholder="Accounting's purchase order number" />
          </Field>
        ) : null}
        {step.toStage === "ordered" ? (
          <>
            <SearchableCreatableSelect
              label="Supplier"
              required
              value={form.supplier}
              onChange={(value) => updateField("supplier", value)}
              options={partyLookups.suppliers}
              onCreate={pendingNamedPartyCreator(partyLookups.suppliers, partyLookups.setSuppliers)}
              placeholder="Search or create supplier..."
            />
            <Field label="Expected Date">
              <DateInput value={form.expectedDate} onChange={(value) => updateField("expectedDate", value)} />
            </Field>
          </>
        ) : null}
        <Button type="button" variant="primary" className="w-full justify-center" loading={busy} onClick={submit}>
          {step.action}
        </Button>
        {receiveLink}
      </div>
    </section>
  );
}

// Pick available units of one line's product to reserve for the client.
function ClientRequestReservePanel({ data, line, busy, onCancel, onReserve }) {
  const resource = useUpgradeResource(
    `${data.api.productUnits}?status=available&product=${line.product}`,
    "Could not load available stock units."
  );
  const units = resource.value || [];
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const { showError } = useToast();
  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  // Everything available is listed until a search narrows it.
  const rows = buildUnitPickerRows(units, selectedIds, query, { limit: 50, requireQuery: Boolean(query.trim()) });
  const remaining = line.outstanding - selectedUnits.length;

  function addUnits(newUnits) {
    if (remaining < 1) {
      showError(`${line.product_name} needs only ${line.outstanding}.`);
      return;
    }
    if (newUnits.length > remaining) showError(`Added ${remaining}: ${line.product_name} needs only ${line.outstanding}.`);
    setSelectedUnits((current) => [...current, ...newUnits.slice(0, remaining)]);
    setQuery("");
  }

  return (
    <section className="rounded-lg border border-[var(--bim-orange-focus)] bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="bim-section-title">Reserve from stock: {line.product_name}</h2>
          <p className="bim-page-description">
            Still needed: {formatCount(line.outstanding)}. Selected: {formatCount(selectedUnits.length)}.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>
      <div className="mt-4">
        <SearchBar
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onScan={(code) => {
            const match = findUnitBySerial(units, code);
            if (match && !selectedIds.has(match.id)) addUnits([match]);
            else setQuery(code);
          }}
          placeholder="Search or scan a serial number..."
        />
        {resource.loading ? <p className="mt-3 text-sm text-zinc-400">Loading available units...</p> : null}
        {resource.error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{resource.error}</p> : null}
        <UnitPickerResults
          rows={rows}
          className="mt-2 max-h-80 overflow-y-auto rounded-lg border border-nexus-line bg-nexus-panel"
          onAddGeneric={addUnits}
          renderUnit={(unit) => (
            <button
              key={unit.id}
              onClick={() => addUnits([unit])}
              type="button"
              className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
            >
              <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
              <Plus className="h-4 w-4 text-zinc-500" />
            </button>
          )}
        />
        <SelectedUnitsTable
          units={selectedUnits}
          onRemove={(unitId) => setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId))}
          emptyText="No units selected yet."
        />
        <Button
          type="button"
          variant="primary"
          className="mt-4"
          loading={busy}
          disabled={!selectedUnits.length}
          onClick={() => onReserve({ lines: [{ line: line.id, unit_ids: selectedUnits.map((unit) => unit.id) }] })}
        >
          Reserve {selectedUnits.length ? formatCount(selectedUnits.length) : ""} for the Client
        </Button>
      </div>
    </section>
  );
}

function ClientRequestLinesTable({ lines, canReserve, onReserve }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Products" />
      <div className="overflow-x-auto border-t border-nexus-line">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Requested</th>
              <th className="px-4 py-3 font-medium">Available Now</th>
              <th className="px-4 py-3 font-medium">Progress</th>
              {canReserve ? <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id} className="border-t border-nexus-line">
                <td className="px-4 py-4 font-semibold text-white">
                  <EntityLink href={productHref(line.product)}>{line.product_name}</EntityLink>
                  <p className="mt-1 font-mono text-xs text-zinc-400">{line.product_sku}</p>
                </td>
                <td className="px-4 py-4 text-zinc-200">{formatCount(line.quantity)}</td>
                <td className="px-4 py-4"><AvailableCount available={line.available_units} /></td>
                <td className="px-4 py-4 text-zinc-300">{line.progress}</td>
                {canReserve ? (
                  <td className="px-4 py-4 text-right">
                    {line.outstanding > 0 && line.available_units > 0 ? (
                      <Button type="button" variant="outline" className="whitespace-nowrap" onClick={() => onReserve(line.id)}>
                        <Icon name={workflowMeta.create_reservation.icon} className="h-4 w-4" />
                        Reserve from stock
                      </Button>
                    ) : null}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// One kind of record linked to the request. rows is null without permission.
function ClientRequestLinkedTable({ title, rows, numberKey, path, statusFor, emptyText, action }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title={title} />
      {rows?.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Record</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Units</th>
                <th className="px-4 py-3 font-medium">Status</th>
                {action ? <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const href = `${path}${row.id}/`;
                return (
                  <ClickableRow key={row.id} href={href} className="border-t border-nexus-line hover:bg-zinc-900/70">
                    <td className="px-4 py-3"><RecordNumberLink href={href}>{row[numberKey]}</RecordNumberLink></td>
                    <td className="whitespace-nowrap px-4 py-3 text-zinc-300">{formatDate(row.date)}</td>
                    <td className="px-4 py-3 text-zinc-300">{formatCount(row.units)}</td>
                    <td className="px-4 py-3">
                      <Status {...statusFor(row)} />
                    </td>
                    {action ? <td className="px-4 py-3 text-right">{action(row)}</td> : null}
                  </ClickableRow>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-4 text-sm text-zinc-400">
          {rows ? emptyText : "Your role cannot view these records."}
        </p>
      )}
    </section>
  );
}

// Every stage change, edit and linked record, oldest first. Rows saved by one
// action (same person, same moment) read as one entry.
function ClientRequestTimeline({ data, id, refreshKey }) {
  const { value, error } = useUpgradeResource(
    `${data.api.recordHistory}?type=client_request&id=${id}`,
    "Could not load the timeline.",
    refreshKey
  );
  const events = [];
  for (const change of [...(value || [])].reverse()) {
    const at = new Date(change.changed_at).getTime();
    const last = events[events.length - 1];
    if (last && last.by === change.changed_by_name && at - last.at < 500) {
      last.changes.push(change);
    } else {
      events.push({ key: change.id, at, by: change.changed_by_name, changes: [change] });
    }
  }
  const text = (raw) => (/^\d{4}-\d{2}-\d{2}$/.test(raw) ? formatDate(raw) : raw);

  return (
    <section className="mt-5 rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Timeline">
      <PanelHeader title="Timeline" />
      <div className="border-t border-nexus-line px-4 py-4">
        {error ? <p className="text-sm text-[var(--tone-red-text)]">{error}</p> : null}
        <ol className="space-y-4">
          {events.map((event) => (
            <li key={event.key} className="border-l-2 border-nexus-line pl-4">
              <p className="text-xs text-zinc-400">
                {new Date(event.changes[0].changed_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                {event.by ? ` by ${event.by}` : ""}
              </p>
              {event.changes.map((change) => (
                <p key={change.id} className="mt-1 break-words text-sm text-zinc-300">
                  <span className="font-semibold text-white">{change.field_label}:</span>{" "}
                  {!change.new_value ? (
                    <span className="text-zinc-400">removed (was {text(change.old_value)})</span>
                  ) : change.old_value ? (
                    <>
                      <span className="text-zinc-400">{text(change.old_value)}</span>
                      {" to "}
                      {text(change.new_value)}
                    </>
                  ) : (
                    text(change.new_value)
                  )}
                </p>
              ))}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// Edit the header, the products and the fields of stages already reached. Only
// what changed is sent.
function ClientRequestEditPanel({ data, record, busy, onSave, onCancel }) {
  const original = {
    requestDate: record.request_date || "",
    client: String(record.client),
    reference: record.reference || "",
    handledBy: record.handled_by ? String(record.handled_by) : "",
    poSentDate: record.po_sent_date || "",
    poApprovedDate: record.po_approved_date || "",
    poNumber: record.po_number || "",
    orderDate: record.order_date || "",
    supplier: record.supplier ? String(record.supplier) : "",
    expectedDate: record.expected_date || "",
    notes: record.notes || ""
  };
  const originalLines = record.lines.map((line) => ({
    product: line.product,
    name: line.product_name,
    sku: line.product_sku,
    available: line.available_units,
    quantity: line.quantity
  }));
  const [form, setForm] = useState(original);
  const [lines, setLines] = useState(originalLines);
  const partyLookups = usePartyLookups(data, { clients: true, suppliers: true });
  const handlerOptions = useClientRequestHandlers(data, record);
  const catalogue = useProductCatalogue(data);
  const { showError } = useToast();
  const isDelivered = record.status === "delivered";
  // The record's own client and supplier stay selectable while the lists load.
  const withCurrent = (list, id, name) =>
    id && !list.some((item) => item.id === id) ? [...list, { id, name }] : list;
  const clients = withCurrent(partyLookups.clients, record.client, record.client_name);
  const suppliers = withCurrent(partyLookups.suppliers, record.supplier, record.supplier_name);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function save() {
    try {
      const payload = {};
      const changed = (key) => form[key] !== original[key];
      const send = (key, field, required) => {
        if (!changed(key)) return;
        if (required && !form[key]) throw new Error(`${required} is required.`);
        payload[field] = form[key];
      };
      send("requestDate", "request_date", "Request Date");
      if (changed("client")) Object.assign(payload, clientUpgradeClientPayload(form.client, clients));
      send("reference", "reference");
      if (changed("handledBy")) payload.handled_by = form.handledBy ? Number(form.handledBy) : null;
      send("poSentDate", "po_sent_date", "PO Sent Date");
      send("poApprovedDate", "po_approved_date", "PO Approved Date");
      send("poNumber", "po_number", "PO Number");
      send("orderDate", "order_date", "Order Date");
      if (changed("supplier")) {
        if (!form.supplier) throw new Error("Supplier is required.");
        Object.assign(payload, supplierPayload(form.supplier, suppliers, "supplier", "supplier_name_input"));
      }
      if (changed("expectedDate")) {
        if (!form.expectedDate) throw new Error("A saved Expected Date cannot be cleared here. Step back to remove it.");
        payload.expected_date = form.expectedDate;
      }
      send("notes", "notes");
      const signature = (rows) => JSON.stringify(rows.map((line) => [line.product, Number(line.quantity)]));
      if (!isDelivered && signature(lines) !== signature(originalLines)) {
        payload.line_inputs = clientRequestLinePayload(lines);
      }
      onSave(payload);
    } catch (validationError) {
      showError(validationError.message);
    }
  }

  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="bim-section-title">Edit request</h2>
          <p className="bim-page-description">
            {isDelivered
              ? "A delivered request keeps its client and products."
              : "Stage fields appear once the request has reached that stage. Every change is logged."}
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Field label="Request Date" required>
          <DateInput value={form.requestDate} onChange={(value) => updateField("requestDate", value)} />
        </Field>
        <SearchableCreatableSelect
          label="Client"
          required
          disabled={isDelivered}
          value={form.client}
          onChange={(value) => updateField("client", value)}
          options={clients}
          onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
          placeholder="Search or create client..."
        />
        <Field label="Reference">
          <TextInput value={form.reference} onChange={(value) => updateField("reference", value)} />
        </Field>
        <Field label="Handled By">
          <SelectInput value={form.handledBy} onChange={(value) => updateField("handledBy", value)} options={handlerOptions} placeholder="Nobody" />
        </Field>
        {record.po_sent_date ? (
          <Field label="PO Sent Date" required>
            <DateInput value={form.poSentDate} onChange={(value) => updateField("poSentDate", value)} />
          </Field>
        ) : null}
        {record.po_approved_date ? (
          <>
            <Field label="PO Approved Date" required>
              <DateInput value={form.poApprovedDate} onChange={(value) => updateField("poApprovedDate", value)} />
            </Field>
            <Field label="PO Number" required>
              <TextInput value={form.poNumber} onChange={(value) => updateField("poNumber", value)} />
            </Field>
          </>
        ) : null}
        {record.order_date ? (
          <>
            <Field label="Order Date" required>
              <DateInput value={form.orderDate} onChange={(value) => updateField("orderDate", value)} />
            </Field>
            <SearchableCreatableSelect
              label="Supplier"
              required
              value={form.supplier}
              onChange={(value) => updateField("supplier", value)}
              options={suppliers}
              onCreate={pendingNamedPartyCreator(partyLookups.suppliers, partyLookups.setSuppliers)}
              placeholder="Search or create supplier..."
            />
            <Field label="Expected Date">
              <DateInput value={form.expectedDate} onChange={(value) => updateField("expectedDate", value)} />
            </Field>
          </>
        ) : null}
      </div>
      <div className="mt-5">
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} />
        </Field>
      </div>
      {isDelivered ? null : (
        <div className="mt-5">
          <h3 className="mb-3 text-sm font-semibold text-white">Products</h3>
          <ClientRequestLinesEditor data={data} catalogue={catalogue} lines={lines} onChange={setLines} />
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={busy} onClick={save}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

// Step back and Cancel: a reason, then a confirmation.
function ClientRequestReasonPanel({ title, description, label, confirmLabel, busy, onConfirm, onClose }) {
  const [reason, setReason] = useState("");
  const { showError } = useToast();
  return (
    <section className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
      <h2 className="text-sm font-bold text-[var(--tone-red-text)]">{title}</h2>
      <p className="mt-1 text-sm text-zinc-300">{description}</p>
      <div className="mt-4">
        <Field label={label} required>
          <TextInput value={reason} onChange={setReason} />
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button
          type="button"
          variant="danger"
          loading={busy}
          onClick={() => (reason.trim() ? onConfirm(reason) : showError(`Enter a ${label.toLowerCase()}.`))}
        >
          <RotateCcw className="h-4 w-4" />
          {confirmLabel}
        </Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </section>
  );
}

function ClientRequestDetailPage({ data }) {
  const requestId = (data.currentPath || window.location.pathname).match(/\/operations\/client-requests\/(\d+)\//)?.[1];
  const detailUrl = data.api.clientRequestDetail.replace("{id}", requestId);
  const [reloadKey, setReloadKey] = useState(0);
  const resource = useUpgradeResource(detailUrl, "Client request was not found.", reloadKey);
  // What is open under the header: "edit", "stepBack", "cancel" or a line id.
  const [panel, setPanel] = useState(null);
  const [busy, setBusy] = useState(false);
  const { showSuccess, showError } = useToast();
  const record = resource.value;

  async function act(action, body, successMessage, method = "POST") {
    setBusy(true);
    try {
      await sendClientRequest(
        data,
        action ? `${detailUrl}${action}/` : detailUrl,
        body,
        "Could not update the client request.",
        method
      );
      setPanel(null);
      showSuccess(successMessage);
      setReloadKey((current) => current + 1);
    } catch (actionError) {
      showError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  if (!record) {
    return (
      <Shell data={data}>
        <div className={`rounded-lg border p-6 ${resource.error ? "border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 text-[var(--tone-red-text)]" : "border-nexus-line bg-nexus-panel text-zinc-400"}`}>
          {resource.error || "Loading client request..."}
        </div>
      </Shell>
    );
  }

  const canEdit = Boolean(data.permissions?.canEditClientRequest);
  const isCancelled = record.status === "cancelled";
  const isOpen = CLIENT_REQUEST_OPEN_STAGES.includes(record.status);
  const canStepBack =
    Boolean(data.permissions?.canStepBackClientRequest) && ["waiting_po", "po_approved", "ordered"].includes(record.status);
  const canReserve = Boolean(data.permissions?.canReserveForClientRequest) && isOpen;
  const reserveLine = record.lines.find((line) => line.id === panel);
  const activeReservations = (record.reservations || []).filter((reservation) => reservation.status === "active");
  const toggle = (name) => setPanel((current) => (current === name ? null : name));

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <a href={data.routes.clientRequests} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to client requests
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.request_number}</h1>
            <Status status={record.status_label} statusClass={record.status} />
            {record.attention.map((name) => (
              <Status key={name} status={CLIENT_REQUEST_ATTENTION_LABELS[name]} statusClass="overdue" />
            ))}
          </div>
          <p className="bim-page-description">
            {record.client_name}
            {record.reference ? `: ${record.reference}` : ""}
          </p>
        </div>
        {!isCancelled && (canEdit || canStepBack) ? (
          <div className="flex flex-wrap items-center gap-3">
            {canEdit ? (
              <Button type="button" variant="outline" onClick={() => toggle("edit")}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
            {canStepBack ? (
              <Button type="button" variant="outline" onClick={() => toggle("stepBack")}>
                <RotateCcw className="h-4 w-4" />
                Step Back
              </Button>
            ) : null}
            {canEdit && isOpen ? (
              <Button type="button" variant="secondary" onClick={() => toggle("cancel")}>
                <X className="h-4 w-4" />
                Cancel Request
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      <div className="space-y-5">
        {panel === "edit" ? (
          <ClientRequestEditPanel
            data={data}
            record={record}
            busy={busy}
            onCancel={() => setPanel(null)}
            onSave={(payload) => act("", payload, "Request updated.", "PATCH")}
          />
        ) : null}
        {panel === "stepBack" && canStepBack ? (
          <ClientRequestReasonPanel
            title="Step back one stage"
            description="The current stage is undone and what it recorded is cleared. The reason is logged."
            label="Reason"
            confirmLabel="Step Back"
            busy={busy}
            onClose={() => setPanel(null)}
            onConfirm={(reason) => act("step-back", { reason }, "Request stepped back.")}
          />
        ) : null}
        {panel === "cancel" && isOpen ? (
          <ClientRequestReasonPanel
            title="Cancel this request"
            description={
              activeReservations.length
                ? `This releases ${activeReservations.map((reservation) => reservation.reservation_number).join(", ")}: the units go back to available stock.`
                : "The request is kept, marked as cancelled."
            }
            label="Cancellation reason"
            confirmLabel="Confirm Cancel"
            busy={busy}
            onClose={() => setPanel(null)}
            onConfirm={(cancel_reason) => act("cancel", { cancel_reason }, "Request cancelled.")}
          />
        ) : null}

        <ClientRequestStageTrack record={record} />

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-5">
            <ClientRequestLinesTable lines={record.lines} canReserve={canReserve} onReserve={setPanel} />
            {reserveLine && canReserve ? (
              <ClientRequestReservePanel
                key={reserveLine.id}
                data={data}
                line={reserveLine}
                busy={busy}
                onCancel={() => setPanel(null)}
                onReserve={(payload) => act("reserve", payload, "Units reserved for the client.")}
              />
            ) : null}

            <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
              <SectionTitle title="Request Details" />
              <dl className="mt-4 divide-y divide-nexus-line">
                <DetailRow label="Request Date" value={formatDate(record.request_date)} />
                <DetailRow label="Client" strong value={<EntityLink href={`/clients/${record.client}/`}>{record.client_name}</EntityLink>} />
                <DetailRow label="Reference" value={record.reference || "-"} />
                <DetailRow label="Handled By" value={record.handled_by_name || "-"} />
                <DetailRow label="Notes" value={record.notes || "-"} />
                {isCancelled ? <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} /> : null}
                {isCancelled ? <DetailRow label="Cancel Reason" value={record.cancel_reason || "-"} /> : null}
              </dl>
            </section>

            <ClientRequestLinkedTable
              title="Reservations"
              rows={record.reservations}
              numberKey="reservation_number"
              path="/operations/reservations/"
              statusFor={(row) => ({ status: reservationStatusLabel(row), statusClass: reservationStatusClass(row) })}
              emptyText="Nothing reserved for this request yet."
              action={
                data.permissions?.canCreateDelivery
                  ? (row) =>
                      row.status === "active" ? (
                        <Button as="a" href={`/operations/deliveries/new/?reservation=${row.id}`} variant="outline" className="whitespace-nowrap">
                          <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                          Create Delivery
                        </Button>
                      ) : null
                  : null
              }
            />
            <ClientRequestLinkedTable
              title="Receivings"
              rows={record.receivings}
              numberKey="receiving_number"
              path="/operations/receiving/"
              statusFor={(row) => receivingStatus({ status: row.status, isactive: true })}
              emptyText="Nothing received for this request."
            />
            <ClientRequestLinkedTable
              title="Deliveries"
              rows={record.deliveries}
              numberKey="delivery_number"
              path="/operations/deliveries/"
              statusFor={(row) => ({ status: deliveryStatusLabel(row), statusClass: deliveryStatusClass(row) })}
              emptyText="Nothing delivered yet."
            />
          </div>

          {/* The next step comes first when the columns stack on narrow screens. */}
          <aside className="order-first space-y-4 xl:order-none">
            <ClientRequestNextStep
              data={data}
              record={record}
              busy={busy}
              onAdvance={(payload) => act("advance", payload, "Request moved to the next stage.")}
            />
            <section className="rounded-lg border border-nexus-line bg-nexus-panel">
              <PanelHeader title="Request Summary" />
              <dl className="divide-y divide-nexus-line p-4">
                <DetailRow label="Reference" value={record.request_number} />
                <DetailRow label="Units Requested" value={formatCount(record.total_quantity)} strong />
                <DetailRow label="Added By" value={record.created_by_name || "-"} />
                <DetailRow label="Added On" value={formatDate(record.crdate)} />
              </dl>
            </section>
          </aside>
        </div>
      </div>
      <ClientRequestTimeline data={data} id={requestId} refreshKey={reloadKey} />
    </Shell>
  );
}

// Receive Stock > From request: open requests that are waiting for stock.
function ReceiveFromRequests({ requests, selectedIds, onToggle }) {
  const chosen = requests.filter((request) => selectedIds.includes(request.id));
  const supplierNames = [...new Set(chosen.map((request) => request.supplier_name).filter(Boolean))];

  return (
    <FormSection icon="clipboard" title="From Request" subtitle="Pick the client requests this stock was bought for. Their units are reserved for the client.">
      <ul className="max-h-72 overflow-y-auto rounded-lg border border-nexus-line">
        {requests.map((request) => (
          <li key={request.id} className="border-b border-nexus-line last:border-b-0">
            <label className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-nexus-panel2">
              <input
                type="checkbox"
                className="mt-1"
                checked={selectedIds.includes(request.id)}
                onChange={() => onToggle(request)}
              />
              <span className="min-w-0 text-sm">
                <span className="font-mono text-xs font-bold text-[var(--bim-orange-text)]">{request.request_number}</span>
                <span className="ml-2 font-semibold text-white">{request.client_name}</span>
                <span className="block text-xs text-zinc-400">
                  {request.lines
                    .filter((line) => line.outstanding > 0)
                    .map((line) => `${line.outstanding} x ${line.product_name}`)
                    .join(", ")}
                </span>
                <span className="block text-xs text-zinc-400">
                  {request.status_label}, PO {request.po_number || "-"}
                  {request.supplier_name ? `, ${request.supplier_name}` : ""}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {supplierNames.length > 1 ? (
        <p className="mt-3 text-sm font-semibold text-[var(--bim-orange-text)]">
          These requests were ordered from {supplierNames.join(" and ")}. Choose the supplier this stock came from.
        </p>
      ) : null}
    </FormSection>
  );
}

function ReceivingRecordsPage({ data }) {
  const canReceiveStock = Boolean(data.permissions?.canReceiveStock);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());

    async function loadReceivingRecords() {
      setLoading(true);
      setError("");
      try {
        const endpoint = params.toString()
          ? `${data.api.receivingRecords}?${params.toString()}`
          : data.api.receivingRecords;
        const response = await fetch(endpoint, { signal: controller.signal });

        if (!response.ok) {
          throw new Error("Could not load receiving records.");
        }

        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadReceivingRecords();
    return () => controller.abort();
  }, [data.api.receivingRecords, query]);

  const totalQuantity = records.reduce((sum, record) => sum + Number(record.total_quantity || 0), 0);
  const manualCount = records.filter((record) => !record.supplier_name).length;
  const recentRecord = records[0];
  const receivingKpis = [
    {
      label: "Receiving Records",
      value: formatCount(records.length),
      detail: "stock entry records",
      icon: "download",
      tone: "green"
    },
    {
      label: "Received Quantity",
      value: formatCount(totalQuantity),
      detail: "items recorded",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Supplier Sources",
      value: formatCount(records.length - manualCount),
      detail: `${formatCount(manualCount)} manual entries`,
      icon: "suppliers",
      tone: "purple"
    },
    {
      label: "Latest Receipt",
      value: recentRecord ? formatDate(recentRecord.received_date) : "-",
      detail: recentRecord?.receiving_number || "no receiving yet",
      icon: "clock",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Receiving Records</h1>
          <p className="bim-page-description">Review operational stock-entry records.</p>
        </div>
        {canReceiveStock ? (
          <Button as="a" href={data.routes.receiveStock} variant="primary">
            <Plus className="h-4 w-4" />
            Receive Stock
          </Button>
        ) : null}
      </header>

      <KpiGrid items={receivingKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search receiving number, supplier, purchase order, invoice, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <ReceivingRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

// A receiving record's status badge: the list and the product page share it.
function receivingStatus(record) {
  const cancelled = record.status === "cancelled" || !record.isactive;
  return { status: cancelled ? "Cancelled" : "Recorded", statusClass: cancelled ? "inactive" : "received" };
}

function ReceivingRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Receiving</th>
              <th className="px-4 py-3 font-medium">Source</th>
              <th className="px-4 py-3 font-medium">Received Date</th>
              <th className="px-4 py-3 font-medium">Purchase Order # / Supplier Invoice #</th>
              <th className="px-4 py-3 font-medium">Items</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading receiving records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/receiving/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/receiving/${record.id}/`}>{record.receiving_number}</RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Created by {record.created_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-semibold text-white">
                      {record.supplier_name ? <EntityLink href={record.supplier ? `/suppliers/${record.supplier}/` : null}>{record.supplier_name}</EntityLink> : "Manual source"}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {record.supplier_name ? "Supplier receiving" : "Direct stock entry"}
                    </p>
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.received_date)}</td>
                  <td className="px-4 py-4 font-mono text-xs text-zinc-400">
                    {record.po_number ? <p>Purchase Order #: {record.po_number}</p> : null}
                    {record.supplier_invoice_number ? <p className="mt-1 text-zinc-500">Supplier Invoice #: {record.supplier_invoice_number}</p> : null}
                    {!record.po_number && !record.supplier_invoice_number ? <p>-</p> : null}
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_quantity || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <Status {...receivingStatus(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No receiving records yet."
                    description="Use Receive Stock to create the first operational receiving record."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReceivingRecordDetailPage({ data }) {
  const receivingId = (data.currentPath || window.location.pathname).match(/\/operations\/receiving\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionMessage, setCorrectionMessage] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    supplier: "",
    receivedDate: "",
    poNumber: "",
    supplierInvoiceNumber: "",
    notes: "",
    items: []
  });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();

  const isCancelled = record?.status === "cancelled" || record?.isactive === false;
  const canEditReceiving = Boolean(data.permissions?.canEditReceiving);
  const canCancelReceiving = Boolean(data.permissions?.canCancelReceiving);

  useEffect(() => {
    const controller = new AbortController();

    async function loadReceivingRecord() {
      setLoading(true);
      setError("");
      setNotFound(false);
      try {
        const endpoint = data.api.receivingRecordDetail.replace("{id}", receivingId);
        const [response, suppliersResponse] = await Promise.all([
          fetch(endpoint, { signal: controller.signal }),
          fetch(data.api.suppliers, { signal: controller.signal })
        ]);

        if (response.status === 404) {
          setNotFound(true);
          setRecord(null);
          return;
        }
        if (!response.ok) {
          throw new Error("Could not load receiving record.");
        }

        setRecord(await response.json());
        setSuppliers(suppliersResponse.ok ? await suppliersResponse.json() : []);
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadReceivingRecord();
    return () => controller.abort();
  }, [data.api.receivingRecordDetail, data.api.suppliers, receivingId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      supplier: record.supplier ? String(record.supplier) : "",
      receivedDate: record.received_date || "",
      poNumber: record.po_number || "",
      supplierInvoiceNumber: record.supplier_invoice_number || "",
      notes: record.notes || "",
      items: (record.items || []).map((item) => ({
        id: item.id,
        cost: item.cost || "0.00",
        notes: item.notes || ""
      }))
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  function updateCorrectionItem(itemId, field, value) {
    setCorrectionForm((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.id === itemId ? { ...item, [field]: value } : item
      )
    }));
  }

  async function saveCorrection() {
    if (!canEditReceiving) return;
    setSavingCorrection(true);
    setCorrectionError("");
    setCorrectionMessage("");
    try {
      const endpoint = data.api.receivingRecordDetail.replace("{id}", receivingId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          supplier: correctionForm.supplier || null,
          received_date: correctionForm.receivedDate,
          po_number: correctionForm.poNumber,
          supplier_invoice_number: correctionForm.supplierInvoiceNumber,
          notes: correctionForm.notes,
          items: correctionForm.items.map((item) => ({
            id: item.id,
            cost: item.cost || "0.00",
            notes: item.notes || ""
          }))
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update receiving record.");
      }
      setEditing(false);
      setCorrectionMessage("Receiving details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function cancelReceivingRecord() {
    if (!canCancelReceiving) return;
    setCancelling(true);
    setCorrectionMessage("");
    try {
      if (!cancelReason.trim()) {
        throw new Error("Enter a cancellation reason.");
      }
      const endpoint = data.api.receivingRecordDetail.replace("{id}", receivingId).replace(/\/$/, "/cancel/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ cancel_reason: cancelReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not cancel receiving record.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setCorrectionMessage("Receiving record cancelled. Linked available stock units were made inactive.");
      setReloadKey((current) => current + 1);
    } catch (cancelSaveError) {
      showError(cancelSaveError.message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.receivingRecords} className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            <ChevronRight className="h-4 w-4 rotate-180" />
            Back to Receiving Records
          </a>
          <h1 className="mt-3 bim-page-title">Receiving Record</h1>
          <p className="bim-page-description">Operational stock-entry detail.</p>
        </div>
        {record ? (
          <div className="flex flex-wrap items-center gap-3">
            <Status status={isCancelled ? "Cancelled" : "Recorded"} statusClass={isCancelled ? "inactive" : "received"} />
            <PrintNoteButton data={data} type="receiving" id={receivingId} record={record} />
            {!isCancelled && (canEditReceiving || canCancelReceiving) ? (
              <>
                {canEditReceiving ? (
                  <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                    <Edit3 className="h-4 w-4" />
                    Edit Details
                  </Button>
                ) : null}
                {canCancelReceiving ? (
                  <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                    <RotateCcw className="h-4 w-4" />
                    Cancel Record
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
      </header>

      {correctionMessage ? (
        <section className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/50%)] bg-green-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {correctionMessage}
        </section>
      ) : null}

      {loading ? (
        <section className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-sm text-zinc-500">
          Loading receiving record...
        </section>
      ) : error ? (
        <section className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-sm font-semibold text-[var(--tone-red-text)]">
          {error}
        </section>
      ) : notFound ? (
        <EmptyState
          className="rounded-lg border border-nexus-line bg-nexus-panel"
          title="Receiving record not found."
          description="The record may have been removed or you may not have access."
        />
      ) : record ? (
        <>
        {editing && canEditReceiving ? (
          <ReceivingCorrectionPanel
            form={correctionForm}
            suppliers={suppliers}
            items={record.items || []}
            saving={savingCorrection}
            error={correctionError}
            onFieldChange={updateCorrectionField}
            onItemChange={updateCorrectionItem}
            onCancel={() => {
              setEditing(false);
              setCorrectionError("");
            }}
            onSave={saveCorrection}
          />
        ) : null}

        {cancelOpen && canCancelReceiving ? (
          <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div>
                <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel receiving record</h2>
                <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
                  Cancellation is only allowed while linked stock units are still available and unused. Wrong product, quantity, or serial entries should be cancelled and recreated when safe.
                </p>
              </div>
              <Button type="button" variant="ghost" onClick={() => setCancelOpen(false)}>
                <X className="h-4 w-4" />
                Close
              </Button>
            </div>
            <div className="mt-4">
              <Field label="Cancellation reason" required>
                <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Explain the receiving mistake" />
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button type="button" variant="danger" loading={cancelling} onClick={cancelReceivingRecord}>
                <RotateCcw className="h-4 w-4" />
                Confirm Cancel
              </Button>
              <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
                Keep Record
              </Button>
            </div>
          </section>
        ) : null}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-5">
            <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <p className="bim-section-title">Receiving Number</p>
                  <h2 className="mt-2 font-mono text-2xl font-bold text-[var(--bim-orange-text)]">{record.receiving_number}</h2>
                </div>
                <div className="grid gap-3 text-sm md:min-w-48 md:text-right">
                  <div>
                    <p className="bim-helper-text">Received Date</p>
                    <p className="mt-1 text-zinc-300">{formatDate(record.received_date)}</p>
                  </div>
                  <div>
                    <p className="bim-helper-text">Purchase Order #</p>
                    <p className="mt-1 font-mono text-xs text-zinc-300">{record.po_number || "No purchase order"}</p>
                  </div>
                </div>
              </div>

              <dl className="mt-5 grid gap-4 md:grid-cols-2">
                <DetailRow label="Source" value={record.supplier_name ? <EntityLink href={record.supplier ? `/suppliers/${record.supplier}/` : null}>{record.supplier_name}</EntityLink> : "Manual source"} strong />
                <DetailRow label="Received Date" value={formatDate(record.received_date)} />
                <DetailRow label="Purchase Order #" value={record.po_number || "-"} />
                <DetailRow label="Supplier Invoice #" value={record.supplier_invoice_number || "-"} />
                <ClientRequestLinksRow requests={record.client_requests} />
                <DetailRow label="Created By" value={record.created_by_name || "-"} />
                <DetailRow label="Total Quantity" value={formatCount(record.total_quantity || 0)} highlight />
                <DetailRow label="Status" value={isCancelled ? "Cancelled" : "Recorded"} />
              </dl>

              {record.notes ? (
                <div className="mt-5 rounded-lg border border-nexus-line bg-nexus-panel2 p-4">
                  <p className="bim-helper-text">Notes</p>
                  <p className="mt-2 text-sm text-zinc-300">{record.notes}</p>
                </div>
              ) : null}
            </section>

            <ReceivingItemsTable items={record.items || []} />
          </div>

          <aside className="rounded-lg border border-nexus-line bg-nexus-panel p-4 xl:sticky xl:top-5 xl:self-start">
            <h2 className="bim-section-title">Activity</h2>
            <div className="mt-4 space-y-3 text-sm">
              <DetailRow label="Record Status" value={isCancelled ? "Cancelled" : "Recorded"} highlight />
              <DetailRow label="Created" value={formatDate(record.crdate)} />
              <DetailRow label="Item Lines" value={formatCount(record.items?.length || 0)} />
              <DetailRow
                label="Reference Cost"
                value={formatCurrency(
                  (record.items || []).reduce(
                    (total, item) => total + (Number(item.quantity) || 0) * (Number(item.cost) || 0),
                    0
                  )
                )}
              />
              {isCancelled ? (
                <>
                  <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} />
                  <DetailRow label="Reason" value={record.cancel_reason || "-"} />
                </>
              ) : null}
            </div>
          </aside>
        </div>
        </>
      ) : null}
      <SignatureSection data={data} type="receiving" id={receivingId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="receiving" id={receivingId} refreshKey={reloadKey} />
    </Shell>
  );
}

function ReceivingCorrectionPanel({
  form,
  suppliers,
  items,
  saving,
  error,
  onFieldChange,
  onItemChange,
  onCancel,
  onSave
}) {
  return (
    <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit receiving details</h2>
          <p className="bim-page-description">
            Safe edits are limited to supplier, purchase order #, supplier invoice #, date, notes, line cost, and line notes. For wrong product, quantity, or serial, cancel and recreate the record when the linked units are still unused.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Field label="Supplier">
          <SelectInput
            value={form.supplier}
            onChange={(value) => onFieldChange("supplier", value)}
            options={suppliers.map((supplier) => [supplier.id, supplier.name])}
            placeholder="Manual source"
          />
        </Field>
        <Field label="Received Date">
          <DateInput value={form.receivedDate} onChange={(value) => onFieldChange("receivedDate", value)} />
        </Field>
        <Field label="Purchase Order #">
          <TextInput value={form.poNumber} onChange={(value) => onFieldChange("poNumber", value)} placeholder="Purchase order #" />
        </Field>
        <Field label="Supplier Invoice #">
          <TextInput value={form.supplierInvoiceNumber} onChange={(value) => onFieldChange("supplierInvoiceNumber", value)} placeholder="Supplier invoice #" />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} placeholder="Receiving notes" />
        </Field>
      </div>

      {items.length ? (
        <div className="mt-5 overflow-hidden rounded-lg border border-nexus-line">
          <div className="grid gap-3 bg-zinc-800/80 px-4 py-3 bim-label md:grid-cols-[minmax(0,1fr)_130px_minmax(0,1fr)]">
            <span>Line</span>
            <span>Cost</span>
            <span>Notes</span>
          </div>
          {groupGenericItems(items).map((group) => {
            const item = group.item;
            const formItem = form.items.find((entry) => entry.id === item.id) || {};
            const editAll = (field, value) => group.items.forEach((member) => onItemChange(member.id, field, value));
            return (
              <div key={group.key} className="grid gap-3 border-t border-nexus-line p-4 md:grid-cols-[minmax(0,1fr)_130px_minmax(0,1fr)]">
                <div>
                  <p className="font-semibold text-white">{item.product_name}</p>
                  <p className="mt-1 font-mono text-xs text-zinc-500"><ItemSerialText entry={group} fallback="No serial" /></p>
                </div>
                <TextInput value={formItem.cost || "0.00"} onChange={(value) => editAll("cost", value)} />
                <TextInput value={formItem.notes || ""} onChange={(value) => editAll("notes", value)} placeholder="Line notes" />
              </div>
            );
          })}
        </div>
      ) : null}

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function ReceivingItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Received Items" badge={formatCount(items.length)} />
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Quantity</th>
              <th className="px-4 py-3 font-medium">Serial / Unit</th>
              <th className="px-4 py-3 font-medium">Reference Cost</th>
              <th className="px-4 py-3 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody>
            {items.length ? (
              groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line">
                  <td className="px-4 py-4">
                    <p className="font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></p>
                    <p className="mt-1 font-mono text-xs text-zinc-500">{item.product_sku || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-bold text-white">
                    {formatCount(entry.items.reduce((total, member) => total + (member.quantity || 0), 0))}
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {entry.generic
                        ? `${formatCount(entry.count)} units linked`
                        : item.product_unit ? `Unit #${item.product_unit}` : "No unit link"}
                    </p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="text-xs text-zinc-300">{formatCurrency(item.cost)}</p>
                    <p className="mt-1 text-xs text-zinc-500">Reference cost only</p>
                  </td>
                  <td className="px-4 py-4 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="5">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No item lines on this record."
                    description="This receiving record has no active item rows."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReservationRecordsPage({ data }) {
  const canCreateReservation = Boolean(data.permissions?.canCreateReservation);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadReservations() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.reservations}?${params.toString()}`
          : data.api.reservations;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load reservation records.");
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadReservations();
    return () => controller.abort();
  }, [data.api.reservations, query]);

  const activeCount = records.filter((record) => record.status === "active").length;
  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const latestRecord = records[0];
  const reservationKpis = [
    {
      label: "Reservations",
      value: formatCount(records.length),
      detail: "operational hold records",
      icon: "clock-3",
      tone: "warning"
    },
    {
      label: "Active Holds",
      value: formatCount(activeCount),
      detail: "not yet released",
      icon: "box",
      tone: "orange"
    },
    {
      label: "Reserved Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Latest Reservation",
      value: latestRecord ? formatDate(latestRecord.reserved_at) : "-",
      detail: latestRecord?.reservation_number || "no reservations yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Reservation Records</h1>
          <p className="bim-page-description">Hold available stock for upcoming work without delivering it.</p>
        </div>
        {canCreateReservation ? (
          <Button as="a" href={data.routes.createReservation} variant="primary">
            <Plus className="h-4 w-4" />
            Create Reservation
          </Button>
        ) : null}
      </header>

      <KpiGrid items={reservationKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search reservation number, reserved for, reason, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <ReservationRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

// An assignment that is pending work: active with an expected return date. One
// with no date is permanent; it only shows as Assigned on units and products.
function isTemporaryAssignment(record) {
  return record.status === "active" && Boolean(record.expected_return_date);
}

// Everything on the Command Center "Pending Actions" card, in one place: the
// active reservations, temporary assignments and repairs, newest work that needs
// attention first (overdue assignments, repairs with no supplier).
function PendingActionsPage({ data }) {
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

function ReservationRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Reservation</th>
              <th className="px-4 py-3 font-medium">Reserved For</th>
              <th className="px-4 py-3 font-medium">Reserved Date</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading reservation records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/reservations/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/reservations/${record.id}/`}>
                      {record.reservation_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Reserved by {record.reserved_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-white">
                    <PartyLink party={record.reserved_for_party} />
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.reserved_at)}</td>
                  <td className="px-4 py-4 text-zinc-300">{record.reason || "-"}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <Status status={reservationStatusLabel(record)} statusClass={reservationStatusClass(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No reservation records yet."
                    description="Create Reservation will hold available stock without delivering it."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReservationRecordDetailPage({ data }) {
  const reservationId = (data.currentPath || window.location.pathname).match(/\/operations\/reservations\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [releaseReason, setReleaseReason] = useState("");
  const [releasing, setReleasing] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    reservedForType: "client",
    reservedForValue: "",
    reason: "",
    notes: ""
  });
  const { showError } = useToast();
  const canReleaseReservation = Boolean(data.permissions?.canReleaseReservation);
  const canEditReservation = Boolean(data.permissions?.canEditReservation);
  const canCreateDelivery = Boolean(data.permissions?.canCreateDelivery);
  const partyLookups = usePartyLookups(data, {
    clients: true,
    suppliers: true,
    internalParties: true,
    enabled: editing
  });

  useEffect(() => {
    const controller = new AbortController();

    async function loadReservation() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.reservationDetail.replace("{id}", reservationId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Reservation record was not found." : "Could not load reservation record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadReservation();
    return () => controller.abort();
  }, [data.api.reservationDetail, reservationId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      reservedForType: record.reserved_for_type || "client",
      reservedForValue: String(
        record.reserved_for_client || record.reserved_for_supplier || record.reserved_for_internal || ""
      ),
      reason: record.reason || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveReservationCorrection() {
    if (!canEditReservation) return;
    setSavingCorrection(true);
    setCorrectionError("");
    try {
      const endpoint = data.api.reservationDetail.replace("{id}", reservationId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...reservedForPayload(
            correctionForm.reservedForType,
            correctionForm.reservedForValue,
            partyLookups
          ),
          reason: correctionForm.reason,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update reservation record.");
      }
      setEditing(false);
      setMessage("Reservation details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function releaseReservation() {
    if (!canReleaseReservation) return;
    setReleasing(true);
    setMessage("");
    try {
      if (!releaseReason.trim()) {
        throw new Error("Enter a release reason.");
      }
      const endpoint = data.api.reservationDetail.replace("{id}", reservationId).replace(/\/$/, "/release/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ release_reason: releaseReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not release reservation.");
      }
      setReleaseReason("");
      setMessage("Reservation released. Linked reserved units were moved back to available stock.");
      setReloadKey((current) => current + 1);
    } catch (releaseSaveError) {
      showError(releaseSaveError.message);
    } finally {
      setReleasing(false);
    }
  }

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading reservation record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Reservation record was not found."}
        </div>
      </Shell>
    );
  }

  const isActive = record.status === "active";
  const canDeliverReservation = canCreateDelivery && isActive && record.reserved_for_type === "client";
  // Staff items are assigned, never delivered. Assigning also releases the hold,
  // so it needs both sets of permissions.
  const canAssignReservation =
    Boolean(data.permissions?.canCreateIssue) && canReleaseReservation && isActive && record.reserved_for_type === "internal";
  const nextStep = {
    client: {
      description: "Deliver reserved stock to the client directly, or release it back to available stock.",
      releaseHint: " To sell them to the client, use Create Delivery instead."
    },
    internal: {
      description: "Assign reserved stock to the employee, or release it back to available stock.",
      releaseHint: " To hand them to the employee, use Assign instead."
    }
  }[record.reserved_for_type] || {
    description: "Release reserved stock back to available stock when the hold is no longer needed.",
    releaseHint: ""
  };

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/reservations/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to reservations
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.reservation_number}</h1>
            <Status status={reservationStatusLabel(record)} statusClass={reservationStatusClass(record)} />
          </div>
          <p className="bim-page-description">{nextStep.description}</p>
        </div>
        {isActive && (canEditReservation || canDeliverReservation || canAssignReservation) ? (
          <div className="flex flex-wrap items-center gap-3">
            {canDeliverReservation ? (
              <Button as="a" href={`/operations/deliveries/new/?reservation=${record.id}`} variant="outline">
                <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                Create Delivery
              </Button>
            ) : null}
            {canAssignReservation ? (
              <Button as="a" href={`/operations/issues/new/?reservation=${record.id}`} variant="outline">
                <Icon name={workflowMeta.create_issue.icon} className="h-4 w-4" />
                Assign
              </Button>
            ) : null}
            {canEditReservation ? (
              <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {editing && canEditReservation ? (
            <ReservationCorrectionPanel
              form={correctionForm}
              lookups={partyLookups}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveReservationCorrection}
            />
          ) : null}

          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Reservation Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Reserved Date" value={formatDate(record.reserved_at)} />
              <DetailRow label="Reserved For" value={<PartyLink party={record.reserved_for_party} />} />
              <DetailRow label="Reason" value={record.reason || "-"} />
              <ClientRequestLinksRow requests={record.client_requests} />
              <DetailRow label="Reserved By" value={record.reserved_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
              {record.released_at ? <DetailRow label="Released Date" value={formatDate(record.released_at)} /> : null}
              {record.release_reason ? <DetailRow label="Release Reason" value={record.release_reason} /> : null}
              {record.delivery ? (
                <DetailRow
                  label="Delivery"
                  value={
                    <a href={`/operations/deliveries/${record.delivery.id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                      {record.delivery.delivery_number}
                    </a>
                  }
                />
              ) : null}
              {record.assignment ? (
                <DetailRow
                  label="Assignment"
                  value={
                    <a href={`/operations/issues/${record.assignment.id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                      {record.assignment.issue_number}
                    </a>
                  }
                />
              ) : null}
            </dl>
          </section>

          <ReservationItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Reservation Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.reservation_number} />
              <DetailRow label="Status" value={reservationStatusLabel(record)} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>

          {canReleaseReservation ? (
          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
            <h2 className="bim-section-title">Release Reservation</h2>
            <p className="mt-3 text-sm text-zinc-500">
              Release only when this hold is no longer needed. Units return to available stock.{nextStep.releaseHint}
            </p>
            <div className="mt-4">
              <Field label="Release Reason" required>
                <TextInput
                  value={releaseReason}
                  onChange={setReleaseReason}
                  placeholder="Why is this reservation being released?"
                  disabled={!isActive}
                />
              </Field>
            </div>
            <Button type="button" onClick={releaseReservation} disabled={!isActive || releasing} className="mt-4 w-full" variant="primary">
              <RotateCcw className="h-4 w-4" />
              {releasing ? "Releasing..." : "Release Reservation"}
            </Button>
          </section>
          ) : null}
        </aside>
      </div>
      <RecordHistory data={data} type="reservation" id={reservationId} refreshKey={reloadKey} />
    </Shell>
  );
}

function ReservationCorrectionPanel({ form, lookups, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit reservation details</h2>
          <p className="bim-page-description">
            Safe edits are limited to who it is reserved for, reason, and notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <ReservedForPicker
          type={form.reservedForType}
          onTypeChange={(value) => onFieldChange("reservedForType", value)}
          value={form.reservedForValue}
          onValueChange={(value) => onFieldChange("reservedForValue", value)}
          clients={lookups.clients}
          suppliers={lookups.suppliers}
          internalParties={lookups.internalParties}
          setInternalParties={lookups.setInternalParties}
          setClients={lookups.setClients}
          setSuppliers={lookups.setSuppliers}
        />
        <Field label="Reason">
          <TextInput value={form.reason} onChange={(value) => onFieldChange("reason", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function ReservationItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Reserved Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Unit ID</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No reserved units are linked to this record.
        </p>
      )}
    </section>
  );
}

function CreateReservationPage({ data }) {
  const [form, setForm] = useState({
    reservedForType: "client",
    reservedForValue: "",
    reason: "",
    notes: ""
  });
  const partyLookups = usePartyLookups(data, { clients: true, suppliers: true, internalParties: true });
  const [units, setUnits] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const response = await fetch(`${data.api.productUnits}?status=available`, {
        signal: controller.signal
      });
      setUnits(response.ok ? await response.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load available stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.productUnits]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveReservation() {
    setSaving(true);
    try {
      if (!form.reservedForValue || !selectedUnits.length) {
        throw new Error("Who the stock is reserved for and at least one available stock unit are required.");
      }

      const response = await fetch(data.api.reservations, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...reservedForPayload(form.reservedForType, form.reservedForValue, partyLookups),
          reason: form.reason,
          notes: form.notes,
          unit_ids: selectedUnits.map((unit) => unit.id)
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create reservation.");
      }

      const created = await response.json();
      showSuccess("Reservation created.");
      navigateAfterDelay(created.id ? `/operations/reservations/${created.id}/` : data.routes.reservationRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Create Reservation</h1>
              <p className="bim-page-description">Hold available stock without delivering it.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/reservations/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveReservation} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="clock-3" className="h-4 w-4" />
                Save Reservation
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="clock-3" title="Reservation Information" subtitle="Operational hold details for selected stock units.">
              <div className="grid gap-5">
                <ReservedForPicker
                  type={form.reservedForType}
                  onTypeChange={(value) => updateField("reservedForType", value)}
                  value={form.reservedForValue}
                  onValueChange={(value) => updateField("reservedForValue", value)}
                  clients={partyLookups.clients}
                  suppliers={partyLookups.suppliers}
                  internalParties={partyLookups.internalParties}
                  setInternalParties={partyLookups.setInternalParties}
                  setClients={partyLookups.setClients}
                  setSuppliers={partyLookups.setSuppliers}
                />
                <Field label="Reason">
                  <TextInput value={form.reason} onChange={(value) => updateField("reason", value)} placeholder="Why this stock is being held" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Available Units" subtitle="Only active available units can be reserved.">
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search product, SKU, barcode, or serial..."
              />
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit, available) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">
                          {unit.product_name}
                          <AvailableCount available={available} className="ml-2" />
                        </span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No units selected for reservation yet." />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Reservation Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow
                label="Reserved For"
                value={reservedForSummary(form.reservedForType, form.reservedForValue, partyLookups) || "-"}
              />
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

// Scanning a label in a unit picker: a code that is exactly one offered unit's
// serial number adds that unit straight away; anything else (a product barcode, a
// partial serial) just fills the search so the matching units are listed.
function findUnitBySerial(units, code) {
  const wanted = code.trim().toLowerCase();
  const matches = units.filter(
    (unit) => !unit.blocked_reason && String(unit.serial_number || "").trim().toLowerCase() === wanted
  );
  return matches.length === 1 ? matches[0] : null;
}

// Generic (no-serial) units. A unit received without a typed serial carries an
// auto-made one and `serial_is_generated: true`. The unit pickers offer such
// units per product as one quantity row instead of one row per unit, and record
// pages show them as one line with a count. Real serials stay one row each.
// Submitted payloads are unchanged: a quantity is resolved to unit ids here.
const SERIAL_TYPE_LABELS = { generated: "Generated", real: "Real" };

function serialTypeLabel(unit) {
  return unit?.serial_is_generated ? SERIAL_TYPE_LABELS.generated : SERIAL_TYPE_LABELS.real;
}

// Generic units merge per product + status (+ client, for Client Return).
function genericGroupKey(unit) {
  return `${unit.product}:${unit.status || ""}:${unit.status_label || ""}:${unit.client?.id ?? ""}`;
}

// Oldest first: receiving/entry date (undated last), then id. A unit carrying a
// `rank` (Client Return: oldest delivery first, decided by the server) uses that.
function oldestGenericUnits(units, count) {
  return [...units]
    .sort((left, right) => {
      if (left.rank != null && right.rank != null) return left.rank - right.rank;
      const a = left.purchase_date || "9999-12-31";
      const b = right.purchase_date || "9999-12-31";
      return a < b ? -1 : a > b ? 1 : left.id - right.id;
    })
    .slice(0, Math.max(0, count));
}

// Rows for a picker's search results: real units one row each (as before),
// generic units of one product merged into one row. The row cap applies after
// merging. A generic unit is found by product fields, never by its made-up serial.
function buildUnitPickerRows(units, selectedIds, query, { limit = 8, requireQuery = true, groupGeneric = true } = {}) {
  const needle = query.trim().toLowerCase();
  const rows = [];
  const generic = new Map();
  // Each product's available count, shown beside its name on a real-serial row
  // (a generic row already shows its own count).
  const availableByProduct = new Map();
  for (const unit of units) {
    if (unit.status !== "available") continue;
    availableByProduct.set(unit.product, (availableByProduct.get(unit.product) || 0) + 1);
  }
  for (const unit of units) {
    if (selectedIds.has(unit.id)) continue;
    const isGeneric = groupGeneric && Boolean(unit.serial_is_generated);
    if (requireQuery) {
      if (!needle) continue;
      const fields = `${unit.product_name} ${unit.product_sku} ${unit.product_barcode || ""} ${unit.group_name || ""}`;
      const text = isGeneric ? fields : `${fields} ${unit.serial_number}`;
      if (!text.toLowerCase().includes(needle)) continue;
    }
    if (!isGeneric) {
      rows.push({ kind: "unit", key: `unit-${unit.id}`, unit, available: availableByProduct.get(unit.product) || 0 });
      continue;
    }
    const key = genericGroupKey(unit);
    let row = generic.get(key);
    if (!row) {
      row = {
        kind: "generic",
        key,
        product_name: unit.product_name,
        product_sku: unit.product_sku,
        status: unit.status,
        status_label: unit.status_label,
        client: unit.client || null,
        countLabel: unit.countLabel,
        units: []
      };
      generic.set(key, row);
      rows.push(row);
    }
    row.units.push(unit);
  }
  return rows.slice(0, limit);
}

function genericCountLabel(row) {
  if (row.countLabel) return row.countLabel;
  if (row.status === "available" || !row.status) return "available";
  if (row.status === "repair") return "in repair";
  return String(row.status_label || row.status).toLowerCase();
}

// One search-result row for a product's generic units: "N available" and a
// quantity to add. Adds the oldest units first.
function GenericUnitRow({ row, onAdd }) {
  const [quantity, setQuantity] = useState("1");
  const available = row.units.length;
  const wanted = Math.min(Math.max(parseInt(quantity, 10) || 1, 1), available);

  function add() {
    onAdd(oldestGenericUnits(row.units, wanted));
    setQuantity("1");
  }

  return (
    <div className="flex items-center justify-between gap-3 border-b border-nexus-line px-4 py-3 last:border-b-0">
      <span className="min-w-0">
        <span className="block text-sm font-bold text-white">{row.product_name}</span>
        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{row.product_sku}</span>
        <span className="mt-1 block text-xs text-zinc-500">
          No serial &middot; {formatCount(available)} {genericCountLabel(row)}
          {row.client ? ` · ${row.client.name}` : ""}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <input
          type="number"
          min="1"
          max={available}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
          aria-label={`Quantity of ${row.product_name}`}
          className="h-9 w-20 rounded-md border border-nexus-line bg-black px-2 text-sm text-zinc-200 outline-none"
        />
        <button
          type="button"
          onClick={add}
          className="inline-flex h-9 items-center gap-1 rounded-md bg-nexus-orange px-3 text-sm font-semibold text-black"
        >
          <Plus className="h-4 w-4" />
          Add
        </button>
      </span>
    </div>
  );
}

// The picker's result list. `renderUnit(unit, available)` draws a real-serial
// unit, with its product's available count; generic rows are drawn here.
function UnitPickerResults({ rows, renderUnit, onAddGeneric, className }) {
  if (!rows.length) return null;
  return (
    <div className={className}>
      {rows.map((row) =>
        row.kind === "generic" ? (
          <GenericUnitRow key={row.key} row={row} onAdd={onAddGeneric} />
        ) : (
          renderUnit(row.unit, row.available)
        )
      )}
    </div>
  );
}

// Selected units for display: real units one entry each, generic units of one
// product merged into one entry.
function groupSelectedUnits(units) {
  const entries = [];
  const byKey = new Map();
  for (const unit of units) {
    if (!unit.serial_is_generated) {
      entries.push({ key: `unit-${unit.id}`, units: [unit], generic: false });
      continue;
    }
    const key = `generic-${genericGroupKey(unit)}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = { key, units: [], generic: true };
      byKey.set(key, entry);
      entries.push(entry);
    }
    entry.units.push(unit);
  }
  return entries;
}

// Record-page item lines: generic items of one product that look identical
// (same status, active flag, notes, price/cost, delivery) merge into one line
// with a count; real serials stay one line each.
function groupGenericItems(items) {
  const entries = [];
  const byKey = new Map();
  for (const item of items) {
    if (!item.serial_is_generated) {
      entries.push({ key: `item-${item.id}`, item, items: [item], count: 1, generic: false });
      continue;
    }
    const key = JSON.stringify([
      item.product,
      item.product_unit_status ?? "",
      item.isactive,
      item.notes ?? "",
      item.resolution_notes ?? "",
      item.sale_price ?? "",
      item.cost ?? "",
      item.delivery ?? ""
    ]);
    let entry = byKey.get(key);
    if (!entry) {
      entry = { key: `generic-${key}`, item, items: [], count: 0, generic: true };
      byKey.set(key, entry);
      entries.push(entry);
    }
    entry.items.push(item);
    entry.count += 1;
  }
  return entries;
}

// Serial cell for a record-page line: the serial, or "No serial" and the count
// for a merged generic line.
function ItemSerialText({ entry, fallback = "-" }) {
  if (entry.generic) {
    return (
      <>
        <span className="text-zinc-300">No serial</span>
        <span className="ml-2 text-zinc-500">{formatCount(entry.count)} {entry.count === 1 ? "unit" : "units"}</span>
      </>
    );
  }
  const serial = entry.item.serial_number || entry.item.product_unit_serial_number;
  if (!serial) return <>{fallback}</>;
  return entry.item.product ? (
    <a href={unitProductHref({ product: entry.item.product, serial_number: serial })} className="text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
      {serial}
    </a>
  ) : (
    <>{serial}</>
  );
}

function SelectedUnitsTable({ units, onRemove, emptyText }) {
  const entries = groupSelectedUnits(units);
  return (
    <div className="mt-4 overflow-hidden rounded-lg border border-dashed border-nexus-line bg-black/30">
      {entries.length ? (
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">SKU</th>
              <th className="px-4 py-3 font-medium">Serial</th>
              <th className="px-4 py-3 font-medium">Status</th>
              {onRemove ? <th className="px-4 py-3 font-medium">Remove</th> : null}
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const unit = entry.units[0];
              return (
                <tr key={entry.key} className="border-t border-nexus-line">
                  <td className="px-4 py-3 font-semibold text-white">{unit.product_name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{unit.product_sku || "-"}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300">
                    {entry.generic ? (
                      <>
                        No serial
                        <span className="ml-2 font-sans text-zinc-500">
                          {formatCount(entry.units.length)} {entry.units.length === 1 ? "unit" : "units"}
                        </span>
                      </>
                    ) : (
                      unit.serial_number
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Status status={unit.status_label || unit.status} statusClass={unit.status} />
                  </td>
                  {onRemove ? (
                    <td className="px-4 py-3">
                      <button
                        onClick={() => entry.units.forEach((member) => onRemove(member.id))}
                        type="button"
                        className="text-zinc-500 hover:text-nexus-red"
                        aria-label={entry.generic ? `Remove ${unit.product_name} (no serial)` : `Remove ${unit.serial_number}`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className="grid min-h-32 place-items-center text-center text-sm text-zinc-600">
          {emptyText}
        </div>
      )}
    </div>
  );
}

function IssueRecordsPage({ data }) {
  const canCreateIssue = Boolean(data.permissions?.canCreateIssue);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadIssues() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.issues}?${params.toString()}`
          : data.api.issues;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load assignment records.");
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadIssues();
    return () => controller.abort();
  }, [data.api.issues, query]);

  const temporaryCount = records.filter(isTemporaryAssignment).length;
  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const latestRecord = records[0];
  const issueKpis = [
    {
      label: "Assignments",
      value: formatCount(records.length),
      detail: "assignment records",
      icon: "user-check",
      tone: "indigo"
    },
    {
      label: "Temporary Assignments",
      value: formatCount(temporaryCount),
      detail: "dated, not yet returned",
      icon: "box",
      tone: "warning"
    },
    {
      label: "Assigned Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Latest Assignment",
      value: latestRecord ? formatDate(latestRecord.issue_date) : "-",
      detail: latestRecord?.issue_number || "no assignments yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Assignments</h1>
          <p className="bim-page-description">Stock assigned to employees. Assignments with an expected return date are temporary.</p>
        </div>
        {canCreateIssue ? (
          <Button as="a" href={data.routes.createIssue} variant="primary">
            <Plus className="h-4 w-4" />
            Create Assignment
          </Button>
        ) : null}
      </header>

      <KpiGrid items={issueKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search assignment number, assigned to, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <IssueRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function IssueRecordsTable({
  records,
  loading,
  error,
  emptyTitle = "No assignment records yet.",
  emptyDescription = "Create Assignment will assign available stock to an employee without delivering it."
}) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Assignment</th>
              <th className="px-4 py-3 font-medium">Assigned To</th>
              <th className="px-4 py-3 font-medium">Assignment Date</th>
              <th className="px-4 py-3 font-medium">Expected Return</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading assignment records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/issues/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/issues/${record.id}/`}>
                      {record.issue_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Assigned by {record.issued_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-white">
                    <PartyLink party={record.assigned_to_party} />
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.issue_date)}</td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.expected_return_date)}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Status status={issueStatusLabel(record)} statusClass={record.status} />
                      {record.is_overdue ? <Status status="Overdue" statusClass="overdue" /> : null}
                    </div>
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title={emptyTitle}
                    description={emptyDescription}
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function IssueRecordDetailPage({ data }) {
  const issueId = (data.currentPath || window.location.pathname).match(/\/operations\/issues\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [returnReason, setReturnReason] = useState("");
  const [returning, setReturning] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    assignedToValue: "",
    reason: "",
    issueDate: "",
    expectedReturnDate: "",
    notes: ""
  });
  const { showError } = useToast();
  const canReturnIssue = Boolean(data.permissions?.canReturnIssue);
  const canEditIssue = Boolean(data.permissions?.canEditIssue);
  const partyLookups = usePartyLookups(data, { internalParties: true, enabled: editing });

  useEffect(() => {
    const controller = new AbortController();

    async function loadIssue() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.issueDetail.replace("{id}", issueId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Assignment record was not found." : "Could not load assignment record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadIssue();
    return () => controller.abort();
  }, [data.api.issueDetail, issueId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      assignedToValue: String(record.assigned_to || ""),
      reason: record.reason || "",
      issueDate: record.issue_date || "",
      expectedReturnDate: record.expected_return_date || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveIssueCorrection() {
    if (!canEditIssue) return;
    setSavingCorrection(true);
    setCorrectionError("");
    try {
      const endpoint = data.api.issueDetail.replace("{id}", issueId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...internalPartyPayload(correctionForm.assignedToValue, partyLookups.internalParties, {
            idKey: "assigned_to",
            nameKey: "assigned_to_name_input",
            kindKey: "assigned_to_kind_input"
          }),
          reason: correctionForm.reason,
          issue_date: correctionForm.issueDate,
          expected_return_date: correctionForm.expectedReturnDate || null,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update assignment record.");
      }
      setEditing(false);
      setMessage("Assignment details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function returnIssue() {
    if (!canReturnIssue) return;
    setReturning(true);
    setMessage("");
    try {
      if (!returnReason.trim()) {
        throw new Error("Enter a return reason.");
      }
      const endpoint = data.api.issueDetail.replace("{id}", issueId).replace(/\/$/, "/return/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ return_reason: returnReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not return assignment.");
      }
      setReturnReason("");
      setMessage("Assignment returned. Linked units were moved back to available stock.");
      setReloadKey((current) => current + 1);
    } catch (returnSaveError) {
      showError(returnSaveError.message);
    } finally {
      setReturning(false);
    }
  }

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading assignment record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Assignment record was not found."}
        </div>
      </Shell>
    );
  }

  const isActive = record.status === "active";

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/issues/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to assignments
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.issue_number}</h1>
            <Status status={issueStatusLabel(record)} statusClass={record.status} />
            {record.is_overdue ? <Status status="Overdue" statusClass="overdue" /> : null}
          </div>
          <p className="bim-page-description">Assigned units must be returned before delivery.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PrintNoteButton data={data} type="issue" id={issueId} record={record} />
          {isActive && canEditIssue ? (
            <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
              <Edit3 className="h-4 w-4" />
              Edit Details
            </Button>
          ) : null}
        </div>
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {editing && canEditIssue ? (
            <IssueCorrectionPanel
              form={correctionForm}
              lookups={partyLookups}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveIssueCorrection}
            />
          ) : null}

          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Assignment Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Assignment Date" value={formatDate(record.issue_date)} />
              <DetailRow label="Expected Return Date" value={formatDate(record.expected_return_date)} />
              <DetailRow label="Assigned To" value={<PartyLink party={record.assigned_to_party} />} />
              {record.from_reservation ? (
                <DetailRow
                  label="From Reservation"
                  value={
                    <a href={`/operations/reservations/${record.from_reservation}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                      {record.from_reservation_number}
                    </a>
                  }
                />
              ) : null}
              <DetailRow label="Reason" value={record.reason || "-"} />
              <DetailRow label="Assigned By" value={record.issued_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
              {record.returned_date ? <DetailRow label="Returned Date" value={formatDate(record.returned_date)} /> : null}
              {record.return_reason ? <DetailRow label="Return Reason" value={record.return_reason} /> : null}
            </dl>
          </section>

          <IssueItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Assignment Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.issue_number} />
              <DetailRow label="Status" value={issueStatusLabel(record)} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>

          {canReturnIssue ? (
          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
            <h2 className="bim-section-title">Return Assignment</h2>
            <p className="mt-3 text-sm text-zinc-500">
              Return only when all linked units are back and still untouched assigned units.
            </p>
            <div className="mt-4">
              <Field label="Return Reason" required>
                <TextInput
                  value={returnReason}
                  onChange={setReturnReason}
                  placeholder="Why is this assignment being returned?"
                  disabled={!isActive}
                />
              </Field>
            </div>
            <Button type="button" onClick={returnIssue} disabled={!isActive || returning} className="mt-4 w-full" variant="primary">
              <RotateCcw className="h-4 w-4" />
              {returning ? "Returning..." : "Return Assignment"}
            </Button>
          </section>
          ) : null}
        </aside>
      </div>
      <SignatureSection data={data} type="issue" id={issueId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="issue" id={issueId} refreshKey={reloadKey} />
    </Shell>
  );
}

function IssueCorrectionPanel({ form, lookups, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit assignment details</h2>
          <p className="bim-page-description">
            Safe edits are limited to assigned to, reason, dates, and notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Assignment Date" required>
          <DateInput value={form.issueDate} onChange={(value) => onFieldChange("issueDate", value)} />
        </Field>
        <Field label="Expected Return Date">
          <DateInput
            value={form.expectedReturnDate}
            min={form.issueDate}
            onChange={(value) => onFieldChange("expectedReturnDate", value)}
          />
        </Field>
        <InternalPartyPicker
          label="Assigned To"
          required
          value={form.assignedToValue}
          onChange={(value) => onFieldChange("assignedToValue", value)}
          parties={lookups.internalParties}
          setParties={lookups.setInternalParties}
        />
        <Field label="Reason">
          <TextInput value={form.reason} onChange={(value) => onFieldChange("reason", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function IssueItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Assigned Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Unit ID</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No assigned units are linked to this record.
        </p>
      )}
    </section>
  );
}

function CreateIssuePage({ data }) {
  const today = todayLocal();
  const reservationId = new URLSearchParams(window.location.search).get("reservation") || "";
  const [reservation, setReservation] = useState(null);
  const [form, setForm] = useState({
    assignedToValue: "",
    reason: "",
    issueDate: today,
    expectedReturnDate: "",
    notes: ""
  });
  const partyLookups = usePartyLookups(data, { internalParties: true });
  const [units, setUnits] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const response = await fetch(`${data.api.productUnits}?status=available`, {
        signal: controller.signal
      });
      setUnits(response.ok ? await response.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load available stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.productUnits]);

  // Assigning a reservation: pre-fill its employee and reserved units. The unit
  // list is fixed to the reservation lines (the whole reservation is assigned).
  useEffect(() => {
    if (!reservationId) return undefined;
    const controller = new AbortController();

    async function loadReservation() {
      const response = await fetch(data.api.reservationDetail.replace("{id}", reservationId), {
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Could not load the reservation.");
      const record = await response.json();
      if (record.status !== "active" || record.reserved_for_type !== "internal") {
        throw new Error("Only active reservations for an employee can be assigned.");
      }
      setReservation(record);
      setForm((current) => ({
        ...current,
        assignedToValue: record.reserved_for_internal ? String(record.reserved_for_internal) : current.assignedToValue
      }));
      setSelectedUnits(
        (record.items || [])
          .filter((item) => item.isactive)
          .map((item) => ({
            id: item.product_unit,
            product: item.product,
            product_name: item.product_name,
            product_sku: item.product_sku,
            serial_number: item.serial_number,
            serial_is_generated: item.serial_is_generated,
            status: item.product_unit_status,
            status_label: item.product_unit_status_label
          }))
      );
    }

    loadReservation().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError(loadFailure.message);
      }
    });

    return () => controller.abort();
  }, [data.api.reservationDetail, reservationId]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveIssue() {
    setSaving(true);
    try {
      if (!form.assignedToValue || !selectedUnits.length) {
        throw new Error("Assigned to and at least one available stock unit are required.");
      }

      const response = await fetch(data.api.issues, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...internalPartyPayload(form.assignedToValue, partyLookups.internalParties, {
            idKey: "assigned_to",
            nameKey: "assigned_to_name_input",
            kindKey: "assigned_to_kind_input"
          }),
          reason: form.reason,
          issue_date: form.issueDate || null,
          expected_return_date: form.expectedReturnDate || null,
          notes: form.notes,
          ...(reservation ? { from_reservation: reservation.id } : {}),
          unit_ids: selectedUnits.map((unit) => unit.id)
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create assignment.");
      }

      const created = await response.json();
      showSuccess("Assignment created.");
      navigateAfterDelay(created.id ? `/operations/issues/${created.id}/` : data.routes.issueRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Create Assignment</h1>
              <p className="bim-page-description">
                {reservation
                  ? `Assigning reservation ${reservation.reservation_number}. Its reserved units are assigned to the employee and the reservation is closed.`
                  : "Assign available stock to an employee. Add an expected return date only if it is coming back."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3 text-sm">
              <a href={reservation ? `/operations/reservations/${reservation.id}/` : "/operations/issues/"} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveIssue} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="user-check" className="h-4 w-4" />
                Save Assignment
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="user-check" title="Assignment Information" subtitle="Operational handoff details for selected stock units.">
              <div className="grid gap-5">
                <Field label="Assignment Date">
                  <DateInput value={form.issueDate} onChange={(value) => updateField("issueDate", value)} />
                </Field>
                <Field label="Expected Return Date">
                  <DateInput
                    value={form.expectedReturnDate}
                    min={form.issueDate}
                    onChange={(value) => updateField("expectedReturnDate", value)}
                  />
                </Field>
                <InternalPartyPicker
                  label="Assigned To"
                  required
                  value={form.assignedToValue}
                  onChange={(value) => updateField("assignedToValue", value)}
                  parties={partyLookups.internalParties}
                  setParties={partyLookups.setInternalParties}
                />
                <Field label="Reason">
                  <TextInput value={form.reason} onChange={(value) => updateField("reason", value)} placeholder="Why this stock is being assigned" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection
              icon="box"
              title={reservationId ? "Reserved Units" : "Available Units"}
              subtitle={reservationId ? "Reserved units from this reservation." : "Only active available units can be assigned."}
            >
              <div hidden={Boolean(reservationId)}>
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search product, SKU, barcode, or serial..."
              />
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit, available) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">
                          {unit.product_name}
                          <AvailableCount available={available} className="ml-2" />
                        </span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />
              </div>

              <SelectedUnitsTable
                units={selectedUnits}
                onRemove={reservationId ? undefined : removeUnit}
                emptyText="No units selected for assignment yet."
              />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Assignment Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Assignment Date" value={formatDate(form.issueDate)} />
              <DetailRow label="Expected Return Date" value={formatDate(form.expectedReturnDate)} />
              <DetailRow
                label="Assigned To"
                value={
                  (() => {
                    const selected = partyLookups.internalParties.find(
                      (party) => String(party.id) === String(form.assignedToValue)
                    );
                    return selected ? internalPartyLabel(selected) : "-";
                  })()
                }
              />
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function RepairRecordsPage({ data }) {
  const canCreateRepair = Boolean(data.permissions?.canCreateRepair);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRepairs() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.repairs}?${params.toString()}`
          : data.api.repairs;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load repair records.");
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRepairs();
    return () => controller.abort();
  }, [data.api.repairs, query]);

  const activeCount = records.filter((record) => record.status === "active").length;
  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const latestRecord = records[0];
  const repairKpis = [
    {
      label: "Repair Records",
      value: formatCount(records.length),
      detail: "repair or testing records",
      icon: "wrench",
      tone: records.length > 0 ? "warning" : "neutral"
    },
    {
      label: "Active Repairs",
      value: formatCount(activeCount),
      detail: "not yet resolved",
      icon: "box",
      tone: activeCount > 0 ? "warning" : "neutral"
    },
    {
      label: "Repair Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Latest Repair",
      value: latestRecord ? formatDate(latestRecord.repair_date) : "-",
      detail: latestRecord?.repair_number || "no repairs yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Repair Records</h1>
          <p className="bim-page-description">Track available stock moved into repair, testing, or diagnosis.</p>
        </div>
        {canCreateRepair ? (
          <Button as="a" href={data.routes.createRepair} variant="primary">
            <Plus className="h-4 w-4" />
            Create Repair
          </Button>
        ) : null}
      </header>

      <KpiGrid items={repairKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search repair number, reason, supplier, client, employee, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <RepairRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function RepairRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Repair</th>
              <th className="px-4 py-3 font-medium">Supplier</th>
              <th className="px-4 py-3 font-medium">Repair Date</th>
              <th className="px-4 py-3 font-medium">Source</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading repair records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/repairs/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/repairs/${record.id}/`}>
                      {record.repair_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Sent by {record.sent_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-white">
                    {record.vendor ? (
                      <a href={`/suppliers/${record.vendor}/`} className="text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                        {record.vendor_name}
                      </a>
                    ) : record.status === "active" ? (
                      <Status status="No supplier assigned" statusClass="no_vendor" />
                    ) : (
                      "-"
                    )}
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.repair_date)}</td>
                  <td className="px-4 py-4 text-zinc-300">
                    <p>{record.source_label || "-"}</p>
                    {record.source_party ? <p className="mt-1 text-xs text-zinc-500"><EntityLink href={partyHref(record.source_party)} className="font-normal">{record.source_party.name}</EntityLink></p> : null}
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{record.repair_reason || "-"}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <Status status={repairStatusLabel(record)} statusClass={record.status === "resolved" ? record.resolution || "available" : "repair"} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="7">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No repair records yet."
                    description="Create Repair moves active available units into repair without changing delivery, assignment, or reservation records."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RepairRecordDetailPage({ data }) {
  const repairId = (data.currentPath || window.location.pathname).match(/\/operations\/repairs\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [resolution, setResolution] = useState("available");
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [resolving, setResolving] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    repairDate: "",
    vendorValue: "",
    repairReason: "",
    notes: ""
  });
  const { showError } = useToast();
  const canResolveRepair = Boolean(data.permissions?.canResolveRepair);
  const canEditRepair = Boolean(data.permissions?.canEditRepair);
  const partyLookups = usePartyLookups(data, { suppliers: true, enabled: editing });
  // A client's own item can only be closed by handing it back to the client.
  const hasClientOwnedItems = (record?.items || []).some((item) => item.is_client_owned);
  useEffect(() => {
    if (hasClientOwnedItems) setResolution("sold");
  }, [hasClientOwnedItems]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadRepair() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.repairDetail.replace("{id}", repairId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Repair record was not found." : "Could not load repair record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRepair();
    return () => controller.abort();
  }, [data.api.repairDetail, repairId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      repairDate: record.repair_date || "",
      vendorValue: String(record.vendor || ""),
      repairReason: record.repair_reason || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveRepairCorrection() {
    if (!canEditRepair) return;
    setSavingCorrection(true);
    setCorrectionError("");
    try {
      const endpoint = data.api.repairDetail.replace("{id}", repairId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          repair_date: correctionForm.repairDate,
          ...supplierPayload(correctionForm.vendorValue, partyLookups.suppliers, "vendor", "vendor_name_input"),
          repair_reason: correctionForm.repairReason,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update repair record.");
      }
      setEditing(false);
      setMessage("Repair details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function resolveRepair() {
    if (!canResolveRepair) return;
    setResolving(true);
    setMessage("");
    try {
      if (!resolutionNotes.trim()) {
        throw new Error("Enter resolution notes.");
      }
      const endpoint = data.api.repairDetail.replace("{id}", repairId).replace(/\/$/, "/resolve/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          resolution,
          resolution_notes: resolutionNotes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not resolve repair.");
      }
      setResolutionNotes("");
      setMessage(
        resolution === "available"
          ? "Repair resolved. Linked repair units were moved back to available stock."
          : resolution === "sold"
          ? "Repair resolved. Linked units were returned to the original client and a warranty return delivery was recorded."
          : "Repair resolved. Linked repair units were made inactive."
      );
      setReloadKey((current) => current + 1);
    } catch (resolveSaveError) {
      showError(resolveSaveError.message);
    } finally {
      setResolving(false);
    }
  }

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading repair record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Repair record was not found."}
        </div>
      </Shell>
    );
  }

  const isActive = record.status === "active";

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/repairs/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to repairs
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.repair_number}</h1>
            <Status status={repairStatusLabel(record)} statusClass={record.status === "resolved" ? record.resolution || "available" : "repair"} />
            {isActive && !record.vendor ? <Status status="No supplier assigned" statusClass="no_vendor" /> : null}
          </div>
          <p className="bim-page-description">Reserved, issued, and sold units must use their own workflows before repair.</p>
        </div>
        {isActive && canEditRepair ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
              <Edit3 className="h-4 w-4" />
              Edit Details
            </Button>
          </div>
        ) : null}
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      {record.client_return && record.source_party ? (
        <div className="mb-4 rounded-lg border border-nexus-line bg-nexus-panel px-4 py-3 text-sm text-zinc-300">
          Warranty repair for{" "}
          <a href={`/clients/${record.source_party.id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            {record.source_party.name}
          </a>
          , returned under{" "}
          <a href={`/operations/client-returns/${record.client_return}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            {record.client_return_number}
          </a>
          .
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {editing && canEditRepair ? (
            <RepairCorrectionPanel
              form={correctionForm}
              lookups={partyLookups}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveRepairCorrection}
            />
          ) : null}

          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Repair Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Repair Date" value={formatDate(record.repair_date)} />
              <DetailRow
                label="Supplier"
                value={<PartyLink party={repairVendorParty(record)} fallback="Not assigned" />}
              />
              <DetailRow label="Source" value={record.source_label || "-"} />
              {record.source_party ? (
                <DetailRow label="Came From" value={<PartyLink party={record.source_party} />} />
              ) : null}
              {record.return_delivery_number ? (
                <DetailRow
                  label="Returned To Client Under"
                  value={
                    <a
                      href={`/operations/deliveries/${record.return_delivery_id}/`}
                      className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
                    >
                      {record.return_delivery_number}
                    </a>
                  }
                />
              ) : null}
              <DetailRow label="Reason" value={record.repair_reason || "-"} />
              <DetailRow label="Sent By" value={record.sent_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
              {record.client_return_number ? (
                <DetailRow
                  label="Originated From"
                  value={
                    <a
                      href={`/operations/client-returns/${record.client_return}/`}
                      className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
                    >
                      {record.client_return_number}
                    </a>
                  }
                />
              ) : null}
              {record.resolved_date ? <DetailRow label="Resolved Date" value={formatDate(record.resolved_date)} /> : null}
              {record.resolution ? <DetailRow label="Resolution" value={record.resolution} /> : null}
              {record.resolution_notes ? <DetailRow label="Resolution Notes" value={record.resolution_notes} /> : null}
            </dl>
          </section>

          <RepairItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Repair Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.repair_number} />
              <DetailRow label="Status" value={repairStatusLabel(record)} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>

          {canResolveRepair ? (
          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
            <h2 className="bim-section-title">Resolve Repair</h2>
            <p className="mt-3 text-sm text-zinc-500">
              Resolve only when all linked units are still untouched repair units.
            </p>
            <div className="mt-4 space-y-4">
              <Field label="Resolution" required>
                <SelectInput
                  value={resolution}
                  onChange={setResolution}
                  options={
                    hasClientOwnedItems
                      ? [["sold", "Return to client"]]
                      : [
                          ["available", record.client_return_number ? "Return to stock" : "Return to available"],
                          ["inactive", "Deactivate unit"],
                          ...(record.client_return_number ? [["sold", "Return to original client"]] : [])
                        ]
                  }
                  disabled={!isActive}
                />
              </Field>
              <Field label="Resolution Notes" required>
                <TextInput
                  value={resolutionNotes}
                  onChange={setResolutionNotes}
                  placeholder="How was this repair resolved?"
                  disabled={!isActive}
                />
              </Field>
            </div>
            <Button type="button" onClick={resolveRepair} disabled={!isActive || resolving} className="mt-4 w-full" variant="primary">
              <RotateCcw className="h-4 w-4" />
              {resolving ? "Resolving..." : "Resolve Repair"}
            </Button>
          </section>
          ) : null}
        </aside>
      </div>
      <RecordHistory data={data} type="repair" id={repairId} refreshKey={reloadKey} />
    </Shell>
  );
}

function RepairCorrectionPanel({ form, lookups, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit repair details</h2>
          <p className="bim-page-description">
            Safe edits are limited to repair date, supplier, reason, and notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Repair Date" required>
          <DateInput value={form.repairDate} onChange={(value) => onFieldChange("repairDate", value)} />
        </Field>
        <SearchableCreatableSelect
          label="Supplier"
          required
          value={form.vendorValue}
          onChange={(value) => onFieldChange("vendorValue", value)}
          options={lookups.suppliers}
          onCreate={pendingNamedPartyCreator(lookups.suppliers, lookups.setSuppliers)}
          placeholder="Search or create supplier..."
        />
        <Field label="Reason" required>
          <TextInput value={form.repairReason} onChange={(value) => onFieldChange("repairReason", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function RepairItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Repair Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Unit ID</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white">
                    <EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink>
                    {item.is_client_owned ? (
                      <span className="ml-2 rounded border border-nexus-line px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                        Client item
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || item.resolution_notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No repair units are linked to this record.
        </p>
      )}
    </section>
  );
}

function CreateRepairPage({ data }) {
  const today = todayLocal();
  const [form, setForm] = useState({
    repairReason: "",
    vendorValue: "",
    source: "internal_stock",
    sourceClientValue: "",
    sourceInternalValue: "",
    repairDate: today,
    notes: ""
  });
  const partyLookups = usePartyLookups(data, { clients: true, suppliers: true, internalParties: true });
  // Items a client brought in that are not in the system yet (source "client_item").
  const [clientItems, setClientItems] = useState([{ product: "", serial: "" }]);
  const [productOptions, setProductOptions] = useState([]);
  const isClientItem = form.source === "client_item";

  useEffect(() => {
    const controller = new AbortController();
    fetch(data.api.products, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : []))
      .then((products) =>
        setProductOptions(
          products.map((product) => ({
            id: product.id,
            name: `${product.display_name || product.descript || product.name || "Product"} (${product.sku})`,
            available: product.available_units,
            total: product.total_units
          }))
        )
      )
      .catch(() => {});
    return () => controller.abort();
  }, [data.api.products]);

  function updateClientItem(index, field, value) {
    setClientItems((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, [field]: value } : item)));
  }

  const [units, setUnits] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const response = await fetch(`${data.api.productUnits}?status=available`, {
        signal: controller.signal
      });
      setUnits(response.ok ? await response.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load available stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.productUnits]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveRepair() {
    setSaving(true);
    try {
      if (isClientItem) {
        if (!form.vendorValue || !form.repairReason.trim()) {
          throw new Error("Supplier and repair reason are required.");
        }
        if (!form.sourceClientValue) {
          throw new Error("Choose the client this item belongs to.");
        }
        if (clientItems.some((item) => !item.product || !item.serial.trim())) {
          throw new Error("Choose the product and enter the serial number for every item.");
        }
      } else if (!form.vendorValue || !form.repairReason.trim() || !selectedUnits.length) {
        throw new Error("Supplier, repair reason, and at least one available stock unit are required.");
      }
      if (form.source === "client_return" && !form.sourceClientValue) {
        throw new Error("Choose the client this repair came from.");
      }
      if (form.source === "internal_party" && !form.sourceInternalValue) {
        throw new Error("Choose the employee this repair came from.");
      }

      const response = await fetch(data.api.repairs, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          repair_reason: form.repairReason,
          ...supplierPayload(form.vendorValue, partyLookups.suppliers, "vendor", "vendor_name_input"),
          ...repairSourcePayload(
            form.source,
            form.sourceClientValue,
            form.sourceInternalValue,
            partyLookups.internalParties,
            partyLookups.clients
          ),
          repair_date: form.repairDate || null,
          notes: form.notes,
          ...(isClientItem
            ? {
                client_items: clientItems.map((item) => ({
                  product: Number(item.product),
                  serial_number: item.serial.trim()
                })),
                unit_ids: []
              }
            : { unit_ids: selectedUnits.map((unit) => unit.id) })
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create repair.");
      }

      const created = await response.json();
      showSuccess("Repair created.");
      navigateAfterDelay(created.id ? `/operations/repairs/${created.id}/` : data.routes.repairRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Create Repair</h1>
              <p className="bim-page-description">
                {isClientItem
                  ? "Take in an item that belongs to a client and send it for repair. It counts in your stock while it is in Repair."
                  : "Move active available stock into repair, testing, or diagnosis."}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/repairs/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveRepair} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="wrench" className="h-4 w-4" />
                Save Repair
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="wrench" title="Repair Information" subtitle="Operational repair or testing details for selected stock units.">
              <div className="grid gap-5">
                <Field label="Repair Date">
                  <DateInput value={form.repairDate} onChange={(value) => updateField("repairDate", value)} />
                </Field>
                <SearchableCreatableSelect
                  label="Supplier"
                  required
                  value={form.vendorValue}
                  onChange={(value) => updateField("vendorValue", value)}
                  options={partyLookups.suppliers}
                  onCreate={pendingNamedPartyCreator(partyLookups.suppliers, partyLookups.setSuppliers)}
                  placeholder="Search or create supplier..."
                />
                <RepairSourcePicker
                  source={form.source}
                  onSourceChange={(value) => updateField("source", value)}
                  clientValue={form.sourceClientValue}
                  onClientChange={(value) => updateField("sourceClientValue", value)}
                  internalValue={form.sourceInternalValue}
                  onInternalChange={(value) => updateField("sourceInternalValue", value)}
                  lookups={partyLookups}
                />
                <Field label="Repair Reason" required>
                  <TextInput value={form.repairReason} onChange={(value) => updateField("repairReason", value)} placeholder="Why this stock is going to repair" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            {isClientItem ? (
            <FormSection icon="box" title="Client's Items" subtitle="Each item the client brought in: choose its product and enter its serial number.">
              <div className="space-y-4">
                {clientItems.map((item, index) => (
                  <div key={index} className="flex items-end gap-3 rounded-lg border border-nexus-line bg-black/30 p-4">
                    <div className="flex min-w-0 flex-1 flex-wrap items-end gap-3">
                      <div className="min-w-0 flex-[1_1_14rem]">
                        <SearchableCreatableSelect
                          label="Product"
                          required
                          value={item.product}
                          onChange={(value) => updateClientItem(index, "product", value)}
                          options={productOptions}
                          renderOptionMeta={(option) => <AvailableCount available={option.available} total={option.total} />}
                          placeholder="Search product..."
                        />
                      </div>
                      <div className="min-w-0 flex-[1_1_14rem]">
                        <Field label="Serial Number" required>
                          <div className="flex items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <TextInput value={item.serial} onChange={(value) => updateClientItem(index, "serial", value)} placeholder="Serial number on the item" />
                            </div>
                            <ScanButton
                              title="Scan Serial Number"
                              label="Scan serial number"
                              onScan={(code) => updateClientItem(index, "serial", code)}
                              className="h-10 w-10 rounded-md border border-nexus-line"
                            />
                          </div>
                        </Field>
                      </div>
                    </div>
                    {clientItems.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setClientItems((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                        className="mb-2 text-zinc-500 hover:text-nexus-red"
                        aria-label="Remove item"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                ))}
                <Button type="button" variant="secondary" onClick={() => setClientItems((current) => [...current, { product: "", serial: "" }])}>
                  <Plus className="h-4 w-4" />
                  Add another item
                </Button>
                <p className="text-xs text-zinc-500">
                  If the serial number is already in the system, use that unit instead: Create Client Return for a sold unit.
                  The product must already exist in the catalogue (Add Product first if it does not).
                </p>
              </div>
            </FormSection>
            ) : (
            <FormSection icon="box" title="Available Units" subtitle="Only active available units can be sent to repair. Reserved, issued, and sold units must use their own workflows before repair.">
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search product, SKU, barcode, or serial..."
              />
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit, available) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">
                          {unit.product_name}
                          <AvailableCount available={available} className="ml-2" />
                        </span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No units selected for repair yet." />
            </FormSection>
            )}
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Repair Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Repair Date" value={formatDate(form.repairDate)} />
              <DetailRow
                label="Supplier"
                value={partyLookups.suppliers.find((supplier) => String(supplier.id) === String(form.vendorValue))?.name || "-"}
              />
              <DetailRow
                label="Source"
                value={REPAIR_SOURCE_OPTIONS.find(([source]) => source === form.source)?.[1] || "-"}
              />
              <DetailRow label="Reason" value={form.repairReason || "-"} />
              <DetailRow label={isClientItem ? "Items" : "Selected Units"} value={isClientItem ? clientItems.length : selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function repairStatusLabel(record) {
  if (!record?.status) return "-";
  if (record.status === "resolved" && record.resolution) {
    return `Resolved to ${record.resolution}`;
  }
  return record.status.charAt(0).toUpperCase() + record.status.slice(1);
}

function issueStatusLabel(record) {
  return assignmentStatusLabel(record);
}

// A reservation released by assigning it reads "Assigned", the way a delivered
// one reads "Delivered".
function wasAssigned(record) {
  return record?.status === "released" && Boolean(record.assignment);
}

function reservationStatusLabel(record) {
  if (!record?.status) return "-";
  if (wasAssigned(record)) return "Assigned";
  return record.status.charAt(0).toUpperCase() + record.status.slice(1);
}

function reservationStatusClass(record) {
  return wasAssigned(record) ? "issued" : record.status;
}

const REMOVAL_REASON_OPTIONS = [
  ["damaged", "Damaged"],
  ["lost", "Lost"],
  ["stolen", "Stolen"],
  ["written_off", "Written Off"],
  ["other", "Other"]
];

// Client version and upgrade tracking: which clients still need an upgrade (with
// an optional planned date, time and assigned user) and which have been
// upgraded, against the updaters catalogue (740, 741, ...). Not a stock
// workflow -- no units move.
const UPGRADE_STATUS_OPTIONS = [
  ["needs_upgrade", "Needs Upgrade"],
  ["upgraded", "Upgraded"]
];

// The server puts each record in a due_group by its own date, the same rule the
// Command Center counts with (selectors.upgrade_due_group).
const UPGRADE_LIST_GROUPS = [
  ["overdue", "Overdue"],
  ["today", "Today"],
  ["week", "This week"],
  ["later", "Later"],
  ["upgraded", "Upgraded"],
  ["cancelled", "Cancelled"]
];

const UPDATER_CLIENT_GROUPS = [
  ["overdue", "Overdue", ["overdue"]],
  ["planned", "Planned", ["today", "week", "later"]],
  ["upgraded", "Upgraded", ["upgraded"]],
  ["cancelled", "Cancelled", ["cancelled"]]
];

const UPGRADE_FILTERS = [
  ["all", "All", (record) => record.status !== "cancelled"],
  ["needs_upgrade", "Needs Upgrade", (record) => record.status === "needs_upgrade"],
  ["scheduled", "Scheduled", (record) => record.status === "needs_upgrade" && Boolean(record.upgrade_date)],
  ["overdue", "Overdue", (record) => record.due_group === "overdue"],
  ["today", "Today", (record) => record.due_group === "today"],
  ["week", "This week", (record) => record.due_group === "week"],
  ["later", "Later", (record) => record.due_group === "later"],
  ["upgraded", "Upgraded", (record) => record.status === "upgraded"],
  ["cancelled", "Cancelled", (record) => record.status === "cancelled"]
];

function upgradeStatusLabel(record) {
  if (record.status === "cancelled") return "Cancelled";
  return record.status === "upgraded" ? "Upgraded" : "Needs Upgrade";
}

function upgradeTime(record) {
  return record.upgrade_time ? record.upgrade_time.slice(0, 5) : "";
}

// Open upgrades soonest first (undated last); finished ones newest first.
function sortUpgradeRows(records) {
  return [...records].sort((a, b) => {
    if (a.status !== "needs_upgrade" || b.status !== "needs_upgrade") {
      return (b.upgrade_date || "").localeCompare(a.upgrade_date || "") || b.id - a.id;
    }
    const first = `${a.upgrade_date || "9999-12-31"} ${a.upgrade_time || "99"}`;
    const second = `${b.upgrade_date || "9999-12-31"} ${b.upgrade_time || "99"}`;
    return first.localeCompare(second) || a.client_name.localeCompare(b.client_name);
  });
}

function compareUpdaterNumbers(a, b) {
  return b.number.localeCompare(a.number, undefined, { numeric: true });
}

function canAddToCalendar(record) {
  return record.status === "needs_upgrade" && Boolean(record.upgrade_date);
}

// Downloads the .ics file the server builds for one open upgrade.
function AddToCalendarLink({ data, record }) {
  if (!canAddToCalendar(record)) return null;
  return (
    <Button as="a" href={data.api.clientUpgradeCalendar.replace("{id}", record.id)} download variant="outline" className="whitespace-nowrap">
      <Icon name="download" className="h-4 w-4" />
      Add to calendar
    </Button>
  );
}

function UpdaterLink({ data, id, number }) {
  if (!number) return "-";
  return (
    <EntityLink href={data.permissions?.canViewUpdater && id ? `/operations/updaters/${id}/` : null}>
      {number}
    </EntityLink>
  );
}

// The one upgrade table: the upgrades list, an updater's clients and a client's
// history. groups: [{ key, label, rows }]; a group without a label has no heading.
function UpgradeTable({ data, groups, showClient = true, showUpdater = true, loading = false, error = "", empty }) {
  const canEdit = Boolean(data.permissions?.canEditClientUpgrade);
  const columns = 6 + (showClient ? 1 : 0) + (showUpdater ? 1 : 0);
  const hasRows = groups.some((group) => group.rows.length);

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-zinc-800/80 text-zinc-400">
          <tr>
            {showClient ? <th className="px-4 py-3 font-medium">Client</th> : null}
            <th className="px-4 py-3 font-medium">Status</th>
            {showUpdater ? <th className="px-4 py-3 font-medium">Updater</th> : null}
            <th className="px-4 py-3 font-medium">Date</th>
            <th className="px-4 py-3 font-medium">Assigned To</th>
            <th className="px-4 py-3 font-medium">Notes</th>
            <th className="px-4 py-3 font-medium">Record</th>
            <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        {loading || error || !hasRows ? (
          <tbody>
            {loading ? (
              <TableMessage message="Loading client upgrade records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : (
              <tr>
                <td colSpan={columns}>
                  <EmptyState className="border-t border-nexus-line" {...empty} />
                </td>
              </tr>
            )}
          </tbody>
        ) : (
          groups.map((group) => (
            <tbody key={group.key}>
              {group.label ? (
                <tr className="border-t border-nexus-line bg-nexus-panel2">
                  <th scope="colgroup" colSpan={columns} className="px-4 py-2 text-left text-sm font-semibold text-white">
                    {group.label} ({formatCount(group.rows.length)})
                  </th>
                </tr>
              ) : null}
              {sortUpgradeRows(group.rows).map((record) => {
                const href = `/operations/upgrades/${record.id}/`;
                return (
                  <ClickableRow key={record.id} href={href} className="border-t border-nexus-line hover:bg-zinc-900/70">
                    {showClient ? (
                      <td className="px-4 py-4 font-semibold text-white">
                        <EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name}</EntityLink>
                      </td>
                    ) : null}
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Status status={upgradeStatusLabel(record)} statusClass={record.status} />
                        {record.due_group === "overdue" ? <Status status="Overdue" statusClass="overdue" /> : null}
                      </div>
                    </td>
                    {showUpdater ? (
                      <td className="px-4 py-4 font-mono text-zinc-200">
                        <UpdaterLink data={data} id={record.updater} number={record.updater_number} />
                      </td>
                    ) : null}
                    <td className="whitespace-nowrap px-4 py-4 text-zinc-300">
                      {record.upgrade_date ? formatDate(record.upgrade_date) : "No date"}
                      {upgradeTime(record) ? `, ${upgradeTime(record)}` : ""}
                      {record.upgrade_date && record.status !== "cancelled" ? (
                        <p className="mt-1 text-xs text-zinc-400">{record.status === "upgraded" ? "done" : "planned"}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-4 text-zinc-300">{record.assigned_to_name || "-"}</td>
                    <td className="px-4 py-4 text-zinc-300">{record.notes || "-"}</td>
                    <td className="whitespace-nowrap px-4 py-4">
                      <RecordNumberLink href={href}>{record.upgrade_number}</RecordNumberLink>
                      <p className="mt-1 text-xs text-zinc-400">by {record.created_by_name || "-"}</p>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex justify-end gap-2">
                        <AddToCalendarLink data={data} record={record} />
                        {canEdit && record.status === "needs_upgrade" ? (
                          <Button as="a" href={`${href}?upgraded=1`} variant="outline" className="whitespace-nowrap">
                            <Icon name="check-circle-2" className="h-4 w-4" />
                            Mark Upgraded
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </ClickableRow>
                );
              })}
            </tbody>
          ))
        )}
      </table>
    </div>
  );
}

// Fetches a JSON list or object; reloads when the URL or reloadKey changes.
function useUpgradeResource(url, failureMessage, reloadKey = 0) {
  const [state, setState] = useState({ value: null, loading: Boolean(url), error: "" });

  useEffect(() => {
    if (!url) {
      setState({ value: null, loading: false, error: "" });
      return undefined;
    }
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: "" }));
    fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(failureMessage);
        return response.json();
      })
      .then((value) => setState({ value, loading: false, error: "" }))
      .catch((loadError) => {
        if (loadError.name !== "AbortError") {
          setState({ value: null, loading: false, error: loadError.message });
        }
      });
    return () => controller.abort();
  }, [url, failureMessage, reloadKey]);

  return state;
}

function ClientUpgradeRecordsPage({ data }) {
  const canCreateUpgrade = Boolean(data.permissions?.canCreateClientUpgrade);
  // Every filter lives in the URL, so it survives refresh and can be linked.
  const [initial] = useState(() => new URLSearchParams(window.location.search));
  const [query, setQuery] = useState(initial.get("q") || "");
  const [filter, setFilter] = useState(() =>
    UPGRADE_FILTERS.some(([value]) => value === initial.get("filter")) ? initial.get("filter") : "all"
  );
  const [clientFilter, setClientFilter] = useState(initial.get("client") || "");
  const [updaterFilter, setUpdaterFilter] = useState(initial.get("updater") || "");
  const [mineOnly, setMineOnly] = useState(initial.get("mine") === "1");
  const endpoint = query.trim()
    ? `${data.api.clientUpgrades}?${new URLSearchParams({ q: query.trim() })}`
    : data.api.clientUpgrades;
  const { value, loading, error } = useUpgradeResource(endpoint, "Could not load client upgrade records.");
  const records = value || [];

  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (filter !== "all") params.set("filter", filter);
    if (clientFilter) params.set("client", clientFilter);
    if (updaterFilter) params.set("updater", updaterFilter);
    if (mineOnly) params.set("mine", "1");
    const search = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  }, [query, filter, clientFilter, updaterFilter, mineOnly]);

  // Counts follow the client, updater and My upgrades choices.
  const scope = records.filter(
    (record) =>
      (!mineOnly || record.assigned_to_me) &&
      (!clientFilter || record.client_name === clientFilter) &&
      (!updaterFilter || record.updater_number === updaterFilter)
  );
  const countFor = Object.fromEntries(UPGRADE_FILTERS.map(([key, , matches]) => [key, scope.filter(matches).length]));
  const myOpenCount = records.filter((record) => record.assigned_to_me && record.status === "needs_upgrade").length;
  const matchesFilter = UPGRADE_FILTERS.find(([key]) => key === filter)[2];
  const visibleRecords = scope.filter(matchesFilter);
  // "All" shows the five working groups, even empty ones; a filter shows its own rows.
  const groups = UPGRADE_LIST_GROUPS.map(([key, label]) => ({
    key,
    label,
    rows: visibleRecords.filter((record) => record.due_group === key)
  })).filter((group) => (filter === "all" ? group.key !== "cancelled" : group.rows.length));

  // Clicking the active card again clears it.
  function toggleFilter(next) {
    setFilter((current) => (current === next ? "all" : next));
  }

  const upgradeKpis = [
    {
      label: "Needs Upgrade",
      value: formatCount(countFor.needs_upgrade),
      detail: "upgrades still to do",
      icon: "clock-3",
      tone: countFor.needs_upgrade > 0 ? "warning" : "neutral",
      onClick: () => toggleFilter("needs_upgrade"),
      active: filter === "needs_upgrade"
    },
    {
      label: "Upgraded",
      value: formatCount(countFor.upgraded),
      detail: "completed upgrades",
      icon: "check-circle-2",
      tone: "green",
      onClick: () => toggleFilter("upgraded"),
      active: filter === "upgraded"
    },
    {
      label: "Scheduled",
      value: formatCount(countFor.scheduled),
      detail: "open upgrades with a planned date",
      icon: "refresh-cw",
      tone: "cyan",
      onClick: () => toggleFilter("scheduled"),
      active: filter === "scheduled"
    },
    {
      label: "Overdue",
      value: formatCount(countFor.overdue),
      detail: "planned date has passed",
      icon: "triangle-alert",
      tone: countFor.overdue > 0 ? "danger" : "neutral",
      onClick: () => toggleFilter("overdue"),
      active: filter === "overdue"
    }
  ];

  // A value taken from the URL stays selectable even while no row carries it.
  const optionsFor = (values, selected) =>
    [...new Set([...values, selected].filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((name) => [name, name]);
  const clientOptions = optionsFor(records.map((record) => record.client_name), clientFilter);
  const updaterOptions = optionsFor(records.map((record) => record.updater_number), updaterFilter).reverse();
  const hasActiveFilters =
    filter !== "all" || mineOnly || Boolean(clientFilter) || Boolean(updaterFilter) || Boolean(query.trim());

  function clearFilters() {
    setFilter("all");
    setMineOnly(false);
    setClientFilter("");
    setUpdaterFilter("");
    setQuery("");
  }

  const chipClass = (active) =>
    `rounded-control border px-3 py-1.5 text-xs font-semibold ${
      active
        ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]"
        : "border-nexus-line text-zinc-400 hover:text-zinc-200"
    }`;

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Client Upgrades</h1>
          <p className="bim-page-description">Which clients still need an upgrade and which have been upgraded, with the updater, date and who is assigned.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {data.permissions?.canViewUpdater ? (
            <Button as="a" href={data.routes.updaters} variant="outline">
              <Icon name="layers" className="h-4 w-4" />
              Updaters
            </Button>
          ) : null}
          {canCreateUpgrade ? (
            <Button as="a" href={data.routes.createClientUpgrade} variant="primary">
              <Plus className="h-4 w-4" />
              Add Client Upgrade
            </Button>
          ) : null}
        </div>
      </header>

      <KpiGrid items={upgradeKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <SearchBar
              className="md:flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search client, updater number, upgrade number, or notes..."
            />
            <div className="grid gap-3 sm:grid-cols-2 md:w-96">
              <SelectInput value={clientFilter} onChange={setClientFilter} options={clientOptions} placeholder="All clients" />
              <SelectInput value={updaterFilter} onChange={setUpdaterFilter} options={updaterOptions} placeholder="All updaters" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {UPGRADE_FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={chipClass(filter === key)}>
                {label} ({formatCount(countFor[key])})
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-nexus-line" aria-hidden="true" />
            <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly((current) => !current)} className={chipClass(mineOnly)}>
              My upgrades ({formatCount(myOpenCount)})
            </button>
            {hasActiveFilters ? (
              <button type="button" onClick={clearFilters} className="rounded-control px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:text-zinc-200">
                Clear filters
              </button>
            ) : null}
            <span className="ml-auto text-xs text-zinc-400">{visibleRecords.length} shown</span>
          </div>
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
        <UpgradeTable
          data={data}
          groups={visibleRecords.length ? groups : []}
          loading={loading && !value}
          error={error}
          empty={
            hasActiveFilters
              ? { title: "No upgrades match these filters.", description: "Clear the filters to see every upgrade." }
              : {
                  title: "No client upgrades here yet.",
                  description: "Add Client Upgrade records a client that needs an upgrade, or one that has already been upgraded."
                }
          }
        />
      </section>
    </Shell>
  );
}

// A client typed into a picker's "create" option is held locally (not saved to
// the server) until the record itself saves, same as a new Client on
// CreateDeliveryPage.
function clientUpgradeClientPayload(value, clients) {
  if (!value) return {};
  const selected = clients.find((client) => String(client.id) === String(value));
  if (!selected) return {};
  return selected.__pending ? { client_name_input: selected.name } : { client: selected.id };
}

function clientUpgradePayload(form, clients) {
  return {
    ...clientUpgradeClientPayload(form.client, clients),
    upgrade_date: form.upgradeDate || null,
    upgrade_time: form.status === "upgraded" ? null : form.upgradeTime || null,
    status: form.status,
    updater: form.updater ? Number(form.updater) : null,
    assigned_to: form.assignedTo ? Number(form.assignedTo) : null,
    notes: form.notes
  };
}

function clientUpgradeValidation(form) {
  if (!form.client) return "Choose the client.";
  if (form.status === "upgraded") {
    if (!form.upgradeDate) return "Choose the date the upgrade was done.";
    if (!form.updater) return "Choose the updater that was used.";
  } else if (form.upgradeTime && !form.upgradeDate) {
    return "Choose a planned date for the planned time.";
  }
  return "";
}

// Choices for the upgrade form: active updaters (newest number first) and the
// users who can be assigned, plus whatever the record already has even if it can
// no longer be chosen.
function useUpgradeChoices(data, record) {
  const updaters = useUpgradeResource(
    data.permissions?.canViewUpdater ? data.api.updaters : "",
    "Could not load updaters."
  ).value;
  const canAssign = Boolean(data.permissions?.canCreateClientUpgrade || data.permissions?.canEditClientUpgrade);
  const users = useUpgradeResource(canAssign ? data.api.clientUpgradeAssignees : "", "Could not load users.").value;

  const updaterOptions = [...(updaters || [])]
    .filter((updater) => updater.isactive)
    .sort(compareUpdaterNumbers)
    .map((updater) => [String(updater.id), updater.number]);
  // "(inactive)" is only claimed once the list has loaded and shows it.
  if (record?.updater && !updaterOptions.some(([id]) => id === String(record.updater))) {
    const inactive = updaters?.some((updater) => updater.id === record.updater && !updater.isactive);
    updaterOptions.push([String(record.updater), `${record.updater_number}${inactive ? " (inactive)" : ""}`]);
  }
  const assigneeOptions = (users || []).map((user) => [String(user.id), user.name]);
  if (record?.assigned_to && !assigneeOptions.some(([id]) => id === String(record.assigned_to))) {
    assigneeOptions.push([String(record.assigned_to), `${record.assigned_to_name}${users ? " (unavailable)" : ""}`]);
  }
  return { updaterOptions, assigneeOptions };
}

// Field order (convention 7): date and time, client, status, updater, assigned
// user, notes. The summary and detail rows follow the same order.
function UpgradeFormFields({ data, form, onField, onStatus, partyLookups, choices }) {
  const isUpgraded = form.status === "upgraded";
  return (
    <>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label={isUpgraded ? "Upgrade Date" : "Planned Date (optional)"} required={isUpgraded}>
          <DateInput value={form.upgradeDate} onChange={(value) => onField("upgradeDate", value)} />
        </Field>
        {isUpgraded ? null : (
          <Field label="Planned Time (optional)">
            <TextInput type="time" value={form.upgradeTime} onChange={(value) => onField("upgradeTime", value)} />
          </Field>
        )}
        <SearchableCreatableSelect
          label="Client"
          required
          value={form.client}
          onChange={(value) => onField("client", value)}
          options={partyLookups.clients}
          onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
          placeholder="Search or create client..."
        />
        <Field label="Status" required>
          <SelectInput value={form.status} onChange={onStatus} options={UPGRADE_STATUS_OPTIONS} placeholder="Select status" />
        </Field>
        <div>
          <Field label={isUpgraded ? "Updater" : "Updater (optional)"} required={isUpgraded}>
            <SelectInput value={form.updater} onChange={(value) => onField("updater", value)} options={choices.updaterOptions} placeholder="No updater" />
          </Field>
          {data.permissions?.canViewUpdater ? (
            <a href={data.routes.updaters} className="mt-2 inline-flex text-xs font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
              Manage updaters
            </a>
          ) : null}
        </div>
        <Field label="Assigned To (optional)">
          <SelectInput value={form.assignedTo} onChange={(value) => onField("assignedTo", value)} options={choices.assigneeOptions} placeholder="Nobody" />
        </Field>
      </div>
      <div className="mt-5">
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onField("notes", value)} placeholder="Anything worth remembering" />
        </Field>
      </div>
    </>
  );
}

const EMPTY_UPGRADE_FORM = {
  status: "needs_upgrade",
  upgradeDate: "",
  upgradeTime: "",
  client: "",
  updater: "",
  assignedTo: "",
  notes: ""
};

function CreateClientUpgradePage({ data }) {
  const [form, setForm] = useState(EMPTY_UPGRADE_FORM);
  const partyLookups = usePartyLookups(data, { clients: true });
  const choices = useUpgradeChoices(data, null);
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const isUpgraded = form.status === "upgraded";

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function changeStatus(status) {
    // Done upgrades need a date: default to today. A waiting client's planned
    // date is optional, so leave it empty unless one was typed.
    setForm((current) => ({
      ...current,
      status,
      upgradeDate: status === "upgraded" && !current.upgradeDate ? todayLocal() : current.upgradeDate
    }));
  }

  async function saveUpgrade() {
    setSaving(true);
    try {
      const problem = clientUpgradeValidation(form);
      if (problem) throw new Error(problem);

      const response = await fetch(data.api.clientUpgrades, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(clientUpgradePayload(form, partyLookups.clients))
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save client upgrade.");
      }

      showSuccess(isUpgraded ? "Upgrade recorded." : "Client added to the upgrade list.");
      navigateAfterDelay(data.routes.clientUpgradeRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  const optionLabel = (options, value) => options.find(([id]) => id === value)?.[1];
  const clientName = partyLookups.clients.find((client) => String(client.id) === String(form.client))?.name;

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Add Client Upgrade</h1>
              <p className="bim-page-description">Add a client that needs an upgrade, or one that has already been upgraded.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/upgrades/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveUpgrade} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="refresh-cw" className="h-4 w-4" />
                Save
              </button>
            </div>
          </header>

          <FormSection icon="refresh-cw" title="Upgrade Information" subtitle="Needs an upgrade (date, time and assigned user are optional) or already upgraded (date and updater are required).">
            <UpgradeFormFields data={data} form={form} onField={updateField} onStatus={changeStatus} partyLookups={partyLookups} choices={choices} />
          </FormSection>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Upgrade Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label={isUpgraded ? "Upgrade Date" : "Planned Date"} value={form.upgradeDate ? formatDate(form.upgradeDate) : "-"} />
              {isUpgraded ? null : <DetailRow label="Planned Time" value={form.upgradeTime || "-"} />}
              <DetailRow label="Client" value={clientName || "-"} strong />
              <DetailRow label="Status" value={isUpgraded ? "Upgraded" : "Needs Upgrade"} highlight />
              <DetailRow label="Updater" value={optionLabel(choices.updaterOptions, form.updater) || "-"} />
              <DetailRow label="Assigned To" value={optionLabel(choices.assigneeOptions, form.assignedTo) || "-"} />
              <DetailRow label="Notes" value={form.notes || "-"} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function ClientUpgradeRecordDetailPage({ data }) {
  const upgradeId = (data.currentPath || window.location.pathname).match(/\/operations\/upgrades\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [form, setForm] = useState(EMPTY_UPGRADE_FORM);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();
  const canEdit = Boolean(data.permissions?.canEditClientUpgrade);
  const canCancel = Boolean(data.permissions?.canCancelClientUpgrade);
  const partyLookups = usePartyLookups(data, { clients: true, enabled: editing });
  const choices = useUpgradeChoices(data, record);
  const wantsMarkUpgraded = new URLSearchParams(window.location.search).get("upgraded") === "1";

  useEffect(() => {
    const controller = new AbortController();

    async function loadUpgrade() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(data.api.clientUpgradeDetail.replace("{id}", upgradeId), {
          signal: controller.signal
        });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Client upgrade record was not found." : "Could not load client upgrade record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadUpgrade();
    return () => controller.abort();
  }, [data.api.clientUpgradeDetail, upgradeId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setForm({
      status: record.status === "cancelled" ? "needs_upgrade" : record.status,
      upgradeDate: record.upgrade_date || "",
      upgradeTime: upgradeTime(record),
      client: record.client ? String(record.client) : "",
      updater: record.updater ? String(record.updater) : "",
      assignedTo: record.assigned_to ? String(record.assigned_to) : "",
      notes: record.notes || ""
    });
  }, [record]);

  // "Mark Upgraded" in the list lands here with the edit panel already open and
  // set to Upgraded, dated today (the day it is clicked), replacing any planned
  // date -- that date was only the plan.
  useEffect(() => {
    if (record && wantsMarkUpgraded && canEdit && record.status === "needs_upgrade") {
      setEditing(true);
      setForm((current) => ({
        ...current,
        status: "upgraded",
        upgradeDate: todayLocal()
      }));
    }
  }, [record, wantsMarkUpgraded, canEdit]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function changeStatus(status) {
    // Moving a record that is not upgraded yet to Upgraded dates it today, replacing
    // the planned date. A record that was already upgraded keeps its date.
    setForm((current) => ({
      ...current,
      status,
      upgradeDate:
        status === "upgraded" && record?.status !== "upgraded" ? todayLocal() : current.upgradeDate
    }));
  }

  async function saveEdit() {
    if (!canEdit) return;
    setSaving(true);
    setEditError("");
    try {
      const problem = clientUpgradeValidation(form);
      if (problem) throw new Error(problem);
      const response = await fetch(data.api.clientUpgradeDetail.replace("{id}", upgradeId), {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(clientUpgradePayload(form, partyLookups.clients))
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update client upgrade.");
      }
      setEditing(false);
      setMessage("Client upgrade updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setEditError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  async function cancelUpgrade() {
    if (!canCancel) return;
    setCancelling(true);
    setMessage("");
    try {
      if (!cancelReason.trim()) throw new Error("Enter a cancellation reason.");
      const endpoint = data.api.clientUpgradeDetail.replace("{id}", upgradeId).replace(/\/$/, "/cancel/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ cancel_reason: cancelReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not cancel client upgrade.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setMessage("Client upgrade record cancelled.");
      setReloadKey((current) => current + 1);
    } catch (cancelError) {
      showError(cancelError.message);
    } finally {
      setCancelling(false);
    }
  }

  // Reloading after a save keeps the page on screen.
  if (loading && !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading client upgrade record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Client upgrade record was not found."}
        </div>
      </Shell>
    );
  }

  const isOpen = record.status !== "cancelled";
  const isUpgraded = record.status === "upgraded";

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/upgrades/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to client upgrades
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.client_name}</h1>
            <Status status={upgradeStatusLabel(record)} statusClass={record.status} />
            {record.due_group === "overdue" ? <Status status="Overdue" statusClass="overdue" /> : null}
          </div>
          <p className="bim-page-description">{record.upgrade_number}</p>
          {record.status === "needs_upgrade" && !record.upgrade_date ? (
            <p className="mt-1 text-xs text-zinc-400">Set a planned date to add this upgrade to your calendar.</p>
          ) : null}
        </div>
        {isOpen ? (
          <div className="flex flex-wrap items-center gap-3">
            <AddToCalendarLink data={data} record={record} />
            {canEdit && !isUpgraded ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditing(true);
                  changeStatus("upgraded");
                }}
              >
                <Icon name="check-circle-2" className="h-4 w-4" />
                Mark as Upgraded
              </Button>
            ) : null}
            {canEdit ? (
              <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
            {canCancel ? (
              <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                <RotateCcw className="h-4 w-4" />
                Cancel Record
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      {editing && canEdit && isOpen ? (
        <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="bim-section-title">Edit upgrade details</h2>
              <p className="bim-page-description">Every field on this record can be corrected.</p>
            </div>
            <Button type="button" variant="ghost" onClick={() => { setEditing(false); setEditError(""); }}>
              <X className="h-4 w-4" />
              Close
            </Button>
          </div>
          <div className="mt-5">
            <UpgradeFormFields data={data} form={form} onField={updateField} onStatus={changeStatus} partyLookups={partyLookups} choices={choices} />
          </div>
          {editError ? <p className="mt-4 text-sm font-semibold text-[var(--tone-red-text)]">{editError}</p> : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <Button type="button" variant="primary" loading={saving} onClick={saveEdit}>
              <Save className="h-4 w-4" />
              Save Details
            </Button>
            <Button type="button" variant="secondary" onClick={() => { setEditing(false); setEditError(""); }}>
              Cancel
            </Button>
          </div>
        </section>
      ) : null}

      {cancelOpen && canCancel && isOpen ? (
        <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
          <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel upgrade record</h2>
          <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
            Cancel only if this entry was added by mistake. The record is kept, marked as cancelled.
          </p>
          <div className="mt-4">
            <Field label="Cancellation reason" required>
              <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Why is this record being cancelled?" />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button type="button" variant="danger" loading={cancelling} onClick={cancelUpgrade}>
              <RotateCcw className="h-4 w-4" />
              Confirm Cancel
            </Button>
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              Keep Record
            </Button>
          </div>
        </section>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
          <SectionTitle title="Upgrade Details" />
          <dl className="mt-4 divide-y divide-nexus-line">
            <DetailRow label={isUpgraded ? "Upgrade Date" : "Planned Date"} value={record.upgrade_date ? formatDate(record.upgrade_date) : "-"} />
            {isUpgraded ? null : <DetailRow label="Planned Time" value={upgradeTime(record) || "-"} />}
            <DetailRow
              label="Client"
              strong
              value={<EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name}</EntityLink>}
            />
            <DetailRow label="Status" value={upgradeStatusLabel(record)} highlight />
            <DetailRow label="Updater" value={<UpdaterLink data={data} id={record.updater} number={record.updater_number} />} />
            <DetailRow label="Assigned To" value={record.assigned_to_name || "-"} />
            <DetailRow label="Notes" value={record.notes || "-"} />
            {!isOpen ? <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} /> : null}
            {!isOpen ? <DetailRow label="Cancel Reason" value={record.cancel_reason || "-"} /> : null}
          </dl>
        </section>

        <aside className="rounded-lg border border-nexus-line bg-nexus-panel p-4 xl:self-start">
          <h2 className="bim-section-title">Activity</h2>
          <dl className="divide-y divide-nexus-line pt-2">
            <DetailRow label="Reference" value={record.upgrade_number} />
            <DetailRow label="Added By" value={record.created_by_name || "-"} />
            <DetailRow label="Added On" value={formatDate(record.crdate)} />
          </dl>
        </aside>
      </div>
      <RecordHistory data={data} type="client_upgrade" id={upgradeId} refreshKey={reloadKey} />
    </Shell>
  );
}

// A client's current version (updater of the latest Upgraded record, chosen by
// the server) and every upgrade it has had.
function ClientUpgradeSection({ data, clientId }) {
  const { value, loading, error } = useUpgradeResource(
    data.api.clientUpgradeHistory.replace("{id}", clientId),
    "Could not load this client's upgrades."
  );
  const current = value?.current_version;

  return (
    <section className="mt-5 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Upgrades">
      <div className="px-4 py-4">
        <h2 className="bim-section-title">Upgrades</h2>
        {loading || error ? null : (
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2 text-sm text-zinc-400">
            Current version
            {current ? (
              <>
                <span className="font-mono text-2xl font-semibold text-white">
                  <UpdaterLink data={data} id={current.updater} number={current.updater_number} />
                </span>
                upgraded {formatDate(current.upgrade_date)}
              </>
            ) : (
              <span className="font-semibold text-zinc-200">not recorded yet</span>
            )}
          </p>
        )}
      </div>
      <div className="border-t border-nexus-line">
        <UpgradeTable
          data={data}
          groups={[{ key: "history", rows: value?.upgrades || [] }]}
          showClient={false}
          loading={loading}
          error={error}
          empty={{ title: "No upgrades for this client yet.", description: "Upgrades added for this client are listed here." }}
        />
      </div>
    </section>
  );
}

function updaterActiveStatus(updater) {
  return <Status status={updater.isactive ? "Active" : "Inactive"} statusClass={updater.isactive ? "available" : "inactive"} />;
}

function UpdaterRecordsPage({ data }) {
  const canCreate = Boolean(data.permissions?.canCreateUpdater);
  const [query, setQuery] = useState("");
  const endpoint = query.trim() ? `${data.api.updaters}?${new URLSearchParams({ q: query.trim() })}` : data.api.updaters;
  const { value, loading, error } = useUpgradeResource(endpoint, "Could not load updaters.");
  const updaters = [...(value || [])].sort(compareUpdaterNumbers);
  const countCell = (count, tone = "text-zinc-200") => (
    <td className={`px-4 py-4 font-semibold ${count ? tone : "text-zinc-400"}`}>{count === null ? "-" : formatCount(count)}</td>
  );

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Updaters</h1>
          <p className="bim-page-description">The software updaters clients are upgraded to, and how far each rollout has got.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {data.permissions?.canViewClientUpgrade ? (
            <Button as="a" href={data.routes.clientUpgradeRecords} variant="outline">
              <Icon name="refresh-cw" className="h-4 w-4" />
              Client Upgrades
            </Button>
          ) : null}
          {canCreate ? (
            <Button as="a" href={data.routes.createUpdater} variant="primary">
              <Plus className="h-4 w-4" />
              Add Updater
            </Button>
          ) : null}
        </div>
      </header>

      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="md:flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search updater number or notes..."
          />
          <span className="text-xs text-zinc-400">{updaters.length} shown</span>
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Updater</th>
                <th className="px-4 py-3 font-medium">Release Date</th>
                <th className="px-4 py-3 font-medium">Overdue</th>
                <th className="px-4 py-3 font-medium">Planned</th>
                <th className="px-4 py-3 font-medium">Upgraded</th>
                <th className="px-4 py-3 font-medium">Notes</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading && !value ? (
                <TableMessage message="Loading updaters..." />
              ) : error ? (
                <TableMessage message={error} />
              ) : updaters.length ? (
                updaters.map((updater) => {
                  const href = `/operations/updaters/${updater.id}/`;
                  return (
                    <ClickableRow key={updater.id} href={href} className="border-t border-nexus-line hover:bg-zinc-900/70">
                      <td className="px-4 py-4">
                        <RecordNumberLink href={href}>{updater.number}</RecordNumberLink>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-zinc-300">{formatDate(updater.release_date)}</td>
                      {countCell(updater.overdue_count, "text-[var(--tone-red-text)]")}
                      {countCell(updater.planned_count)}
                      {countCell(updater.upgraded_count, "text-[var(--tone-green-text)]")}
                      <td className="px-4 py-4 text-zinc-300">{updater.notes || "-"}</td>
                      <td className="px-4 py-4">{updaterActiveStatus(updater)}</td>
                    </ClickableRow>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="7">
                    <EmptyState
                      className="border-t border-nexus-line"
                      title={query.trim() ? "No updaters match this search." : "No updaters yet."}
                      description="Add Updater records a version that clients can be upgraded to."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </Shell>
  );
}

function updaterPayload(form) {
  return {
    release_date: form.releaseDate || null,
    number: form.number.trim(),
    notes: form.notes
  };
}

// Release date, updater number, (active), notes -- the form, the edit panel and
// the summary share this order (convention 7).
function UpdaterFormFields({ form, onField, showActive = false }) {
  return (
    <>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Release Date (optional)">
          <DateInput value={form.releaseDate} onChange={(value) => onField("releaseDate", value)} />
        </Field>
        <Field label="Updater Number" required>
          <TextInput value={form.number} onChange={(value) => onField("number", value)} placeholder="e.g. 742" />
        </Field>
      </div>
      {showActive ? (
        <label className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-zinc-300">
          <input
            type="checkbox"
            checked={form.isactive}
            onChange={(event) => onField("isactive", event.target.checked)}
            className="h-4 w-4 rounded border-nexus-line bg-black"
          />
          Active (can be chosen and rolled out)
        </label>
      ) : null}
      <div className="mt-5">
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onField("notes", value)} placeholder="What this updater changes" />
        </Field>
      </div>
    </>
  );
}

function CreateUpdaterPage({ data }) {
  const [form, setForm] = useState({ releaseDate: "", number: "", notes: "" });
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveUpdater() {
    setSaving(true);
    try {
      if (!form.number.trim()) throw new Error("Enter the updater number.");
      const response = await fetch(data.api.updaters, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify(updaterPayload(form))
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save the updater.");
      }
      const saved = await response.json();
      showSuccess("Updater saved.");
      navigateAfterDelay(`/operations/updaters/${saved.id}/`);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Add Updater</h1>
              <p className="bim-page-description">Add a version that clients can be upgraded to.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button as="a" href={data.routes.updaters} variant="secondary">
                <X className="h-4 w-4" />
                Cancel
              </Button>
              <Button type="button" variant="primary" disabled={saving} onClick={saveUpdater}>
                <Save className="h-4 w-4" />
                Save Updater
              </Button>
            </div>
          </header>

          <FormSection icon="layers" title="Updater Information" subtitle="The number must be new to the catalogue.">
            <UpdaterFormFields form={form} onField={updateField} />
          </FormSection>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Updater Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Release Date" value={form.releaseDate ? formatDate(form.releaseDate) : "-"} />
              <DetailRow label="Updater Number" value={form.number || "-"} strong />
              <DetailRow label="Notes" value={form.notes || "-"} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function updaterIdFromPath(data) {
  return (data.currentPath || window.location.pathname).match(/\/operations\/updaters\/(\d+)\//)?.[1];
}

function UpdaterDetailPage({ data }) {
  const updaterId = updaterIdFromPath(data);
  const canEdit = Boolean(data.permissions?.canEditUpdater);
  const canViewUpgrades = Boolean(data.permissions?.canViewClientUpgrade);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ releaseDate: "", number: "", notes: "", isactive: true });
  const detail = useUpgradeResource(
    data.api.updaterDetail.replace("{id}", updaterId),
    "Updater was not found.",
    reloadKey
  );
  const upgrades = useUpgradeResource(
    canViewUpgrades ? `${data.api.clientUpgrades}?updater=${updaterId}` : "",
    "Could not load the clients for this updater."
  );
  const updater = detail.value;

  useEffect(() => {
    if (!updater) return;
    setForm({
      releaseDate: updater.release_date || "",
      number: updater.number,
      notes: updater.notes || "",
      isactive: updater.isactive
    });
  }, [updater]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveEdit() {
    setSaving(true);
    setEditError("");
    try {
      if (!form.number.trim()) throw new Error("Enter the updater number.");
      const response = await fetch(data.api.updaterDetail.replace("{id}", updaterId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify({ ...updaterPayload(form), isactive: form.isactive })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update the updater.");
      }
      setEditing(false);
      setMessage("Updater saved.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setEditError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  if (!updater) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          {detail.error || "Loading updater..."}
        </div>
      </Shell>
    );
  }

  const records = upgrades.value || [];
  const groups = UPDATER_CLIENT_GROUPS.map(([key, label, dueGroups]) => ({
    key,
    label,
    rows: records.filter((record) => dueGroups.includes(record.due_group))
  }));

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.updaters} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to updaters
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">Updater {updater.number}</h1>
            {updaterActiveStatus(updater)}
          </div>
          <p className="bim-page-description">Every client with this updater and where it stands.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canEdit ? (
            <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
              <Edit3 className="h-4 w-4" />
              Edit Details
            </Button>
          ) : null}
          {data.permissions?.canPlanRollout && updater.isactive ? (
            <Button as="a" href={`/operations/updaters/${updater.id}/rollout/`} variant="primary">
              <Plus className="h-4 w-4" />
              Plan Rollout
            </Button>
          ) : null}
        </div>
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      {editing && canEdit ? (
        <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
          <h2 className="bim-section-title">Edit updater details</h2>
          <div className="mt-5">
            <UpdaterFormFields form={form} onField={updateField} showActive />
          </div>
          {editError ? <p className="mt-4 text-sm font-semibold text-[var(--tone-red-text)]">{editError}</p> : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <Button type="button" variant="primary" loading={saving} onClick={saveEdit}>
              <Save className="h-4 w-4" />
              Save Details
            </Button>
            <Button type="button" variant="secondary" onClick={() => { setEditing(false); setEditError(""); }}>
              Cancel
            </Button>
          </div>
        </section>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
          <SectionTitle title="Updater Details" />
          <dl className="mt-4 divide-y divide-nexus-line">
            <DetailRow label="Release Date" value={formatDate(updater.release_date)} />
            <DetailRow label="Updater Number" value={updater.number} strong />
            <DetailRow label="Active" value={updater.isactive ? "Yes" : "No"} />
            <DetailRow label="Notes" value={updater.notes || "-"} />
          </dl>
        </section>
        <aside className="rounded-lg border border-nexus-line bg-nexus-panel p-4 xl:self-start">
          <h2 className="bim-section-title">Activity</h2>
          <dl className="divide-y divide-nexus-line pt-2">
            <DetailRow label="Added By" value={updater.created_by_name || "-"} />
            <DetailRow label="Added On" value={formatDate(updater.crdate)} />
          </dl>
        </aside>
      </div>

      {canViewUpgrades ? (
        <section className="mt-5 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Clients">
          <PanelHeader title="Clients" badge={records.length ? formatCount(records.length) : null} />
          <div className="border-t border-nexus-line">
            <UpgradeTable
              data={data}
              groups={records.length ? groups : []}
              showUpdater={false}
              loading={upgrades.loading}
              error={upgrades.error}
              empty={{ title: "No clients have this updater yet.", description: "Plan Rollout adds the clients that need it." }}
            />
          </div>
        </section>
      ) : null}
      <RecordHistory data={data} type="updater" id={updaterId} refreshKey={reloadKey} />
    </Shell>
  );
}

const ROLLOUT_EXISTING_LABELS = { needs_upgrade: "Already planned", upgraded: "Already upgraded" };

// What a saved rollout did: the records created and the clients skipped.
function RolloutResult({ data, updater, result }) {
  const sections = [
    {
      key: "created",
      title: "Planned",
      rows: result.created.map((record) => ({
        id: record.id,
        number: record.upgrade_number,
        client: record.client,
        clientName: record.client_name,
        detail: record.upgrade_date ? formatDate(record.upgrade_date) : "No date"
      }))
    },
    {
      key: "skipped",
      title: "Skipped",
      rows: result.skipped.map((row) => ({
        id: row.upgrade_id,
        number: row.upgrade_number,
        client: row.client,
        clientName: row.client_name,
        detail: ROLLOUT_EXISTING_LABELS[row.status]
      }))
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Rollout saved</h1>
          <p className="bim-page-description" role="status">
            Updater {updater.number}: {formatCount(result.created.length)} planned, {formatCount(result.skipped.length)} skipped.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button as="a" href={`/operations/updaters/${updater.id}/rollout/`} variant="outline">
            Plan more clients
          </Button>
          <Button as="a" href={`/operations/updaters/${updater.id}/`} variant="primary">
            Back to updater {updater.number}
          </Button>
        </div>
      </header>

      {sections.map((section) =>
        section.rows.length ? (
          <section key={section.key} className="mb-5 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title={section.title} badge={formatCount(section.rows.length)} />
            <div className="overflow-x-auto border-t border-nexus-line">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-zinc-800/80 text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Client</th>
                    <th className="px-4 py-3 font-medium">{section.key === "created" ? "Planned Date" : "Reason"}</th>
                    <th className="px-4 py-3 font-medium">Record</th>
                  </tr>
                </thead>
                <tbody>
                  {section.rows.map((row) => {
                    const href = `/operations/upgrades/${row.id}/`;
                    return (
                      <ClickableRow key={row.id} href={href} className="border-t border-nexus-line hover:bg-zinc-900/70">
                        <td className="px-4 py-4 font-semibold text-white">
                          <EntityLink href={`/clients/${row.client}/`}>{row.clientName}</EntityLink>
                        </td>
                        <td className="px-4 py-4 text-zinc-300">{row.detail}</td>
                        <td className="px-4 py-4">
                          <RecordNumberLink href={href}>{row.number}</RecordNumberLink>
                        </td>
                      </ClickableRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null
      )}
    </Shell>
  );
}

function UpdaterRolloutPage({ data }) {
  const updaterId = updaterIdFromPath(data);
  const detail = useUpgradeResource(data.api.updaterDetail.replace("{id}", updaterId), "Updater was not found.");
  const candidates = useUpgradeResource(data.api.updaterRollout.replace("{id}", updaterId), "Could not load clients.");
  const [sharedDate, setSharedDate] = useState("");
  const [perClient, setPerClient] = useState(false);
  const [clientDates, setClientDates] = useState({});
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState([]);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const { showError } = useToast();
  const updater = detail.value;

  if (!updater) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          {detail.error || "Loading updater..."}
        </div>
      </Shell>
    );
  }

  if (result) return <RolloutResult data={data} updater={updater} result={result} />;

  const clients = candidates.value || [];
  const byId = new Map(clients.map((client) => [client.id, client]));
  const term = search.trim().toLowerCase();
  const matches = term ? clients.filter((client) => client.name.toLowerCase().includes(term)) : clients;
  const notYet = clients.filter((client) => !client.existing);
  const chosen = selected.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const skipCount = chosen.filter((client) => client.existing).length;
  // A client's own date starts from the shared one until it is changed.
  const dateFor = (id) => clientDates[id] ?? sharedDate;

  function toggleClient(id) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function saveRollout() {
    setSaving(true);
    try {
      if (!chosen.length) throw new Error("Choose at least one client.");
      const response = await fetch(data.api.updaterRollout.replace("{id}", updaterId), {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify({
          entries: chosen.map((client) => ({
            client: client.id,
            upgrade_date: (perClient ? dateFor(client.id) : sharedDate) || null
          }))
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not plan the rollout. Nothing was saved.");
      }
      setResult(await response.json());
    } catch (saveError) {
      showError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Plan Rollout</h1>
              <p className="bim-page-description">Add Needs Upgrade records for updater {updater.number}. Clients who already have it are skipped.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button as="a" href={`/operations/updaters/${updater.id}/`} variant="secondary">
                <X className="h-4 w-4" />
                Cancel
              </Button>
              <Button type="button" variant="primary" disabled={saving || !chosen.length || !updater.isactive} onClick={saveRollout}>
                <Save className="h-4 w-4" />
                Save Rollout
              </Button>
            </div>
          </header>

          {updater.isactive ? null : (
            <p className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel2 px-4 py-3 text-sm font-semibold text-zinc-300">
              Updater {updater.number} is inactive, so it cannot be rolled out.
            </p>
          )}

          <FormSection icon="refresh-cw" title="Rollout Information" subtitle="The planned date is optional.">
            {perClient ? (
              <p className="text-sm text-zinc-400">Set each client's date under Planned Dates below.</p>
            ) : (
              <div className="max-w-sm">
                <Field label="Planned Date (optional)">
                  <DateInput value={sharedDate} onChange={setSharedDate} />
                </Field>
              </div>
            )}
            <label className="mt-4 flex items-center gap-2 text-sm font-semibold text-zinc-300">
              <input
                type="checkbox"
                checked={perClient}
                onChange={(event) => setPerClient(event.target.checked)}
                className="h-4 w-4 rounded border-nexus-line bg-black"
              />
              Set a date per client
            </label>
          </FormSection>

          <FormSection icon="clients" title="Clients" subtitle="Search and tick the clients to plan.">
            <div className="flex flex-col gap-3 md:flex-row md:items-center">
              <SearchBar className="md:flex-1" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search clients..." />
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={!notYet.length} onClick={() => setSelected(notYet.map((client) => client.id))}>
                  All clients not yet on this updater ({formatCount(notYet.length)})
                </Button>
                <Button type="button" variant="secondary" disabled={!selected.length} onClick={() => setSelected([])}>
                  Clear
                </Button>
              </div>
            </div>
            <ul className="mt-4 max-h-96 divide-y divide-nexus-line overflow-auto rounded-md border border-nexus-line">
              {matches.map((client) => (
                <li key={client.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 hover:bg-nexus-panel2">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={selected.includes(client.id)}
                      onChange={() => toggleClient(client.id)}
                      className="h-4 w-4 rounded border-nexus-line bg-black"
                    />
                    <span className="min-w-0 break-words font-semibold text-zinc-200">{client.name}</span>
                    <span className="whitespace-nowrap text-xs text-zinc-400">
                      {client.current_version ? `on ${client.current_version}` : "no version recorded"}
                    </span>
                  </label>
                  {client.existing ? (
                    <a href={`/operations/upgrades/${client.existing.id}/`} className="inline-flex items-center gap-2 text-xs">
                      <Status status={ROLLOUT_EXISTING_LABELS[client.existing.status]} statusClass={client.existing.status} />
                      <span className="font-mono font-bold text-[var(--bim-orange-text)]">{client.existing.upgrade_number}</span>
                    </a>
                  ) : null}
                </li>
              ))}
              {matches.length ? null : (
                <li className="px-3 py-4 text-sm text-zinc-400">
                  {candidates.loading ? "Loading clients..." : candidates.error || "No clients match."}
                </li>
              )}
            </ul>
          </FormSection>

          {perClient && chosen.length ? (
            <FormSection icon="clock-3" title="Planned Dates" subtitle="One date per selected client; leave empty for no date.">
              <div className="grid gap-4 md:grid-cols-2">
                {chosen.map((client) => (
                  <Field key={client.id} label={client.existing ? `${client.name} (will be skipped)` : client.name}>
                    <DateInput
                      value={dateFor(client.id)}
                      disabled={Boolean(client.existing)}
                      onChange={(value) => setClientDates((current) => ({ ...current, [client.id]: value }))}
                    />
                  </Field>
                ))}
              </div>
            </FormSection>
          ) : null}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-5 xl:h-fit">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Rollout Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Planned Date" value={perClient ? "Per client" : sharedDate ? formatDate(sharedDate) : "No date"} />
              <DetailRow label="Clients Selected" value={formatCount(chosen.length)} strong />
              <DetailRow label="Updater" value={updater.number} />
              <DetailRow label="To Be Planned" value={formatCount(chosen.length - skipCount)} highlight />
              <DetailRow label="Will Be Skipped" value={formatCount(skipCount)} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function RemovalRecordsPage({ data }) {
  const canCreateRemoval = Boolean(data.permissions?.canCreateRemoval);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRemovals() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.removals}?${params.toString()}`
          : data.api.removals;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load removal records.");
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRemovals();
    return () => controller.abort();
  }, [data.api.removals, query]);

  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const currentMonth = todayLocal().slice(0, 7);
  const thisMonthCount = records.filter(
    (record) => (record.removal_date || "").slice(0, 7) === currentMonth
  ).length;
  const latestRecord = records[0];
  const removalKpis = [
    {
      label: "Removal Records",
      value: formatCount(records.length),
      detail: "permanent removals",
      icon: "package-x",
      tone: records.length > 0 ? "danger" : "neutral"
    },
    {
      label: "Removed Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "This Month",
      value: formatCount(thisMonthCount),
      detail: "removed so far this month",
      icon: "clock-3",
      tone: thisMonthCount > 0 ? "warning" : "neutral"
    },
    {
      label: "Latest Removal",
      value: latestRecord ? formatDate(latestRecord.removal_date) : "-",
      detail: latestRecord?.removal_number || "no removals yet",
      icon: "shield-alert",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Removal Records</h1>
          <p className="bim-page-description">Track units permanently removed from inventory for damage, loss, theft, or write-off.</p>
        </div>
        {canCreateRemoval ? (
          <Button as="a" href={data.routes.createRemoval} variant="primary">
            <Plus className="h-4 w-4" />
            Remove Unit
          </Button>
        ) : null}
      </header>

      <KpiGrid items={removalKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search removal number, reason, notes, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <RemovalRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function RemovalRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Removal</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Removal Date</th>
              <th className="px-4 py-3 font-medium">Units</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading removal records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/removals/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/removals/${record.id}/`}>
                      {record.removal_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Removed by {record.removed_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-white">{record.reason_label || "-"}</td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.removal_date)}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="4">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No removal records yet."
                    description="Remove Unit permanently takes a unit out of inventory for damage, loss, theft, or write-off."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RemovalRecordDetailPage({ data }) {
  const removalId = (data.currentPath || window.location.pathname).match(/\/operations\/removals\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRemoval() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.removalDetail.replace("{id}", removalId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Removal record was not found." : "Could not load removal record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRemoval();
    return () => controller.abort();
  }, [data.api.removalDetail, removalId]);

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading removal record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Removal record was not found."}
        </div>
      </Shell>
    );
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/removals/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to removals
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.removal_number}</h1>
            <Status status="Removed" statusClass="removed" />
          </div>
          <p className="bim-page-description">This removal is permanent. Units do not return to active stock.</p>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Removal Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Removal Date" value={formatDate(record.removal_date)} />
              <DetailRow label="Reason" value={record.reason_label || "-"} />
              <DetailRow label="Removed By" value={record.removed_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
            </dl>
          </section>

          <RemovalItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Removal Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.removal_number} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function RemovalItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Removed Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Unit ID</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No removed units are linked to this record.
        </p>
      )}
    </section>
  );
}

function CreateRemovalPage({ data }) {
  const today = todayLocal();
  const [form, setForm] = useState({
    removalDate: today,
    reason: "",
    notes: ""
  });
  const [units, setUnits] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const response = await fetch(`${data.api.productUnits}?exclude_status=sold,removed&with_location=1`, {
        signal: controller.signal
      });
      setUnits(response.ok ? await response.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.productUnits]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveRemoval() {
    setSaving(true);
    try {
      if (!form.reason || !selectedUnits.length) {
        throw new Error("Reason and at least one stock unit are required.");
      }

      const response = await fetch(data.api.removals, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          reason: form.reason,
          removal_date: form.removalDate || null,
          notes: form.notes,
          unit_ids: selectedUnits.map((unit) => unit.id)
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create removal record.");
      }

      const created = await response.json();
      showSuccess("Unit removed from inventory.");
      navigateAfterDelay(created.id ? `/operations/removals/${created.id}/` : data.routes.removalRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Remove Unit</h1>
              <p className="bim-page-description">Permanently remove a unit from inventory for damage, loss, theft, or write-off.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/removals/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveRemoval} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="package-x" className="h-4 w-4" />
                Save Removal
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="package-x" title="Removal Information" subtitle="Permanent removal details for selected stock units.">
              <div className="grid gap-5">
                <Field label="Removal Date">
                  <DateInput value={form.removalDate} onChange={(value) => updateField("removalDate", value)} />
                </Field>
                <Field label="Reason" required>
                  <SelectInput
                    value={form.reason}
                    onChange={(value) => updateField("reason", value)}
                    options={REMOVAL_REASON_OPTIONS}
                    placeholder="Select a reason..."
                  />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Eligible Units" subtitle="Any unit not already sold or removed can be selected -- available, reserved, issued, or in repair.">
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search product, SKU, barcode, or serial..."
              />
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit, available) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">
                          {unit.product_name}
                          <AvailableCount available={available} className="ml-2" />
                        </span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                        {unit.location && unit.status !== "available" ? (
                          <span className="mt-1 block text-xs text-zinc-400">{unit.location.text}</span>
                        ) : null}
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No units selected for removal yet." />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Removal Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Removal Date" value={formatDate(form.removalDate)} />
              <DetailRow
                label="Reason"
                value={REMOVAL_REASON_OPTIONS.find(([value]) => value === form.reason)?.[1] || "-"}
              />
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function ClientReturnRecordsPage({ data }) {
  const canCreateClientReturn = Boolean(data.permissions?.canCreateClientReturn);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadClientReturns() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.clientReturns}?${params.toString()}`
          : data.api.clientReturns;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load client return records.");
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadClientReturns();
    return () => controller.abort();
  }, [data.api.clientReturns, query]);

  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const repairCount = records.filter((record) => record.resolution === "repair").length;
  const latestRecord = records[0];
  const returnKpis = [
    {
      label: "Client Returns",
      value: formatCount(records.length),
      detail: "operational return records",
      icon: "reset",
      tone: "green"
    },
    {
      label: "Returned Units",
      value: formatCount(totalUnits),
      detail: "sold units brought back",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Sent To Repair",
      value: formatCount(repairCount),
      detail: "records resolved to repair",
      icon: "wrench",
      tone: repairCount > 0 ? "warning" : "neutral"
    },
    {
      label: "Latest Return",
      value: latestRecord ? formatDate(latestRecord.return_date) : "-",
      detail: latestRecord?.return_number || "no returns yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Client Returns</h1>
          <p className="bim-page-description">Record sold units that came back from a client.</p>
        </div>
        {canCreateClientReturn ? (
          <Button as="a" href={data.routes.createClientReturn} variant="primary">
            <Plus className="h-4 w-4" />
            Create Client Return
          </Button>
        ) : null}
      </header>

      <KpiGrid items={returnKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search return number, delivery, client, received from, reason, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <ClientReturnRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function ClientReturnRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Return</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Received From</th>
              <th className="px-4 py-3 font-medium">Return Date</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Resolution</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading client return records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/client-returns/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/client-returns/${record.id}/`}>
                      {record.return_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">
                      {record.delivery_number ? <EntityLink href={record.delivery ? `/operations/deliveries/${record.delivery}/` : null} className="font-normal">{record.delivery_number}</EntityLink> : "delivery linked by item"}
                    </p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-white">
                    <EntityLink href={record.client_id ? `/clients/${record.client_id}/` : null}>{record.client_name || record.customer_name || "-"}</EntityLink>
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{record.received_from || "-"}</td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.return_date)}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <Status status={clientReturnResolutionLabel(record.resolution)} statusClass={record.resolution} />
                  </td>
                  <td className="px-4 py-4">
                    <Status status={clientReturnStatusLabel(record)} statusClass={clientReturnStatusClass(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="7">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No client returns yet."
                    description="Create Client Return records sold stock that came back without changing the original delivery."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function clientReturnStatusLabel(record) {
  return record.status === "cancelled" || record.isactive === false ? "Cancelled" : "Recorded";
}

function clientReturnStatusClass(record) {
  return record.status === "cancelled" || record.isactive === false ? "inactive" : "received";
}

function ClientReturnRecordDetailPage({ data }) {
  const returnId = (data.currentPath || window.location.pathname).match(/\/operations\/client-returns\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionMessage, setCorrectionMessage] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    returnDate: "",
    receivedFrom: "",
    reason: "",
    notes: ""
  });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();

  const isCancelled = record?.status === "cancelled" || record?.isactive === false;
  const canEditClientReturn = Boolean(data.permissions?.canEditClientReturn);
  const canCancelClientReturn = Boolean(data.permissions?.canCancelClientReturn);

  useEffect(() => {
    const controller = new AbortController();

    async function loadClientReturn() {
      setLoading(true);
      setError("");
      setNotFound(false);
      try {
        const endpoint = data.api.clientReturnDetail.replace("{id}", returnId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (response.status === 404) {
          setNotFound(true);
          setRecord(null);
          return;
        }
        if (!response.ok) {
          throw new Error("Could not load client return record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadClientReturn();
    return () => controller.abort();
  }, [data.api.clientReturnDetail, returnId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      returnDate: record.return_date || "",
      receivedFrom: record.received_from || "",
      reason: record.reason || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveClientReturnCorrection() {
    if (!canEditClientReturn) return;
    setSavingCorrection(true);
    setCorrectionError("");
    setCorrectionMessage("");
    try {
      const endpoint = data.api.clientReturnDetail.replace("{id}", returnId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          return_date: correctionForm.returnDate,
          received_from: correctionForm.receivedFrom,
          reason: correctionForm.reason,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update client return record.");
      }
      setEditing(false);
      setCorrectionMessage("Client return details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function cancelClientReturnRecord() {
    if (!canCancelClientReturn) return;
    setCancelling(true);
    setCorrectionMessage("");
    try {
      if (!cancelReason.trim()) {
        throw new Error("Enter a cancellation reason.");
      }
      const endpoint = data.api.clientReturnDetail.replace("{id}", returnId).replace(/\/$/, "/cancel/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ cancel_reason: cancelReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not cancel client return record.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setCorrectionMessage("Client return cancelled. Linked units were moved back to sold, and any linked repair record was cancelled too.");
      setReloadKey((current) => current + 1);
    } catch (cancelSaveError) {
      showError(cancelSaveError.message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.clientReturnRecords} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to client returns
          </a>
          {record ? (
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="bim-page-title">{record.return_number}</h1>
              <Status status={clientReturnStatusLabel(record)} statusClass={clientReturnStatusClass(record)} />
              <Status status={clientReturnResolutionLabel(record.resolution)} statusClass={record.resolution} />
            </div>
          ) : (
            <h1 className="bim-page-title">Client Return Record</h1>
          )}
          <p className="bim-page-description">
            Client return is not a delivery cancellation and not a financial refund or credit.
          </p>
        </div>
        {record ? (
          <div className="flex flex-wrap items-center gap-3">
            <PrintNoteButton data={data} type="client_return" id={returnId} record={record} />
            {!isCancelled && canEditClientReturn ? (
              <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
            {!isCancelled && canCancelClientReturn ? (
              <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                <RotateCcw className="h-4 w-4" />
                Cancel Record
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      {correctionMessage ? (
        <section className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/50%)] bg-green-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {correctionMessage}
        </section>
      ) : null}

      {loading ? (
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading client return record...
        </div>
      ) : error ? (
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error}
        </div>
      ) : notFound ? (
        <EmptyState
          className="rounded-lg border border-nexus-line bg-nexus-panel"
          title="Client return record not found."
          description="The record may have been removed or you may not have access."
        />
      ) : record ? (
        <>
          {editing && canEditClientReturn ? (
            <ClientReturnCorrectionPanel
              form={correctionForm}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveClientReturnCorrection}
            />
          ) : null}

          {cancelOpen && canCancelClientReturn ? (
            <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel client return record</h2>
                  <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
                    Cancellation is only allowed while the returned units are still untouched. If the return sent a unit to repair, the linked repair record is cancelled too.
                  </p>
                </div>
                <Button type="button" variant="ghost" onClick={() => setCancelOpen(false)}>
                  <X className="h-4 w-4" />
                  Close
                </Button>
              </div>
              <div className="mt-4">
                <Field label="Cancellation reason" required>
                  <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Explain the client return mistake" />
                </Field>
              </div>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button type="button" variant="danger" loading={cancelling} onClick={cancelClientReturnRecord}>
                  <RotateCcw className="h-4 w-4" />
                  Confirm Cancel
                </Button>
                <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
                  Keep Record
                </Button>
              </div>
            </section>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0 space-y-5">
              <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
                <SectionTitle title="Return Details" />
                <dl className="mt-4 divide-y divide-nexus-line">
                  <DetailRow label="Return Date" value={formatDate(record.return_date)} />
                  <DetailRow label="Original Delivery" value={record.delivery_number ? <EntityLink href={record.delivery ? `/operations/deliveries/${record.delivery}/` : null}>{record.delivery_number}</EntityLink> : "-"} />
                  <DetailRow
                    label="Client"
                    value={
                      record.client_id ? (
                        <a href={`/clients/${record.client_id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                          {record.client_name}
                        </a>
                      ) : (
                        record.client_name || record.customer_name || "-"
                      )
                    }
                  />
                  <DetailRow label="Received From" value={record.received_from || "-"} />
                  <DetailRow label="Reason" value={record.reason || "-"} />
                  <DetailRow label="Resolution" value={clientReturnResolutionLabel(record.resolution)} />
                  <DetailRow label="Received By" value={record.received_by_name || "-"} />
                  <DetailRow label="Notes" value={record.notes || "-"} />
                  {record.resolution === "repair" && record.repair_record_number ? (
                    <DetailRow
                      label="Repair Record"
                      value={
                        <a
                          href={`/operations/repairs/${record.repair_record_id}/`}
                          className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
                        >
                          {record.repair_record_number}
                        </a>
                      }
                    />
                  ) : null}
                  {record.resolution === "repair" && record.repair_record_number ? (
                    <DetailRow
                      label="Supplier"
                      value={record.repair_vendor_name || <Status status="No supplier assigned" statusClass="no_vendor" />}
                    />
                  ) : null}
                  {isCancelled ? (
                    <>
                      <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} />
                      <DetailRow label="Cancel Reason" value={record.cancel_reason || "-"} />
                    </>
                  ) : null}
                </dl>
              </section>

              <ClientReturnItemsTable items={record.items || []} />
            </div>

            <aside className="space-y-4">
              <section className="rounded-lg border border-nexus-line bg-nexus-panel">
                <PanelHeader title="Return Summary" />
                <dl className="divide-y divide-nexus-line p-4">
                  <DetailRow label="Return Date" value={formatDate(record.return_date)} />
                  <DetailRow label="Reference" value={record.return_number} />
                  <DetailRow label="Resolution" value={clientReturnResolutionLabel(record.resolution)} />
                  <DetailRow label="Status" value={clientReturnStatusLabel(record)} />
                  <DetailRow label="Units" value={record.total_units || 0} strong />
                </dl>
              </section>
            </aside>
          </div>
        </>
      ) : null}
      <SignatureSection data={data} type="client_return" id={returnId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="client_return" id={returnId} refreshKey={reloadKey} />
    </Shell>
  );
}

function ClientReturnCorrectionPanel({ form, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit client return details</h2>
          <p className="bim-page-description">
            Safe edits are limited to return date, received from, reason, and notes. The client comes from the unit's delivery and cannot be changed here.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Return Date" required>
          <DateInput value={form.returnDate} onChange={(value) => onFieldChange("returnDate", value)} />
        </Field>
        <Field label="Received From">
          <TextInput value={form.receivedFrom} onChange={(value) => onFieldChange("receivedFrom", value)} />
        </Field>
        <Field label="Reason">
          <TextInput value={form.reason} onChange={(value) => onFieldChange("reason", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function ClientReturnItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Returned Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Original Delivery</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Current Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">
                    {item.delivery_number ? <EntityLink href={item.delivery ? `/operations/deliveries/${item.delivery}/` : null} className="font-normal">{item.delivery_number}</EntityLink> : "-"}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No returned units are linked to this record.
        </p>
      )}
    </section>
  );
}

function CreateClientReturnPage({ data }) {
  const today = todayLocal();
  const deliveryId = new URLSearchParams(window.location.search).get("delivery") || "";
  const [form, setForm] = useState({
    receivedFrom: "",
    returnDate: today,
    reason: "",
    resolution: "available",
    repairVendor: "",
    notes: ""
  });
  const [units, setUnits] = useState([]);
  // Generic (no-serial) sold units, one group per product and client; each
  // group lists its unit ids oldest delivery first.
  const [genericGroups, setGenericGroups] = useState([]);
  const [query, setQuery] = useState("");
  const partyLookups = usePartyLookups(data, { suppliers: true });
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        if (deliveryId) params.set("delivery", deliveryId);
        const [response, groupsResponse] = await Promise.all([
          fetch(`${data.api.clientReturns}returnable-units/?${params.toString()}`, { signal: controller.signal }),
          fetch(`${data.api.clientReturns}returnable-generic-groups/?${params.toString()}`, { signal: controller.signal })
        ]);
        setUnits(response.ok ? await response.json() : []);
        setGenericGroups(groupsResponse.ok ? await groupsResponse.json() : []);
        setLoadError("");
      } catch (loadFailure) {
        if (loadFailure.name !== "AbortError") {
          setLoadError("Could not load sold stock units.");
        }
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [data.api.clientReturns, query, deliveryId]);

  // The client is never chosen: it is the client of the selected units' latest
  // delivery. Once the first unit is picked, only that client's units are offered.
  const returnClient = selectedUnits[0]?.client || null;
  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const realRows = buildUnitPickerRows(
    units.filter((unit) => !returnClient || unit.blocked_reason || unit.client?.id === returnClient.id),
    selectedIds,
    "",
    { requireQuery: false, groupGeneric: false }
  );
  // A group's units are already filtered to what a return accepts; the quantity
  // picked takes the oldest deliveries first (rank = server order).
  const genericRows = buildUnitPickerRows(
    genericGroups
      .filter((group) => !returnClient || group.client.id === returnClient.id)
      .flatMap((group) =>
        group.unit_ids.map((id, rank) => ({
          id,
          rank,
          product: group.product,
          product_name: group.product_name,
          product_sku: group.product_sku,
          serial_number: "",
          serial_is_generated: true,
          status: "sold",
          status_label: "Sold",
          client: group.client,
          countLabel: "returnable"
        }))
      ),
    selectedIds,
    "",
    { requireQuery: false }
  );
  const pickerRows = [...realRows, ...genericRows];

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
    setQuery("");
  }

  // Sold units are not preloaded: a scanned serial is searched on the server, and
  // once its results arrive an exact serial match is added straight away.
  const pendingScan = useRef("");
  useEffect(() => {
    const code = pendingScan.current;
    if (!code || query !== code) return;
    pendingScan.current = "";
    const match = findUnitBySerial(
      units.filter((unit) => !returnClient || unit.client?.id === returnClient.id),
      code
    );
    if (!match) return;
    if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }, [units]);

  function handleScan(code) {
    pendingScan.current = code;
    setQuery(code);
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveClientReturn() {
    setSaving(true);
    try {
      if (!selectedUnits.length) {
        throw new Error("Select at least one sold stock unit.");
      }
      if (form.resolution === "repair" && !form.repairVendor) {
        throw new Error("Choose the supplier for units going to repair.");
      }

      const payload = {
        received_from: form.receivedFrom,
        return_date: form.returnDate || null,
        reason: form.reason,
        resolution: form.resolution,
        ...(form.resolution === "repair"
          ? supplierPayload(form.repairVendor, partyLookups.suppliers, "repair_vendor", "repair_vendor_name_input")
          : {}),
        notes: form.notes,
        unit_ids: selectedUnits.map((unit) => unit.id)
      };
      if (deliveryId) {
        payload.delivery = Number(deliveryId);
      }

      const response = await fetch(data.api.clientReturns, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create client return.");
      }

      const created = await response.json();
      showSuccess("Client return created.");
      navigateAfterDelay(created.id ? `/operations/client-returns/${created.id}/` : data.routes.clientReturnRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Create Client Return</h1>
              <p className="bim-page-description">
                Record sold stock returned by a client. This is not a delivery cancellation and not a financial refund or credit.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/client-returns/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveClientReturn} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="reset" className="h-4 w-4" />
                Save Client Return
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="reset" title="Client Return Information" subtitle="Original delivery remains completed; this creates a separate operational return record.">
              <div className="grid gap-5">
                <Field label="Return Date">
                  <DateInput value={form.returnDate} onChange={(value) => updateField("returnDate", value)} />
                </Field>
                <Field label="Client">
                  <div className="flex h-10 items-center rounded-md border border-nexus-line bg-nexus-panel2 px-3 text-sm text-zinc-300">
                    {returnClient ? returnClient.name : "Taken from the selected units' latest delivery"}
                  </div>
                </Field>
                <Field label="Received From">
                  <TextInput value={form.receivedFrom} onChange={(value) => updateField("receivedFrom", value)} placeholder="Person who returned the unit" />
                </Field>
                <Field label="Resolution" required>
                  <SelectInput
                    value={form.resolution}
                    onChange={(value) => {
                      updateField("resolution", value);
                      if (value !== "repair") updateField("repairVendor", "");
                    }}
                    options={[
                      ["available", "Return to available"],
                      ["repair", "Send to repair"]
                    ]}
                  />
                </Field>
                {form.resolution === "repair" ? (
                  <SearchableCreatableSelect
                    label="Supplier"
                    required
                    value={form.repairVendor}
                    onChange={(value) => updateField("repairVendor", value)}
                    options={partyLookups.suppliers}
                    onCreate={pendingNamedPartyCreator(partyLookups.suppliers, partyLookups.setSuppliers)}
                    placeholder="Search or create supplier..."
                    helperText="All units in this return are sent to this supplier. Split into separate returns for different suppliers."
                  />
                ) : null}
                <Field label="Reason">
                  <TextInput value={form.reason} onChange={(value) => updateField("reason", value)} placeholder="Reason for the return" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Sold Units" subtitle="Only Sold units can be returned. All units in one return must come from the same client.">
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search by serial number, product, or SKU..."
              />
              {returnClient ? (
                <p className="mt-2 text-xs text-zinc-500">Only units delivered to {returnClient.name} are offered.</p>
              ) : null}
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      disabled={Boolean(unit.blocked_reason)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">{unit.product_name}</span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                        <span className="mt-1 block text-xs text-zinc-500">
                          {unit.blocked_reason || `${unit.client?.name || ""} - ${unit.delivery_number}`}
                        </span>
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No sold units selected for client return yet." />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Return Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Return Date" value={formatDate(form.returnDate)} />
              <DetailRow label="Client" value={returnClient?.name || "-"} />
              <DetailRow label="Resolution" value={clientReturnResolutionLabel(form.resolution)} />
              {form.resolution === "repair" ? (
                <DetailRow
                  label="Supplier"
                  value={partyLookups.suppliers.find((supplier) => String(supplier.id) === String(form.repairVendor))?.name || "-"}
                />
              ) : null}
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function clientReturnResolutionLabel(resolution) {
  if (resolution === "repair") return "Send to repair";
  if (resolution === "available") return "Return to available";
  return resolution || "-";
}

function DeliveryRecordsPage({ data }) {
  const canCreateDelivery = Boolean(data.permissions?.canCreateDelivery);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());

    async function loadDeliveryRecords() {
      setLoading(true);
      setError("");
      try {
        const endpoint = params.toString()
          ? `${data.api.deliveries}?${params.toString()}`
          : data.api.deliveries;
        const response = await fetch(endpoint, { signal: controller.signal });

        if (!response.ok) {
          throw new Error("Could not load delivery records.");
        }

        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadDeliveryRecords();
    return () => controller.abort();
  }, [data.api.deliveries, query]);

  // Warranty returns are zero-value hand-backs of repaired units, not sales, so
  // they stay out of these totals (they still show in the table below).
  const saleRecords = records.filter((record) => !record.is_warranty_return);
  const totalUnits = saleRecords.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const recentRecord = saleRecords[0];
  const completedCount = saleRecords.filter((record) => record.status === "completed").length;
  const deliveryKpis = [
    {
      label: "Delivery Records",
      value: formatCount(saleRecords.length),
      detail: "stock exit records",
      icon: "delivery",
      tone: "indigo"
    },
    {
      label: "Delivered Units",
      value: formatCount(totalUnits),
      detail: "physical units issued",
      icon: "box",
      tone: "blue"
    },
    {
      label: "Completed",
      value: formatCount(completedCount),
      detail: "operational delivery records",
      icon: "check-circle-2",
      tone: "green"
    },
    {
      label: "Latest Delivery",
      value: recentRecord ? formatDate(recentRecord.delivery_date) : "-",
      detail: recentRecord?.delivery_number || "no deliveries yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Delivery Records</h1>
          <p className="bim-page-description">Review operational stock-out records.</p>
        </div>
        {canCreateDelivery ? (
          <Button as="a" href={data.routes.createDelivery} variant="primary">
            <Plus className="h-4 w-4" />
            Create Delivery
          </Button>
        ) : null}
      </header>

      <KpiGrid items={deliveryKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search delivery number, client, receiver, invoice, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <DeliveryRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function DeliveryRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Delivery</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Delivery Date</th>
              <th className="px-4 py-3 font-medium">Invoice</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading delivery records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/deliveries/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/deliveries/${record.id}/`}>
                      {record.delivery_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Created by {record.created_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-semibold text-white">
                      <EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name || record.customer_name || "-"}</EntityLink>
                    </p>
                    {record.is_warranty_return ? (
                      <div className="mt-1">
                        <Status status="Warranty return" statusClass="warranty" />
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-zinc-500">Stock exit</p>
                    )}
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.delivery_date)}</td>
                  <td className="px-4 py-4 font-mono text-xs text-zinc-400">{record.invoice_number || "-"}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <Status status={deliveryStatusLabel(record)} statusClass={deliveryStatusClass(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No delivery records yet."
                    description="Create Delivery will create the first operational stock-out record."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function DeliveryRecordDetailPage({ data }) {
  const deliveryId = (data.currentPath || window.location.pathname).match(/\/operations\/deliveries\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionMessage, setCorrectionMessage] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    customerName: "",
    receiverName: "",
    invoiceNumber: "",
    deliveryDate: "",
    notes: "",
    items: []
  });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();

  const isCancelled = record?.status === "cancelled" || record?.isactive === false;
  const canEditDelivery = Boolean(data.permissions?.canEditDelivery);
  const canCancelDelivery = Boolean(data.permissions?.canCancelDelivery);
  const canCreateClientReturn = Boolean(data.permissions?.canCreateClientReturn);

  useEffect(() => {
    const controller = new AbortController();

    async function loadDeliveryRecord() {
      setLoading(true);
      setError("");
      setNotFound(false);
      try {
        const endpoint = data.api.deliveryDetail.replace("{id}", deliveryId);
        const response = await fetch(endpoint, { signal: controller.signal });

        if (response.status === 404) {
          setNotFound(true);
          setRecord(null);
          return;
        }
        if (!response.ok) {
          throw new Error("Could not load delivery record.");
        }

        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadDeliveryRecord();
    return () => controller.abort();
  }, [data.api.deliveryDetail, deliveryId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      customerName: record.customer_name || "",
      receiverName: record.receiver_name || "",
      invoiceNumber: record.invoice_number || "",
      deliveryDate: record.delivery_date || "",
      notes: record.notes || "",
      items: (record.items || []).map((item) => ({
        id: item.id,
        notes: item.notes || ""
      }))
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  function updateCorrectionItem(itemId, value) {
    setCorrectionForm((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.id === itemId ? { ...item, notes: value } : item
      )
    }));
  }

  async function saveDeliveryCorrection() {
    if (!canEditDelivery) return;
    setSavingCorrection(true);
    setCorrectionError("");
    setCorrectionMessage("");
    try {
      const endpoint = data.api.deliveryDetail.replace("{id}", deliveryId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          customer_name: correctionForm.customerName,
          receiver_name: correctionForm.receiverName,
          invoice_number: correctionForm.invoiceNumber,
          delivery_date: correctionForm.deliveryDate,
          notes: correctionForm.notes,
          items: correctionForm.items.map((item) => ({
            id: item.id,
            notes: item.notes || ""
          }))
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update delivery record.");
      }
      setEditing(false);
      setCorrectionMessage("Delivery details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function cancelDeliveryRecord() {
    if (!canCancelDelivery) return;
    setCancelling(true);
    setCorrectionMessage("");
    try {
      if (!cancelReason.trim()) {
        throw new Error("Enter a cancellation reason.");
      }
      const endpoint = data.api.deliveryDetail.replace("{id}", deliveryId).replace(/\/$/, "/cancel/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ cancel_reason: cancelReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not cancel delivery record.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setCorrectionMessage("Delivery record cancelled. Linked untouched sold units were moved back to available stock.");
      setReloadKey((current) => current + 1);
    } catch (cancelSaveError) {
      showError(cancelSaveError.message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.deliveryRecords} className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            <ChevronRight className="h-4 w-4 rotate-180" />
            Back to Delivery Records
          </a>
          <h1 className="mt-3 bim-page-title">Delivery Record</h1>
          <p className="bim-page-description">Operational stock-out detail.</p>
        </div>
        {record ? (
          <div className="flex flex-wrap items-center gap-3">
            <Status status={deliveryStatusLabel(record)} statusClass={deliveryStatusClass(record)} />
            {record.is_warranty_return ? <Status status="Warranty return" statusClass="warranty" /> : null}
            <PrintNoteButton data={data} type="delivery" id={deliveryId} record={record} />
            {!isCancelled && (canCreateClientReturn || canEditDelivery || canCancelDelivery) ? (
              <>
                {canCreateClientReturn ? (
                  <Button as="a" href={`/operations/client-returns/new/?delivery=${record.id}`} variant="outline">
                    <Icon name="reset" className="h-4 w-4" />
                    Create Client Return
                  </Button>
                ) : null}
                {canEditDelivery ? (
                  <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                    <Edit3 className="h-4 w-4" />
                    Edit Details
                  </Button>
                ) : null}
                {canCancelDelivery ? (
                  <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                    <RotateCcw className="h-4 w-4" />
                    Cancel Record
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
      </header>

      {correctionMessage ? (
        <section className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/50%)] bg-green-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {correctionMessage}
        </section>
      ) : null}

      {loading ? (
        <section className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-sm text-zinc-500">
          Loading delivery record...
        </section>
      ) : error ? (
        <section className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-sm font-semibold text-[var(--tone-red-text)]">
          {error}
        </section>
      ) : notFound ? (
        <EmptyState
          className="rounded-lg border border-nexus-line bg-nexus-panel"
          title="Delivery record not found."
          description="The record may have been removed or you may not have access."
        />
      ) : record ? (
        <>
        {editing && canEditDelivery ? (
          <DeliveryCorrectionPanel
            form={correctionForm}
            items={record.items || []}
            saving={savingCorrection}
            error={correctionError}
            onFieldChange={updateCorrectionField}
            onItemChange={updateCorrectionItem}
            onCancel={() => {
              setEditing(false);
              setCorrectionError("");
            }}
            onSave={saveDeliveryCorrection}
          />
        ) : null}

        {cancelOpen && canCancelDelivery ? (
          <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div>
                <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel delivery record</h2>
                <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
                  Cancellation is only allowed while linked units are still active, sold, and untouched. Wrong unit, product, or serial entries should be cancelled and recreated when safe.
                </p>
              </div>
              <Button type="button" variant="ghost" onClick={() => setCancelOpen(false)}>
                <X className="h-4 w-4" />
                Close
              </Button>
            </div>
            <div className="mt-4">
              <Field label="Cancellation reason" required>
                <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Explain the delivery mistake" />
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button type="button" variant="danger" loading={cancelling} onClick={cancelDeliveryRecord}>
                <RotateCcw className="h-4 w-4" />
                Confirm Cancel
              </Button>
              <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
                Keep Record
              </Button>
            </div>
          </section>
        ) : null}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-5">
            <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <p className="bim-section-title">Delivery Number</p>
                  <h2 className="mt-2 font-mono text-2xl font-bold text-[var(--bim-orange-text)]">{record.delivery_number}</h2>
                </div>
                <div className="grid gap-3 text-sm md:min-w-48 md:text-right">
                  <div>
                    <p className="bim-helper-text">Delivery Date</p>
                    <p className="mt-1 text-zinc-300">{formatDate(record.delivery_date)}</p>
                  </div>
                  <div>
                    <p className="bim-helper-text">Status</p>
                    <p className="mt-1 text-zinc-300">{deliveryStatusLabel(record)}</p>
                  </div>
                </div>
              </div>

              <dl className="mt-5 grid gap-4 md:grid-cols-2">
                <DetailRow label="Client" value={<EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name || record.customer_name || "-"}</EntityLink>} strong />
                <DetailRow label="Receiver" value={record.receiver_name || "-"} />
                <DetailRow label="Delivery Date" value={formatDate(record.delivery_date)} />
                <DetailRow label="Invoice Number" value={record.invoice_number || "-"} />
                {record.from_reservation_number ? (
                  <DetailRow
                    label="From Reservation"
                    value={
                      <a href={`/operations/reservations/${record.from_reservation}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                        {record.from_reservation_number}
                      </a>
                    }
                  />
                ) : null}
                {record.from_repair_number ? (
                  <DetailRow
                    label="From Repair"
                    value={
                      <a href={`/operations/repairs/${record.from_repair}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                        {record.from_repair_number}
                      </a>
                    }
                  />
                ) : null}
                <ClientRequestLinksRow requests={record.client_requests} />
                <DetailRow label="Created By" value={record.created_by_name || "-"} />
                <DetailRow label="Total Units" value={formatCount(record.total_units || 0)} highlight />
                <DetailRow label="Status" value={deliveryStatusLabel(record)} />
              </dl>

              {record.notes ? (
                <div className="mt-5 rounded-lg border border-nexus-line bg-nexus-panel2 p-4">
                  <p className="bim-helper-text">Notes</p>
                  <p className="mt-2 text-sm text-zinc-300">{record.notes}</p>
                </div>
              ) : null}
            </section>

            <DeliveryItemsTable items={record.items || []} />
          </div>

          <aside className="rounded-lg border border-nexus-line bg-nexus-panel p-4 xl:sticky xl:top-5 xl:self-start">
            <h2 className="bim-section-title">Activity</h2>
            <div className="mt-4 space-y-3 text-sm">
              <DetailRow label="Record Status" value={deliveryStatusLabel(record)} highlight />
              <DetailRow label="Created" value={formatDate(record.crdate)} />
              <DetailRow label="Item Lines" value={formatCount(record.items?.length || 0)} />
              <DetailRow
                label="Reference Sale Price"
                value={formatCurrency(
                  (record.items || []).reduce(
                    (total, item) => total + (Number(item.sale_price) || 0),
                    0
                  )
                )}
              />
              <DetailRow label="Delivery Type" value="Operational stock exit" />
              {isCancelled ? (
                <>
                  <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} />
                  <DetailRow label="Reason" value={record.cancel_reason || "-"} />
                </>
              ) : null}
            </div>
          </aside>
        </div>
        </>
      ) : null}
      <SignatureSection data={data} type="delivery" id={deliveryId} defaultSignerName={record?.receiver_name || ""} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="delivery" id={deliveryId} refreshKey={reloadKey} />
    </Shell>
  );
}

function DeliveryCorrectionPanel({
  form,
  items,
  saving,
  error,
  onFieldChange,
  onItemChange,
  onCancel,
  onSave
}) {
  return (
    <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit delivery details</h2>
          <p className="bim-page-description">
            Safe edits are limited to client, receiver, invoice number, delivery date, notes, and item notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Client" required>
          <TextInput value={form.customerName} onChange={(value) => onFieldChange("customerName", value)} />
        </Field>
        <Field label="Receiver">
          <TextInput value={form.receiverName} onChange={(value) => onFieldChange("receiverName", value)} />
        </Field>
        <Field label="Invoice Number">
          <TextInput value={form.invoiceNumber} onChange={(value) => onFieldChange("invoiceNumber", value)} />
        </Field>
        <Field label="Delivery Date" required>
          <DateInput value={form.deliveryDate} onChange={(value) => onFieldChange("deliveryDate", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      <div className="mt-5 rounded-lg border border-nexus-line bg-nexus-panel2">
        <PanelHeader title="Item Notes" badge={formatCount(items.length)} />
        <div className="divide-y divide-nexus-line">
          {items.length ? (
            groupGenericItems(items).map((group) => {
              const item = group.item;
              const formItem = form.items.find((entry) => entry.id === item.id);
              return (
                <div key={group.key} className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_minmax(220px,0.8fr)]">
                  <div>
                    <p className="font-semibold text-white">{item.product_name}</p>
                    <p className="mt-1 font-mono text-xs text-zinc-500"><ItemSerialText entry={group} /></p>
                  </div>
                  <Field label="Line Notes">
                    <TextInput
                      value={formItem?.notes || ""}
                      onChange={(value) => group.items.forEach((member) => onItemChange(member.id, value))}
                    />
                  </Field>
                </div>
              );
            })
          ) : (
            <EmptyState
              className="border-t border-nexus-line"
              title="No item lines on this record."
              description="There are no item notes to edit."
            />
          )}
        </div>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function DeliveryItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Delivered Items" badge={formatCount(items.length)} />
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Unit</th>
              <th className="px-4 py-3 font-medium">Serial Number</th>
              <th className="px-4 py-3 font-medium">Unit Status</th>
              <th className="px-4 py-3 font-medium">Reference Sale Price</th>
              <th className="px-4 py-3 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody>
            {items.length ? (
              groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line">
                  <td className="px-4 py-4">
                    <p className="font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></p>
                    <p className="mt-1 font-mono text-xs text-zinc-500">{item.product_sku || "-"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-mono text-xs text-zinc-300">{entry.generic ? `${formatCount(entry.count)} units` : item.product_unit ? `Unit #${item.product_unit}` : "-"}</p>
                    <p className="mt-1 text-xs text-zinc-500">Product #{item.product || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-4">
                    <Status status={item.product_unit_status_label || item.product_unit_status || "-"} statusClass={item.product_unit_status || "inactive"} />
                  </td>
                  <td className="px-4 py-4">
                    <p className="text-xs text-zinc-300">{formatCurrency(item.sale_price)}</p>
                    <p className="mt-1 text-xs text-zinc-500">Reference price only</p>
                  </td>
                  <td className="px-4 py-4 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No item lines on this record."
                    description="This delivery record has no active delivered item rows."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function deliveryStatusLabel(record) {
  if (record.status === "cancelled" || record.isactive === false) return "Cancelled";
  if (record.status === "draft") return "Draft";
  return "Delivered";
}

function deliveryStatusClass(record) {
  if (record.status === "cancelled" || record.isactive === false) return "inactive";
  if (record.status === "draft") return "reserved";
  return "delivered";
}

// Whether an Inventory URL opens the Stock Units view: ?view=units, or a
// product / group filter, which only that view has.
function isStockUnitsUrl(params) {
  return params.get("view") === "units" || params.has("product") || params.has("group");
}

function InventoryPage({ data }) {
  const { showError } = useToast();
  const initialInventoryParams = new URLSearchParams(window.location.search);
  const openedOnUnits = isStockUnitsUrl(initialInventoryParams);
  const [products, setProducts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [refs, setRefs] = useState({ categories: [], brands: [] });
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  // In a Stock Units URL, ?status= is that view's chip, not the product filter.
  const [status, setStatus] = useState(() => (openedOnUnits ? "" : initialInventoryParams.get("status") || ""));
  const [stockFilter, setStockFilter] = useState(() => initialInventoryParams.get("stock") || "");
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Products (one row per catalogue item) or Stock Units (one row per serial,
  // with where it is now). Kept in the URL so refresh and links keep it.
  const [view, setView] = useState(() => (openedOnUnits ? "units" : "products"));
  const [sort, setSort] = useState({ key: "", direction: "asc" });
  const [unitRows, setUnitRows] = useState([]);

  // Each view owns the URL parameters while it is open, so one view's ?status=
  // is never read by the other.
  function changeView(nextView) {
    if (nextView === view) return;
    setView(nextView);
    const url = new URL(window.location.href);
    for (const key of ["view", "status", "stock", "product", "group"]) url.searchParams.delete(key);
    if (nextView === "units") {
      url.searchParams.set("view", "units");
    } else {
      if (status) url.searchParams.set("status", status);
      if (stockFilter) url.searchParams.set("stock", stockFilter);
    }
    window.history.replaceState(null, "", url);
  }

  function toggleSort(key) {
    setSort((current) =>
      current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" }
    );
  }

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (category) params.set("category", category);
    if (brand) params.set("brand", brand);
    if (status) params.set("status", status);

    async function loadInventory() {
      setLoading(true);
      setError("");
      try {
        const [productsResponse, summaryResponse, categoriesResponse, brandsResponse] =
          await Promise.all([
            fetch(`${data.api.products}?${params.toString()}`, { signal: controller.signal }),
            fetch(data.api.summary, { signal: controller.signal }),
            fetch(data.api.categories, { signal: controller.signal }),
            fetch(data.api.brands, { signal: controller.signal })
          ]);

        if (!productsResponse.ok || !summaryResponse.ok) {
          throw new Error("Inventory API request failed.");
        }

        const productData = await productsResponse.json();
        const summaryData = await summaryResponse.json();
        const categoryData = categoriesResponse.ok ? await categoriesResponse.json() : [];
        const brandData = brandsResponse.ok ? await brandsResponse.json() : [];

        setProducts(productData);
        setSummary(summaryData);
        setRefs({ categories: categoryData, brands: brandData });
        setSelectedId((current) => current || productData[0]?.id || null);
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadInventory();
    return () => controller.abort();
  }, [brand, category, data.api.brands, data.api.categories, data.api.products, data.api.summary, query, status]);

  // Low / out of stock are judged per group (the server sets the same flags on
  // every member), so a group's members pass or fail this filter together.
  const visibleProducts = useMemo(() => {
    if (stockFilter === "out") {
      return products.filter((product) => product.is_out_of_stock);
    }
    if (stockFilter === "low") {
      return products.filter((product) => product.is_low_stock);
    }
    return products;
  }, [products, stockFilter]);

  // A grouped product joins its group's row; ungrouped products keep their own.
  const inventoryRows = useMemo(() => buildInventoryRows(visibleProducts), [visibleProducts]);

  // Click Product or Stock to sort; click again to reverse. No sort keeps the
  // server's order. A group sorts by its name and its merged available count.
  const sortedRows = useMemo(() => {
    if (!sort.key) return inventoryRows;
    const value = (row) => (sort.key === "stock" ? inventoryRowStock(row) : inventoryRowName(row));
    const sorted = [...inventoryRows].sort((left, right) => {
      const a = value(left);
      const b = value(right);
      return a < b ? -1 : a > b ? 1 : 0;
    });
    return sort.direction === "desc" ? sorted.reverse() : sorted;
  }, [inventoryRows, sort]);

  const selectedProduct = useMemo(
    () => visibleProducts.find((product) => product.id === selectedId) || visibleProducts[0] || null,
    [visibleProducts, selectedId]
  );

  async function exportCurrentView() {
    const stamp = todayLocal();
    if (view === "units") {
      downloadCsv(
        `stock-units-${stamp}.csv`,
        ["Serial Number", "Serial Type", "Product", "SKU", "Status", "Where", "Supplier", "Cost", "Purchase Date", "Notes", "Group"],
        unitRows.map((unit) => [
          unit.serial_number,
          serialTypeLabel(unit),
          unit.product_name,
          unit.product_sku,
          unit.status_label || unit.status,
          unit.location?.text || "",
          unit.supplier_name || "",
          unit.cost,
          unit.purchase_date || "",
          unit.notes || "",
          unit.group_name || ""
        ])
      );
      return;
    }
    // One row per ungrouped product and one per group (the group's merged
    // numbers, its members not listed), in the on-screen order.
    const stockOf = (row) => (row.kind === "group" ? row.summary : row.product);
    // Who holds the reserved / issued / repair units is per-unit data, so it is
    // fetched when exporting (only if some row has such units).
    let holders = new Map();
    if (sortedRows.some((row) => stockOf(row).reserved_units || stockOf(row).issued_units || stockOf(row).repair_units)) {
      try {
        const params = new URLSearchParams({ with_location: "1", exclude_status: "available,sold,removed,inactive" });
        const response = await fetch(`${data.api.productUnits}?${params.toString()}`);
        if (!response.ok) throw new Error("unit locations unavailable");
        holders = inventoryHolders(await response.json());
      } catch {
        showError("Could not load who holds the reserved, issued and repair units, so nothing was exported. Try again.");
        return;
      }
    }
    downloadCsv(
      `inventory-${stamp}.csv`,
      [
        "Product", "Category", "Brand", "Model", "Total In Stock", "Available", "Reserved", "Issued",
        "In Repair", "Reserved For", "Assigned To", "Repair At", "Status"
      ],
      sortedRows.map((row) => {
        const stock = stockOf(row);
        const isGroup = row.kind === "group";
        const held = holders.get(row.key);
        return [
          isGroup ? row.name : stock.display_name,
          // A group mixes products, so it has no single category/brand/model.
          isGroup ? "" : stock.category_name,
          isGroup ? "" : stock.brand_name,
          isGroup ? "" : stock.model_name,
          stock.total_units,
          stock.available_units,
          stock.reserved_units,
          stock.issued_units,
          stock.repair_units,
          held?.reserved || "",
          held?.issued || "",
          held?.repair || "",
          productStatusInfo(stock).label
        ];
      })
    );
  }
  const rowStock = (row) => (row.kind === "group" ? row.summary : row.product);
  const lowStockCount = inventoryRows.filter((row) => rowStock(row).is_low_stock).length;

  // The detail panel only sits beside the table on wide screens; below that it
  // would be under the whole table, so a row opens the product page instead.
  function handleSelectProduct(productId) {
    if (!window.matchMedia("(min-width: 1280px)").matches) {
      window.location.href = `/inventory/products/${productId}/`;
      return;
    }
    setSelectedId(productId);
  }
  const outOfStockCount = inventoryRows.filter((row) => rowStock(row).is_out_of_stock).length;
  const inactiveCount = inventoryRows.filter((row) => !rowStock(row).isactive || rowStock(row).is_out_of_stock).length;
  const inventoryKpis = [
    // First 3 match Command Center's current card order (Command Center has
    // no Total Stock/Available Stock cards of its own -- those two stayed
    // Inventory-only -- and no Pending Actions card here, since that's an
    // Operations concept with no Inventory equivalent).
    {
      label: "Total Products",
      value: formatCount(summary?.total_products ?? 0),
      detail: "catalogue items",
      icon: "package",
      tone: "green",
      href: data.routes.inventory
    },
    {
      label: "Low Stock Alerts",
      value: formatCount(summary?.low_stock_products ?? 0),
      detail: "products or groups at or below threshold",
      icon: "triangle-alert",
      tone: (summary?.low_stock_products ?? 0) > 0 ? "warning" : "neutral",
      href: data.routes.lowStock
    },
    {
      label: "Out of Stock Products",
      value: formatCount(summary?.out_of_stock_products ?? outOfStockCount),
      detail: "products or groups with no available units",
      icon: "package-x",
      tone: (summary?.out_of_stock_products ?? outOfStockCount) > 0 ? "danger" : "neutral",
      href: data.routes.outOfStock
    },
    {
      label: "Total Stock",
      value: formatCount(summary?.total_stock_units ?? 0),
      detail: "available, reserved, issued & repair",
      icon: "layers",
      tone: "purple",
      href: data.routes.inventory
    },
    {
      label: "Available Stock",
      value: formatCount(summary?.available_units ?? 0),
      detail: "units ready to use",
      icon: "check-circle-2",
      tone: "green",
      href: data.routes.availableStock
    },
    {
      label: "Reserved Stock",
      value: formatCount(summary?.reserved_units ?? 0),
      detail: "pending allocation",
      icon: "clock-3",
      tone: "neutral",
      href: `${data.routes.inventory}?status=reserved`
    },
    {
      label: "Issued Stock",
      value: formatCount(summary?.issued_units ?? 0),
      detail: "assigned out",
      icon: "user-check",
      tone: "sky",
      href: `${data.routes.inventory}?status=issued`
    },
    {
      label: "Repair Stock",
      value: formatCount(summary?.repair_units ?? 0),
      detail: "under repair",
      icon: "wrench",
      tone: "yellow",
      href: `${data.routes.inventory}?status=repair`
    }
  ];

  return (
    <Shell data={data}>
      <div className={`grid gap-5 ${view === "products" ? "xl:grid-cols-[minmax(0,1fr)_320px]" : ""}`}>
        <div className="min-w-0">
          <InventoryHeader actions={data.quickActions} onExport={exportCurrentView} />
          <KpiGrid items={inventoryKpis} />

          <nav className="mt-4 flex gap-1 border-b border-nexus-line text-sm font-semibold" aria-label="Inventory view">
            {[
              ["products", "Products"],
              ["units", "Stock Units"]
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => changeView(key)}
                aria-pressed={view === key}
                className={`shrink-0 whitespace-nowrap border-b-2 px-4 py-3 ${
                  view === key ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]" : "border-transparent text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {view === "units" ? (
            <InventoryUnitsView data={data} onRowsChange={setUnitRows} />
          ) : (
          <>

          <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
            <div className="flex flex-col gap-3 xl:flex-row xl:flex-wrap xl:items-center">
              <SearchBar
                className="flex-1 xl:min-w-[18rem] xl:basis-[18rem]"
                inputClassName="placeholder:text-zinc-500"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={setQuery}
                placeholder="Search by product name, SKU, barcode, or serial..."
              />
              <span className="inline-flex items-center gap-2 text-sm text-zinc-400">
                <Filter className="h-4 w-4" />
                Filter
              </span>
              <div className="grid grid-cols-2 gap-3 xl:flex xl:flex-wrap xl:items-center">
              <Select value={category} onChange={setCategory} options={refs.categories.map((item) => [item.id, item.name])} label="Category" />
              <Select value={brand} onChange={setBrand} options={refs.brands.map((item) => [item.id, item.brandname])} label="Brand" />
              <Select
                value={status}
                onChange={(value) => {
                  setStatus(value);
                  setStockFilter("");
                }}
                options={[
                  ["available", "Available"],
                  ["reserved", "Reserved"],
                  ["issued", "Issued"],
                  ["sold", "Sold"],
                  ["repair", "Repair"],
                  ["inactive", "Inactive"],
                  ["removed", "Removed"]
                ]}
                label="Status"
              />
              <Select
                value={stockFilter}
                onChange={(value) => {
                  setStockFilter(value);
                  if (value) setStatus("");
                }}
                options={[
                  ["low", "Low Stock"],
                  ["out", "Out of Stock"]
                ]}
                label="Stock"
              />
              </div>
              <span className="text-right text-xs text-zinc-500 xl:ml-auto">
                {visibleProducts.length} products
              </span>
            </div>
          </section>

          <InventoryTable
            rows={sortedRows}
            sort={sort}
            onSort={toggleSort}
            selectedId={selectedProduct?.id}
            onSelect={handleSelectProduct}
            loading={loading}
            error={error}
            statusFilter={status}
          />
          <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
            <span>Showing {visibleProducts.length} products</span>
            <span>{lowStockCount} low stock - {inactiveCount} inactive</span>
          </div>
          </>
          )}
        </div>

        {view === "products" ? (
          <div className="hidden xl:block">
            <ProductDetail
              product={selectedProduct}
              canEditProduct={data.permissions?.canEditProduct}
            />
          </div>
        ) : null}
      </div>
    </Shell>
  );
}

// Downloads rows as a CSV file that Excel opens directly. The UTF-8 BOM keeps
// Arabic names readable, and a cell that would start a formula is prefixed so
// Excel shows it as text instead of running it.
function downloadCsv(filename, header, rows) {
  const cell = (value) => {
    let text = value === null || value === undefined ? "" : String(value);
    if (/^[=+@]/.test(text) || /^-[^0-9]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Per product, who holds its reserved / issued / repair units, as
// "Acme Ltd (2); Beta Co (1)", from the name each unit's "where" carries.
// Returns Map(row key -> {reserved, issued, repair}), where the row key is the
// inventory row's (`group-<id>` or `product-<id>`), so a group's parties are
// merged across all its products.
function inventoryHolders(units) {
  const counts = new Map();
  for (const unit of units) {
    if (!["reserved", "issued", "repair"].includes(unit.status)) continue;
    // A repair record without a supplier still counts, under "No supplier".
    const party = unit.location?.holder || (unit.status === "repair" && unit.location?.href ? "No supplier" : "");
    if (!party) continue;
    const rowKey = unit.group ? `group-${unit.group}` : `product-${unit.product}`;
    const byStatus = counts.get(rowKey) || { reserved: new Map(), issued: new Map(), repair: new Map() };
    byStatus[unit.status].set(party, (byStatus[unit.status].get(party) || 0) + 1);
    counts.set(rowKey, byStatus);
  }
  const holders = new Map();
  for (const [rowKey, byStatus] of counts) {
    const cell = (parties) =>
      [...parties]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([party, count]) => `${party} (${count})`)
        .join("; ");
    holders.set(rowKey, {
      reserved: cell(byStatus.reserved),
      issued: cell(byStatus.issued),
      repair: cell(byStatus.repair)
    });
  }
  return holders;
}

const INVENTORY_UNIT_ROW_LIMIT = 100;

// The unit's product page, opened on its Stock Units tab filtered to it.
function unitProductHref(unit) {
  return `/inventory/products/${unit.product}/?${new URLSearchParams({ unit: unit.serial_number }).toString()}`;
}

// Where a unit is now, linking to the record that holds it when there is one.
function UnitWhere({ location }) {
  if (!location) return <span>-</span>;
  return location.href ? (
    <a href={location.href} className="min-w-0 hover:text-[var(--bim-orange-text)]">
      {location.text}
    </a>
  ) : (
    <span className="min-w-0">{location.text}</span>
  );
}

// One serial in a unit list: the serial with a copy button, or "No serial" for a
// generic unit, whose made-up serial is not worth showing or copying.
function UnitSerial({ unit, href }) {
  const { showSuccess, showError } = useToast();
  const generic = Boolean(unit.serial_is_generated);
  const text = generic ? "No serial" : unit.serial_number;
  const title = generic ? "No serial was entered for this unit" : undefined;

  async function copy() {
    try {
      await copyText(unit.serial_number);
      showSuccess("Serial copied");
    } catch {
      showError("Could not copy the serial.");
    }
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      {href ? (
        <a href={href} title={title} className="min-w-0 break-all hover:text-[var(--bim-orange-hover)]">
          {text}
        </a>
      ) : (
        <span title={title} className="min-w-0 break-all">{text}</span>
      )}
      {generic ? null : (
        <button
          type="button"
          onClick={copy}
          aria-label={`Copy serial ${unit.serial_number}`}
          title="Copy serial"
          className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:bg-nexus-panel2 hover:text-[var(--bim-orange-text)]"
        >
          <Icon name="copy" className="h-3.5 w-3.5" />
        </button>
      )}
    </span>
  );
}

// Status filter chips shared by Inventory > Stock Units and the product page's
// unit register; `statuses: null` lists everything.
const STOCK_UNIT_CHIPS = [
  { key: "available", label: "Available", statuses: ["available"] },
  { key: "in_stock", label: "In stock", statuses: ["available", "reserved", "issued", "repair"] },
  { key: "reserved", label: "Reserved", statuses: ["reserved"] },
  { key: "issued", label: "Assigned", statuses: ["issued"] },
  { key: "repair", label: "Repair", statuses: ["repair"] },
  { key: "sold", label: "Sold", statuses: ["sold"] },
  { key: "removed", label: "Removed", statuses: ["removed"] },
  // Deactivated units are rarely listed, so the chip shows only when there are some.
  { key: "inactive", label: "Inactive", statuses: ["inactive"], onlyWhenPresent: true },
  { key: "all", label: "All", statuses: null }
];

function filterStockUnits(units, filter) {
  const statuses = STOCK_UNIT_CHIPS.find((chip) => chip.key === filter)?.statuses;
  return statuses ? units.filter((unit) => statuses.includes(unit.status)) : units;
}

function stockFilterLabel(filter) {
  return STOCK_UNIT_CHIPS.find((chip) => chip.key === filter)?.label.toLowerCase() || "";
}

// `units` are the ones the counts are taken from (after any search).
function StockStatusChips({ units, value, onChange, pending = false }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
      {STOCK_UNIT_CHIPS.map((chip) => {
        const count = filterStockUnits(units, chip.key).length;
        if (chip.onlyWhenPresent && !count && value !== chip.key) return null;
        return (
          <button
            key={chip.key}
            type="button"
            aria-pressed={value === chip.key}
            onClick={() => onChange(chip.key)}
            className={`inline-flex h-9 items-center gap-2 rounded-control border px-3 text-sm font-semibold ${
              value === chip.key
                ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]"
                : "border-nexus-line text-zinc-400 hover:bg-nexus-panel2 hover:text-zinc-200"
            }`}
          >
            {chip.label}
            <span className="rounded bg-nexus-panel2 px-1.5 py-0.5 text-xs text-zinc-300">
              {pending ? "-" : formatCount(count)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// Shown when the chosen status has nothing but other statuses do.
function NoUnitsUnderFilter({ filter, total, onShowAll }) {
  return (
    <>
      No {stockFilterLabel(filter)} unit matches. {formatCount(total)} {total === 1 ? "unit is" : "units are"} listed under All.{" "}
      <button
        type="button"
        onClick={onShowAll}
        className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
      >
        Show all
      </button>
    </>
  );
}

// The Stock Units filter held in the URL: ?status=<chip or status>, plus an
// optional ?product=<id> or ?group=<id>. Anything unknown falls back to the default.
function readStockUnitParams() {
  const params = new URLSearchParams(window.location.search);
  const status = params.get("status");
  const known = STOCK_UNIT_CHIPS.map((chip) => chip.key);
  const id = (key) => (/^\d+$/.test(params.get(key) || "") ? params.get(key) : "");
  return {
    filter: known.includes(status) ? status : "available",
    product: id("product"),
    group: id("product") ? "" : id("group")
  };
}

function writeStockUnitParams({ filter, product, group }) {
  const url = new URL(window.location.href);
  url.searchParams.set("view", "units");
  url.searchParams.set("status", filter);
  for (const [key, value] of [["product", product], ["group", group]]) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(null, "", url);
}

// Inventory > Stock Units: every serial across all products (or of the one
// product / group in the URL), with where it is now (computed by the server:
// ?with_location=1), searchable and scannable, each editable with the same form
// as the product page. The status chips filter the loaded units, so their counts
// follow the search. Units of grouped products sit under their group's row
// (merged numbers, expand arrow); a search or a non-default filter opens them so
// a scanned serial is never hidden.
function InventoryUnitsView({ data, onRowsChange }) {
  const [query, setQuery] = useState("");
  const [params, setParams] = useState(readStockUnitParams);
  const [units, setUnits] = useState([]);
  const [products, setProducts] = useState([]);
  const [groups, setGroups] = useState({});
  const [expanded, setExpanded] = useState(() => new Set());
  const [showEmpty, setShowEmpty] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editingUnit, setEditingUnit] = useState(null);
  const canEdit = Boolean(data.permissions?.canEditStockUnit);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const search = new URLSearchParams({ with_location: "1" });
      if (query.trim()) search.set("q", query.trim());
      if (params.product) search.set("product", params.product);
      if (params.group) search.set("group", params.group);
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`${data.api.productUnits}?${search.toString()}`, { signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          throw new Error("Stock-unit details require stock-unit access.");
        }
        if (!response.ok) throw new Error("Could not load stock units.");
        setUnits(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setUnits([]);
          setError(loadError.message);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [data.api.productUnits, query, params.product, params.group]);

  // Merged numbers and the member breakdown of every group, from the product list.
  useEffect(() => {
    const controller = new AbortController();
    fetch(data.api.products, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : []))
      .then((productList) => {
        const next = {};
        for (const row of buildInventoryRows(productList)) {
          if (row.kind === "group") next[row.groupId] = row;
        }
        setProducts(productList);
        setGroups(next);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [data.api.products]);

  const listedUnits = useMemo(() => filterStockUnits(units, params.filter), [units, params.filter]);

  useEffect(() => {
    onRowsChange?.(listedUnits);
  }, [listedUnits, onRowsChange]);

  function changeParams(changes) {
    const next = { ...params, ...changes };
    setParams(next);
    writeStockUnitParams(next);
  }

  // The product or group the list is limited to, named for the removable label.
  const scopeName = params.product
    ? products.find((product) => String(product.id) === params.product)?.display_name || `Product #${params.product}`
    : params.group
      ? groups[params.group]?.name || `Group #${params.group}`
      : "";

  const visibleUnits = useMemo(() => listedUnits.slice(0, INVENTORY_UNIT_ROW_LIMIT), [listedUnits]);

  // Ungrouped units stay one row each; a group's units gather under one row,
  // placed where its first unit would have been.
  const entries = useMemo(() => {
    const list = [];
    const byGroup = new Map();
    for (const unit of visibleUnits) {
      if (!unit.group) {
        list.push({ key: `unit-${unit.id}`, unit });
        continue;
      }
      let entry = byGroup.get(unit.group);
      if (!entry) {
        entry = { key: `group-${unit.group}`, groupId: unit.group, name: unit.group_name, units: [] };
        byGroup.set(unit.group, entry);
        list.push(entry);
      }
      entry.units.push(unit);
    }
    return list;
  }, [visibleUnits]);

  const filtering = Boolean(query.trim() || scopeName || !["available", "all"].includes(params.filter));
  const isOpen = (groupId) => filtering || expanded.has(groupId);

  function toggleIn(setter, id) {
    setter((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const groupSummaryText = (entry) => {
    const summary = groups[entry.groupId]?.summary;
    if (!summary) return `${entry.units.length} ${entry.units.length === 1 ? "unit" : "units"}`;
    return `${summary.total_units} in stock - ${summary.available_units} available - ${summary.reserved_units} reserved - ${summary.issued_units} issued - ${summary.repair_units} in repair`;
  };

  // Each member's own numbers; members with nothing in stock stay hidden until
  // "Show empty" is on.
  const renderGroupMembers = (entry) => {
    const members = groups[entry.groupId]?.members || [];
    const empty = members.filter((member) => member.total_units === 0);
    const shown = showEmpty.has(entry.groupId) ? members : members.filter((member) => member.total_units > 0);
    if (!members.length) return null;
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
        {shown.map((member) => (
          <span key={member.id}>
            <span className="font-semibold text-zinc-200">{member.display_name}</span>: {member.available_units} available / {member.total_units} in stock
          </span>
        ))}
        {empty.length ? (
          <button
            type="button"
            onClick={() => toggleIn(setShowEmpty, entry.groupId)}
            className="font-semibold text-[var(--bim-orange-text)] hover:text-white"
          >
            {showEmpty.has(entry.groupId) ? "Hide empty" : `Show empty (${empty.length})`}
          </button>
        ) : null}
      </div>
    );
  };

  const renderGroupToggle = (entry) => (
    <button
      type="button"
      aria-expanded={isOpen(entry.groupId)}
      aria-label={`${isOpen(entry.groupId) ? "Collapse" : "Expand"} ${entry.name}`}
      onClick={(event) => {
        event.stopPropagation();
        toggleIn(setExpanded, entry.groupId);
      }}
      className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:text-white"
    >
      <ChevronRight className={`h-4 w-4 transition-transform ${isOpen(entry.groupId) ? "rotate-90" : ""}`} />
    </button>
  );

  const renderMobileUnit = (unit, nested = false) => (
    <ClickableRow as="li" key={unit.id} href={unitProductHref(unit)} className={`py-3 ${nested ? "bg-nexus-panel2 pl-8 pr-4" : "px-4"}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 font-mono text-sm font-semibold text-[var(--bim-orange-text)]">
          <UnitSerial unit={unit} href={unitProductHref(unit)} />
        </span>
        <Status status={unit.status_label || unit.status} statusClass={unit.status} />
      </div>
      <p className="mt-1 text-sm font-semibold text-white">
        <EntityLink href={productHref(unit.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{unit.product_name}</EntityLink>
      </p>
      <p className="mt-0.5 text-xs text-zinc-500">{serialTypeLabel(unit)} serial</p>
      <div className="mt-1 flex items-center justify-between gap-3 text-sm text-zinc-400">
        <UnitWhere location={unit.location} />
        {canEdit ? (
          <button
            type="button"
            onClick={() => setEditingUnit(unit)}
            className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--bim-orange-text)]"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit
          </button>
        ) : null}
      </div>
    </ClickableRow>
  );

  const renderDesktopUnit = (unit, nested = false) => (
    <ClickableRow key={unit.id} href={unitProductHref(unit)} className={`border-t border-nexus-line hover:bg-nexus-panel2/60 ${nested ? "bg-nexus-panel2" : ""}`}>
      <td className={`py-3 font-mono text-xs font-semibold text-[var(--bim-orange-text)] ${nested ? "pl-12 pr-4" : "px-4"}`}>
        <UnitSerial unit={unit} href={unitProductHref(unit)} />
      </td>
      <td className="px-4 py-3 text-zinc-400">{serialTypeLabel(unit)}</td>
      <td className="px-4 py-3">
        <p className="font-semibold text-white">
          <EntityLink href={productHref(unit.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{unit.product_name}</EntityLink>
        </p>
        <p className="mt-0.5 font-mono text-xs text-zinc-500">{unit.product_sku}</p>
      </td>
      <td className="px-4 py-3">
        <Status status={unit.status_label || unit.status} statusClass={unit.status} />
      </td>
      <td className="px-4 py-3 text-zinc-300">
        <UnitWhere location={unit.location} />
      </td>
      <td className="px-4 py-3 text-zinc-400">
        {unit.supplier_name ? <EntityLink href={unit.supplier ? `/suppliers/${unit.supplier}/` : null} className="font-normal">{unit.supplier_name}</EntityLink> : "-"}
      </td>
      <td className="px-4 py-3 text-zinc-400">{formatDate(unit.purchase_date)}</td>
      {canEdit ? (
        <td className="px-4 py-3 text-right">
          <button
            type="button"
            onClick={() => setEditingUnit(unit)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--bim-orange-text)] hover:text-white"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit
          </button>
        </td>
      ) : null}
    </ClickableRow>
  );

  const columnCount = canEdit ? 8 : 7;

  return (
    <>
      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search serial, product, client, employee, supplier, group, SKU, or barcode..."
          />
          <span className="text-right text-xs text-zinc-500 md:ml-auto">
            {loading ? "Loading..." : `${formatCount(listedUnits.length)} units`}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StockStatusChips
            units={units}
            value={params.filter}
            onChange={(filter) => changeParams({ filter })}
            pending={loading && !units.length}
          />
          {scopeName ? (
            <span className="inline-flex h-9 max-w-full items-center gap-2 rounded-control border border-[var(--bim-orange-focus)] pl-3 pr-1 text-sm text-zinc-200">
              <span className="truncate">
                {params.product ? "Product" : "Group"}: <span className="font-semibold">{scopeName}</span>
              </span>
              <button
                type="button"
                onClick={() => changeParams({ product: "", group: "" })}
                aria-label="Show all products"
                title="Show all products"
                className="grid h-7 w-7 shrink-0 place-items-center rounded text-zinc-400 hover:bg-nexus-panel2 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </span>
          ) : null}
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
        {error ? (
          <p className="px-4 py-5 text-sm text-[var(--tone-red-text)]">{error}</p>
        ) : !loading && !listedUnits.length ? (
          <p className="px-4 py-5 text-sm text-zinc-400">
            {units.length ? (
              <NoUnitsUnderFilter filter={params.filter} total={units.length} onShowAll={() => changeParams({ filter: "all" })} />
            ) : (
              "No stock unit matches this search."
            )}
          </p>
        ) : (
          <>
          <ul className="divide-y divide-nexus-line md:hidden">
            {entries.map((entry) =>
              entry.unit ? (
                renderMobileUnit(entry.unit)
              ) : (
                <Fragment key={entry.key}>
                  <li className="bg-nexus-panel2/40 px-4 py-3" onClick={() => toggleIn(setExpanded, entry.groupId)}>
                    <div className="flex items-center gap-2">
                      {renderGroupToggle(entry)}
                      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{entry.name}</p>
                      <span className="text-xs text-zinc-500">Group</span>
                    </div>
                    <p className="mt-1 pl-8 text-xs text-zinc-400">{groupSummaryText(entry)}</p>
                    {isOpen(entry.groupId) ? <div className="mt-2 pl-8">{renderGroupMembers(entry)}</div> : null}
                  </li>
                  {isOpen(entry.groupId) ? entry.units.map((unit) => renderMobileUnit(unit, true)) : null}
                </Fragment>
              )
            )}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-zinc-800/80 text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Serial Number</th>
                  <th className="px-4 py-3 font-medium">Serial Type</th>
                  <th className="px-4 py-3 font-medium">Product</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Where</th>
                  <th className="px-4 py-3 font-medium">Supplier</th>
                  <th className="px-4 py-3 font-medium">Purchased</th>
                  {canEdit ? <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th> : null}
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) =>
                  entry.unit ? (
                    renderDesktopUnit(entry.unit)
                  ) : (
                    <Fragment key={entry.key}>
                      <tr
                        className="cursor-pointer border-t border-nexus-line bg-nexus-panel2/40 hover:bg-zinc-900/70"
                        onClick={() => toggleIn(setExpanded, entry.groupId)}
                      >
                        <td className="px-4 py-3" colSpan={columnCount}>
                          <div className="flex items-center gap-3">
                            {renderGroupToggle(entry)}
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-zinc-800 text-[var(--bim-orange-text)]">
                              <Icon name={workflowMeta.product_groups.icon} className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-white">
                                {entry.name} <span className="ml-1 text-xs font-normal text-zinc-500">Group</span>
                              </p>
                              <p className="mt-0.5 text-xs text-zinc-400">{groupSummaryText(entry)}</p>
                            </div>
                          </div>
                          {isOpen(entry.groupId) ? (
                            <div className="mt-2 pl-[3.75rem]" onClick={(event) => event.stopPropagation()}>
                              {renderGroupMembers(entry)}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                      {isOpen(entry.groupId) ? entry.units.map((unit) => renderDesktopUnit(unit, true)) : null}
                    </Fragment>
                  )
                )}
              </tbody>
            </table>
          </div>
          </>
        )}
        {listedUnits.length > visibleUnits.length ? (
          <p className="border-t border-nexus-line px-4 py-3 text-xs text-zinc-500">
            Showing {visibleUnits.length} of {formatCount(listedUnits.length)} units. Search or filter by status to find others; Export includes all of them.
          </p>
        ) : null}
      </section>

      {editingUnit ? (
        <EditUnitModal
          data={data}
          unit={editingUnit}
          onClose={() => setEditingUnit(null)}
          onSaved={(updated) => {
            // The edit response has no "where"; the unit has not moved, so keep it.
            setUnits((current) =>
              current.map((unit) => (unit.id === updated.id ? { ...updated, location: unit.location } : unit))
            );
            setEditingUnit(null);
          }}
        />
      ) : null}
    </>
  );
}

function InventoryHeader({ actions, onExport }) {
  const addProduct = actions.find((action) => action.label === "Add Product");
  const groupsLink = actions.find((action) => action.label === "Product Groups");
  return (
    <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div>
        <h1 className="bim-page-title">Inventory</h1>
        <p className="bim-page-description">Manage products and stock availability.</p>
      </div>
      <div className="flex items-center gap-3 text-sm">
        <button
          type="button"
          onClick={onExport}
          title="Download what is listed below as a CSV file (opens in Excel)"
          className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel"
        >
          <Icon name="upload" className="h-4 w-4" />
          Export
        </button>
        {groupsLink?.enabled && groupsLink.href ? (
          <a
            href={groupsLink.href}
            title="Interchangeable products counted and alerted on as one"
            className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel"
          >
            <Icon name={workflowMeta.product_groups.icon} className="h-4 w-4" />
            Groups
          </a>
        ) : null}
        {addProduct?.enabled && addProduct.href ? (
          <a className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black" href={addProduct.href}>
            <Plus className="h-4 w-4" />
            Add Product
          </a>
        ) : null}
      </div>
    </header>
  );
}

function Select({ value, onChange, options, label }) {
  return (
    <select
      aria-label={label}
      className="h-10 rounded-md border border-nexus-line bg-nexus-panel2 px-3 text-sm text-zinc-300 outline-none"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{label}</option>
      {options.map(([optionValue, optionLabel]) => (
        <option key={optionValue} value={optionValue}>
          {optionLabel}
        </option>
      ))}
    </select>
  );
}

function SortableHeader({ label, sortKey, sort, onSort }) {
  const active = sort?.key === sortKey;
  return (
    <button type="button" onClick={() => onSort?.(sortKey)} className="inline-flex items-center gap-1 font-medium hover:text-white">
      {label}
      <ChevronDown
        className={`h-3.5 w-3.5 transition-transform ${active ? "text-[var(--bim-orange-text)]" : "opacity-40"} ${
          active && sort.direction === "desc" ? "rotate-180" : ""
        }`}
      />
    </button>
  );
}

// A product's group, only while that group is active (the API leaves the group
// stock out otherwise).
function groupIdOf(product) {
  return product.group_stock ? product.group : null;
}

// Inventory rows: one per ungrouped product and one per group, the group's
// members nested inside it. Built from the products the API returned, so a
// filter that hides a member just leaves it out of the expansion; the group's
// own numbers are always the merged ones for the whole group.
function buildInventoryRows(products) {
  const rows = [];
  const groups = new Map();
  for (const product of products) {
    const groupId = groupIdOf(product);
    if (!groupId) {
      rows.push({ key: `product-${product.id}`, kind: "product", product });
      continue;
    }
    let row = groups.get(groupId);
    if (!row) {
      row = {
        key: `group-${groupId}`,
        kind: "group",
        groupId,
        name: product.group_name,
        // Same field names as a product, so StockBar and ProductStatus take it as is.
        summary: {
          ...product.group_stock,
          isactive: true,
          display_name: product.group_name,
          is_low_stock: product.is_low_stock,
          is_out_of_stock: product.is_out_of_stock
        },
        members: []
      };
      groups.set(groupId, row);
      rows.push(row);
    }
    row.members.push(product);
  }
  return rows;
}

function inventoryRowStock(row) {
  return Number((row.kind === "group" ? row.summary : row.product).available_units) || 0;
}

function inventoryRowName(row) {
  return String(row.kind === "group" ? row.name : row.product.display_name || "").toLowerCase();
}

// A member with nothing in stock (and nothing under the Status filter, if one
// is set). Hidden in a group's expansion until "Show empty" is pressed.
function isEmptyMember(product, statusFilter) {
  const field = STOCK_COLUMN_STATUS_FIELD[statusFilter];
  return product.total_units === 0 && (!field || (product[field] ?? 0) === 0);
}

function InventoryTable({ rows, sort, onSort, selectedId, onSelect, loading, error, statusFilter }) {
  const [expanded, setExpanded] = useState(() => new Set());
  const [showEmpty, setShowEmpty] = useState(() => new Set());

  function toggleIn(setter, id) {
    setter((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="w-[52%] px-4 py-3 font-medium md:w-[30%]" aria-sort={sort?.key === "name" ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>
                <SortableHeader label="Product" sortKey="name" sort={sort} onSort={onSort} />
              </th>
              <th className="hidden w-[12%] px-4 py-3 font-medium md:table-cell">Category</th>
              <th className="hidden w-[16%] px-4 py-3 font-medium md:table-cell">Brand / Model</th>
              <th className="hidden w-[14%] px-4 py-3 font-medium md:table-cell">SKU</th>
              <th className="w-[24%] px-4 py-3 font-medium md:w-[16%]" aria-sort={sort?.key === "stock" ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>
                <SortableHeader label="Stock" sortKey="stock" sort={sort} onSort={onSort} />
              </th>
              <th className="w-[24%] px-4 py-3 font-medium md:w-[12%]">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading Inventory..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : rows.length ? (
              rows.map((row) =>
                row.kind === "group" ? (
                  <InventoryGroupRows
                    key={row.key}
                    row={row}
                    expanded={expanded.has(row.groupId)}
                    onToggle={() => toggleIn(setExpanded, row.groupId)}
                    showEmpty={showEmpty.has(row.groupId)}
                    onToggleEmpty={() => toggleIn(setShowEmpty, row.groupId)}
                    selectedId={selectedId}
                    onSelect={onSelect}
                    statusFilter={statusFilter}
                  />
                ) : (
                  <InventoryProductRow
                    key={row.key}
                    product={row.product}
                    selected={selectedId === row.product.id}
                    onSelect={onSelect}
                    statusFilter={statusFilter}
                  />
                )
              )
            ) : (
              <TableMessage message="No products found." />
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function InventoryProductRow({ product, selected, onSelect, statusFilter, nested = false }) {
  return (
    <tr
      className={`cursor-pointer border-t border-nexus-line hover:bg-zinc-900/70 ${nested ? "bg-nexus-panel2" : ""} ${
        selected ? "bg-amber-950/20 outline outline-1 outline-[rgb(var(--bim-orange-focus-rgb)/50%)]" : ""
      }`}
      onClick={() => onSelect(product.id)}
    >
      <td className={`py-4 ${nested ? "pl-9 pr-3 md:pl-12 md:pr-4" : "px-3 md:px-4"}`}>
        <div className="flex min-w-0 items-center gap-3">
          <Avatar product={product} />
          <div className="min-w-0">
            <p className="truncate font-semibold text-white">{product.display_name}</p>
            <p className="mt-1 truncate font-mono text-xs text-zinc-500">{product.sku}</p>
          </div>
        </div>
      </td>
      <td className="hidden truncate px-4 py-4 text-zinc-400 md:table-cell">{product.category_name}</td>
      <td className="hidden px-4 py-4 md:table-cell">
        <p className="truncate text-zinc-200">{product.brand_name}</p>
        <p className="mt-1 truncate font-mono text-xs text-zinc-500">{product.model_name}</p>
      </td>
      <td className="hidden truncate px-4 py-4 font-mono text-xs text-[var(--bim-orange-text)] md:table-cell">{product.sku}</td>
      <td className="px-3 py-4 md:px-4">
        <StockBar product={product} statusFilter={statusFilter} />
      </td>
      <td className="px-3 py-4 md:px-4">
        <ProductStatus product={product} />
      </td>
    </tr>
  );
}

// A group's row (merged numbers, expand arrow) and, when open, its members with
// their own numbers. Members with nothing in stock stay hidden unless "Show
// empty" is on.
function InventoryGroupRows({ row, expanded, onToggle, showEmpty, onToggleEmpty, selectedId, onSelect, statusFilter }) {
  const summary = row.summary;
  const emptyMembers = row.members.filter((member) => isEmptyMember(member, statusFilter));
  const visibleMembers = showEmpty ? row.members : row.members.filter((member) => !isEmptyMember(member, statusFilter));
  const categories = [...new Set(row.members.map((member) => member.category_name))];

  return (
    <>
      <tr className="cursor-pointer border-t border-nexus-line bg-nexus-panel2/40 hover:bg-zinc-900/70" onClick={onToggle}>
        <td className="px-3 py-4 md:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={`${expanded ? "Collapse" : "Expand"} ${row.name}`}
              onClick={(event) => {
                event.stopPropagation();
                onToggle();
              }}
              className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:text-white"
            >
              <ChevronRight className={`h-4 w-4 transition-transform ${expanded ? "rotate-90" : ""}`} />
            </button>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-zinc-800 text-[var(--bim-orange-text)]">
              <Icon name={workflowMeta.product_groups.icon} className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold text-white">{row.name}</p>
              <p className="mt-1 truncate text-xs text-zinc-500">
                Group - {summary.member_count} {summary.member_count === 1 ? "product" : "products"}
              </p>
            </div>
          </div>
        </td>
        <td className="hidden truncate px-4 py-4 text-zinc-400 md:table-cell">{categories.length === 1 ? categories[0] : "Various"}</td>
        <td className="hidden px-4 py-4 text-zinc-500 md:table-cell">-</td>
        <td className="hidden px-4 py-4 text-zinc-500 md:table-cell">-</td>
        <td className="px-3 py-4 md:px-4">
          <StockBar product={summary} statusFilter={statusFilter} />
        </td>
        <td className="px-3 py-4 md:px-4">
          <ProductStatus product={summary} />
        </td>
      </tr>
      {expanded ? (
        <>
          {visibleMembers.map((member) => (
            <InventoryProductRow
              key={member.id}
              product={member}
              nested
              selected={selectedId === member.id}
              onSelect={onSelect}
              statusFilter={statusFilter}
            />
          ))}
          {emptyMembers.length || !visibleMembers.length ? (
            <tr className="border-t border-nexus-line bg-nexus-panel2">
              <td colSpan="6" className="px-4 py-2.5 pl-9 text-xs text-zinc-500 md:pl-12">
                {!visibleMembers.length ? "No member has stock. " : null}
                {emptyMembers.length ? (
                  <>
                    {showEmpty
                      ? `Showing ${emptyMembers.length} empty ${emptyMembers.length === 1 ? "member" : "members"}. `
                      : `${emptyMembers.length} empty ${emptyMembers.length === 1 ? "member" : "members"} hidden. `}
                    <button
                      type="button"
                      onClick={onToggleEmpty}
                      className="font-semibold text-[var(--bim-orange-text)] hover:text-white"
                    >
                      {showEmpty ? "Hide empty" : "Show empty"}
                    </button>
                  </>
                ) : null}
              </td>
            </tr>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function TableMessage({ message }) {
  return (
    <tr>
      <td className="px-4 py-8 text-center text-zinc-500" colSpan="6">
        {message}
      </td>
    </tr>
  );
}

function Avatar({ product }) {
  const [enlarged, setEnlarged] = useState(false);

  if (product.image) {
    return (
      <>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setEnlarged(true);
          }}
          className="grid h-9 w-9 shrink-0 cursor-zoom-in place-items-center overflow-hidden rounded-lg bg-nexus-panel2"
          title="View full image"
        >
          <img
            src={product.image}
            alt={product.display_name}
            className="h-full w-full object-contain"
          />
        </button>
        {enlarged ? (
          <div
            role="dialog"
            aria-modal="true"
            onClick={(event) => {
              event.stopPropagation();
              setEnlarged(false);
            }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
          >
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setEnlarged(false);
              }}
              aria-label="Close image preview"
              className="absolute right-5 top-5 grid h-9 w-9 place-items-center rounded-full border border-nexus-line bg-nexus-panel text-zinc-200 hover:bg-nexus-panel2"
            >
              <X className="h-6 w-6" />
            </button>
            <img
              src={product.image}
              alt={product.display_name}
              onClick={(event) => event.stopPropagation()}
              className="max-h-[85vh] max-w-[85vw] rounded-lg object-contain shadow-2xl"
            />
          </div>
        ) : null}
      </>
    );
  }
  const letters = (product.brand_name || product.display_name || "?").slice(0, 2).toUpperCase();
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[rgb(var(--bim-blue-rgb)/15%)] text-xs font-bold text-[var(--tone-blue-text)]">
      {letters}
    </span>
  );
}

// Which per-status unit count backs the Inventory table's Stock column when
// a Status filter is active, and the label appended after the total. Sold
// and Removed sit outside total_units entirely (ProductUnit.IN_STOCK_STATUSES
// excludes them -- they've permanently left inventory), so those two show a
// bare count with no "/total" fraction, which would otherwise wrongly imply
// they're a slice of the current in-stock total.
const STOCK_COLUMN_STATUS_FIELD = {
  available: "available_units",
  reserved: "reserved_units",
  issued: "issued_units",
  repair: "repair_units",
  sold: "sold_units",
  removed: "removed_units"
};
const STOCK_COLUMN_STATUS_LABEL = {
  available: "available",
  reserved: "reserved",
  issued: "issued",
  repair: "in repair",
  sold: "sold",
  removed: "removed"
};
const STOCK_COLUMN_NO_TOTAL_STATUSES = new Set(["sold", "removed"]);
// Same tones as each status's KPI card icon/accent (Reserved Stock =
// indigo, Issued Stock = sky, Repair Stock = yellow -- see
// FIXED_CARD_TONES) so the Stock column's color always matches the card a
// reader would cross-reference it against.
const STOCK_COLUMN_STATUS_ACCENT = {
  reserved: { text: "text-[var(--tone-indigo-text)]", bar: "bg-indigo-500" },
  issued: { text: "text-[var(--tone-sky-text)]", bar: "bg-sky-500" },
  repair: { text: "text-[var(--tone-yellow-text)]", bar: "bg-yellow-500" }
};

function StockBar({ product, statusFilter }) {
  const total = Math.max(product.total_units, 1);
  const low = product.is_low_stock;
  const outOfStock = product.is_out_of_stock;
  const field = STOCK_COLUMN_STATUS_FIELD[statusFilter];

  if (field && STOCK_COLUMN_NO_TOTAL_STATUSES.has(statusFilter)) {
    const count = product[field] ?? 0;
    return (
      <div className="w-full">
        <p className="truncate text-xs font-semibold text-white">
          {count} <span className="text-zinc-500">{STOCK_COLUMN_STATUS_LABEL[statusFilter]}</span>
        </p>
      </div>
    );
  }

  const isAvailableView = !field || field === "available_units";
  const count = isAvailableView ? product.available_units : product[field] ?? 0;
  const percent = Math.min(100, Math.round((count / total) * 100));
  const suffixLabel = field ? ` ${STOCK_COLUMN_STATUS_LABEL[statusFilter]}` : "";
  const accent = !isAvailableView ? STOCK_COLUMN_STATUS_ACCENT[statusFilter] : null;
  const countClass = isAvailableView
    ? outOfStock
      ? "text-nexus-red"
      : low
        ? "text-[var(--bim-orange-text)]"
        : "text-white"
    : accent?.text || "text-white";
  const barClass = isAvailableView
    ? outOfStock
      ? "bg-nexus-red"
      : low
        ? "bg-nexus-orange"
        : "bg-nexus-green"
    : accent?.bar || "bg-nexus-blue";

  return (
    <div className="w-full">
      <p className="truncate text-xs font-semibold text-white">
        <span className={countClass}>{count}</span>
        <span className="text-zinc-500"> / {product.total_units}{suffixLabel}</span>
      </p>
      <div className="mt-2 h-1 rounded-full bg-zinc-800">
        <div className={`h-1 rounded-full ${barClass}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function productStatusInfo(product) {
  if (!product.isactive) return { label: "Inactive", statusKey: "inactive" };
  if (product.is_out_of_stock) return { label: "Out of Stock", statusKey: "out_of_stock" };
  if (product.is_low_stock) return { label: "Low Stock", statusKey: "low_stock" };
  return { label: "Active", statusKey: "active" };
}

function ProductStatus({ product }) {
  const { label, statusKey } = productStatusInfo(product);
  const meta = statusMeta[statusKey] || statusMeta.active;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-bold ${meta.className}`}>
      <Icon name={meta.icon} className="h-3.5 w-3.5" />
      {label}
    </span>
  );
}

function ProductDetail({ product, canEditProduct = false }) {
  if (!product) {
    return (
      <aside className="rounded-lg border border-nexus-line bg-nexus-panel p-4 text-sm text-zinc-500">
        No product selected.
      </aside>
    );
  }

  const availability = product.total_units
    ? Math.round((product.available_units / product.total_units) * 100)
    : 0;
  const optionalFields = [];

  return (
    <aside className="rounded-lg border border-nexus-line bg-nexus-panel xl:sticky xl:top-5 xl:h-[calc(100vh-2.5rem)]">
      <div className="flex items-center justify-between border-b border-nexus-line px-4 py-4">
        <h2 className="bim-section-title">Product Detail</h2>
        <button
          aria-label="Close product detail panel coming later"
          className="cursor-not-allowed text-zinc-600"
          disabled
          title="Panel close coming later"
          type="button"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-5 p-4">
        <Avatar product={product} />
        <div>
          <h3 className="text-base font-bold text-white">{product.display_name}</h3>
          <p className="text-sm text-zinc-500">{product.brand_name} - {product.model_name}</p>
        </div>

        <dl className="space-y-3 text-sm">
          <DetailRow label="SKU" value={product.sku} />
          <DetailRow label="Barcode" value={product.barcode || "-"} />
          <DetailRow label="Category" value={product.category_name} />
          <DetailRow label="Brand" value={product.brand_name} />
          <DetailRow label="Model" value={product.model_name} />
          {product.group_stock ? <DetailRow label="Group" value={product.group_name} /> : null}
        </dl>

        <div className="border-t border-nexus-line pt-5">
          <h3 className="bim-section-title">Stock Summary</h3>
          <div className="mt-4">
            <div className="flex justify-between text-sm">
              <span className="text-zinc-400">Stock Availability</span>
              <span className="font-bold text-[var(--bim-orange-text)]">{availability}%</span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-zinc-800">
              <div className="h-1.5 rounded-full bg-nexus-orange" style={{ width: `${availability}%` }} />
            </div>
          </div>
          <DetailRow label="Available Stock" value={product.available_units} highlight />
          <DetailRow label="Reserved Stock" value={product.reserved_units} />
          <DetailRow label="Total Stock" value={product.total_units} strong />
          <DetailRow label="Sold Stock" value={product.sold_units} />
          {product.group_stock ? (
            <DetailRow label="Group Available" value={product.group_stock.available_units} highlight />
          ) : null}
          <DetailRow label="Low Stock Alert" value={product.effective_low_stock_alert ?? product.reorder_stock_level} />
          {product.group_stock ? (
            <p className="mt-2 text-xs text-zinc-500">The group's alert applies; this product's own is ignored.</p>
          ) : null}
        </div>

      </div>
      <CardFooter className={`mt-auto grid gap-2 p-4 ${canEditProduct ? "grid-cols-2" : "grid-cols-1"}`}>
        {canEditProduct ? (
          <Button as="a" href={`/inventory/products/${product.id}/edit/`} variant="outline">
            <Edit3 className="h-4 w-4" />
            Edit
          </Button>
        ) : null}
        <Button as="a" href={`/inventory/products/${product.id}/`} variant="primary">
          <Eye className="h-4 w-4" />
          Full View
        </Button>
        <div className="hidden">
          <h3 className="bim-label">Optional</h3>
          {optionalFields.map(([label, done]) => (
            <p key={label} className={`text-sm ${done ? "text-zinc-300" : "text-zinc-600"}`}>
              {done ? "âœ“" : "â—‹"} {label}
            </p>
          ))}
        </div>

        <div className="hidden">
          <h3 className="bim-label">Optional</h3>
          {optionalFields.map(([label, done]) => (
            <p key={label} className={`text-sm ${done ? "text-zinc-300" : "text-zinc-600"}`}>
              {done ? "âœ“" : "â—‹"} {label}
            </p>
          ))}
        </div>
      </CardFooter>
    </aside>
  );
}

// "Part of <group>" on a product page: the group's merged stock and Low Stock
// Alert, and the other products counted with it.
function ProductGroupPanel({ product, groupDetail, canViewGroups, data }) {
  const stock = product.group_stock;
  const others = (groupDetail?.members || []).filter((member) => member.id !== product.id);
  const tiles = [
    ["Available", stock.available_units],
    ["Reserved", stock.reserved_units],
    ["Issued", stock.issued_units],
    ["Repair", stock.repair_units],
    ["Total", stock.total_units],
    ["Low Stock Alert", product.group_low_stock_alert]
  ];

  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5" aria-label="Product group">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle title={`Part of ${product.group_name}`} />
        {canViewGroups ? (
          <a
            href={`${data.routes.productGroups}?open=${product.group}`}
            className="text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
          >
            Open group
          </a>
        ) : null}
      </div>
      <p className="-mt-1 text-xs text-zinc-500">
        Stock is counted with the group. Low and out-of-stock alerts use the merged available count and the group's own alert.
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-3 md:grid-cols-6">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-md border border-nexus-line bg-nexus-panel2 px-3 py-2">
            <dt className="text-xs text-zinc-400">{label}</dt>
            <dd className="mt-1 text-lg font-semibold text-white">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4">
        <h3 className="bim-label">Other products in this group</h3>
        {others.length ? (
          <ul className="mt-2 divide-y divide-nexus-line rounded-md border border-nexus-line">
            {others.map((member) => (
              <li key={member.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <a href={`/inventory/products/${member.id}/`} className="min-w-0 truncate font-semibold text-white hover:text-[var(--bim-orange-hover)]">
                  {member.display_name}
                </a>
                <span className="shrink-0 text-xs text-zinc-400">
                  {member.available_units} available / {member.total_units} in stock
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-zinc-500">
            {stock.member_count > 1 && !canViewGroups ? "Member list needs group access." : "No other products in this group."}
          </p>
        )}
      </div>
    </section>
  );
}

function ProductDetailsPage({ data }) {
  const productId = data.currentPath?.match(/\/inventory\/products\/(\d+)\//)?.[1];
  const [product, setProduct] = useState(null);
  const [units, setUnits] = useState([]);
  const [movements, setMovements] = useState([]);
  const [movementsTotal, setMovementsTotal] = useState(0);
  const [loadingMoreMovements, setLoadingMoreMovements] = useState(false);
  const { showError } = useToast();
  const [unitsAccessDenied, setUnitsAccessDenied] = useState(false);
  const [movementsAccessDenied, setMovementsAccessDenied] = useState(false);
  const [groupDetail, setGroupDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // ?unit=<serial> (from global search) opens the Stock Units tab on that unit.
  const [unitQuery] = useState(() => new URLSearchParams(window.location.search).get("unit") || "");
  const [activeTab, setActiveTab] = useState(unitQuery ? "Stock Units" : "Overview");
  const receivingRecords = useProductRecords(data.api.receivingRecords, productId);
  const deliveryRecords = useProductRecords(data.api.deliveries, productId);

  function handleUnitSaved(updated) {
    // The edit response has no "where"; the unit has not moved, so keep it.
    setUnits((current) =>
      current.map((unit) => (unit.id === updated.id ? { ...updated, location: unit.location } : unit))
    );
    fetch(`${data.api.productMovements.replace("{id}", productId)}?limit=${MOVEMENTS_PAGE_SIZE}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((page) => {
        if (!page) return;
        setMovements(page.results);
        setMovementsTotal(page.count);
      })
      .catch(() => {});
  }

  async function loadMoreMovements() {
    setLoadingMoreMovements(true);
    try {
      const response = await fetch(
        `${data.api.productMovements.replace("{id}", productId)}?limit=${MOVEMENTS_PAGE_SIZE}&offset=${movements.length}`
      );
      if (!response.ok) throw new Error("Could not load more movements.");
      const page = await response.json();
      setMovements((current) => {
        const seen = new Set(current.map((movement) => movement.id));
        return [...current, ...page.results.filter((movement) => !seen.has(movement.id))];
      });
      setMovementsTotal(page.count);
    } catch (loadError) {
      showError(loadError.message);
    } finally {
      setLoadingMoreMovements(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadProduct() {
      setLoading(true);
      setError("");
      try {
        const [productResponse, unitsResponse, movementsResponse] = await Promise.all([
          fetch(data.api.productDetail.replace("{id}", productId), {
            signal: controller.signal
          }),
          fetch(`${data.api.productUnits}?product=${productId}&with_location=1`, {
            signal: controller.signal
          }),
          fetch(`${data.api.productMovements.replace("{id}", productId)}?limit=${MOVEMENTS_PAGE_SIZE}`, {
            signal: controller.signal
          })
        ]);

        if (!productResponse.ok) {
          throw new Error("Could not load product details.");
        }

        setProduct(await productResponse.json());
        setUnits(unitsResponse.ok ? await unitsResponse.json() : []);
        const movementsPage = movementsResponse.ok ? await movementsResponse.json() : null;
        setMovements(movementsPage?.results ?? []);
        setMovementsTotal(movementsPage?.count ?? 0);
        setUnitsAccessDenied(unitsResponse.status === 401 || unitsResponse.status === 403);
        setMovementsAccessDenied(movementsResponse.status === 401 || movementsResponse.status === 403);
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadProduct();
    return () => controller.abort();
  }, [data.api.productDetail, data.api.productMovements, data.api.productUnits, productId]);

  // The group's member list, for "Part of <group>" (needs group access; without
  // it the merged numbers from the product itself are still shown).
  const productGroupId = product?.group_stock ? product.group : null;
  const canViewGroups = Boolean(data.permissions?.canViewProductGroups);
  useEffect(() => {
    if (!productGroupId || !canViewGroups) {
      setGroupDetail(null);
      return undefined;
    }
    const controller = new AbortController();
    fetch(`${data.api.productGroups}${productGroupId}/`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then(setGroupDetail)
      .catch(() => {});
    return () => controller.abort();
  }, [canViewGroups, data.api.productGroups, productGroupId]);

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading product details...
        </div>
      </Shell>
    );
  }

  if (error || !product) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Product was not found."}
        </div>
      </Shell>
    );
  }

  const supplierUnit = units.find((unit) => unit.supplier_name);
  const lastCostUnit = [...units].filter((unit) => Number(unit.cost) > 0).pop();
  const stockPercent = product.total_units
    ? Math.round((product.available_units / product.total_units) * 100)
    : 0;
  // Every stock operation is available from a product, in the same order as
  // the Operations page: stock in first, then the ways stock leaves or changes.
  const detailActions = PRODUCT_DETAIL_ACTION_LABELS.map((label) =>
    data.quickActions.find((action) => action.label === label)
  ).filter((action) => action?.enabled && action.href);
  const recentActivity = movements.slice(0, 6);

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex items-start gap-4">
            <Avatar product={product} />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="bim-page-title">{product.display_name}</h1>
                <ProductStatus product={product} />
                {product.group_stock ? (
                  <a
                    href={canViewGroups ? `${data.routes.productGroups}?open=${product.group}` : undefined}
                    className="inline-flex items-center gap-1.5 rounded-md bg-zinc-800 px-2 py-1 text-xs font-semibold text-zinc-200 hover:text-white"
                  >
                    <Icon name={workflowMeta.product_groups.icon} className="h-3.5 w-3.5" />
                    Part of {product.group_name}
                  </a>
                ) : null}
              </div>
              <p className="mt-2 text-sm text-zinc-400">
                <span className="font-mono font-bold text-[var(--bim-orange-text)]">{product.sku}</span>
                <span className="mx-2">•</span>
                {product.category_name}
                <span className="mx-2">•</span>
                {product.brand_name} {product.model_name}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            {data.permissions?.canEditProduct ? (
              <a href={`/inventory/products/${product.id}/edit/`} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <Edit3 className="h-4 w-4" />
                Edit Product
              </a>
            ) : null}
            {detailActions.map((action) => (
              <ProductDetailActionLink key={action.label} action={action} />
            ))}
          </div>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 2xl:grid-cols-6">
        <ProductDetailMetric label="Total Stock" value={product.total_units} detail="registered units" />
        <ProductDetailMetric
          label="Available"
          value={product.available_units}
          detail={`${stockPercent}% in stock`}
          warning={product.is_low_stock}
          danger={product.is_out_of_stock}
        />
        <ProductDetailMetric label="Reserved" value={product.reserved_units} detail="pending allocation" />
        <ProductDetailMetric
          label="Low Stock Alert"
          value={product.effective_low_stock_alert ?? product.reorder_stock_level}
          detail={product.group_stock ? "group alert threshold" : "alert threshold"}
          info
        />
      </section>

      <nav className="mt-5 flex gap-1 overflow-x-auto border-b border-nexus-line text-sm font-semibold">
        {[
          ["Overview", ""],
          ["Stock Units", units.length],
          ["Movements", movementsTotal],
          ["Receiving", receivingRecords.count],
          ["Deliveries", deliveryRecords.count],
          ["Documents", 0]
        ].map(([label, count]) => (
          <button
            key={label}
            onClick={() => setActiveTab(label)}
            className={`shrink-0 whitespace-nowrap border-b-2 px-4 py-3 ${activeTab === label ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]" : "border-transparent text-zinc-400 hover:text-zinc-200"}`}
          >
            {label} {count !== "" ? <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">{count}</span> : null}
          </button>
        ))}
      </nav>

      {activeTab === "Overview" ? (
        <div className="mt-4 grid gap-5 xl:grid-cols-[minmax(0,1fr)_280px]">
          <div className="space-y-5">
            {product.group_stock ? (
              <ProductGroupPanel product={product} groupDetail={groupDetail} canViewGroups={canViewGroups} data={data} />
            ) : null}
            <div className="grid gap-5 xl:grid-cols-2">
              <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
                  <SectionTitle title="Product Information" />
                  <dl className="mt-4 divide-y divide-nexus-line">
                    <DetailRow label="Product Name" value={product.descript} />
                    <DetailRow label="SKU" value={product.sku} />
                  <DetailRow label="Barcode" value={product.barcode || "-"} />
                  <DetailRow label="Category" value={product.category_name} />
                  <DetailRow label="Brand" value={product.brand_name} />
                  <DetailRow label="Model" value={product.model_name} />
                  <DetailRow label="Unit of Measure" value="Each" />
                </dl>
              </section>

              <div className="space-y-5">
                <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
                  <SectionTitle title="Supplier Information" />
                  <dl className="mt-4 divide-y divide-nexus-line">
                    <DetailRow label="Default Supplier" value={supplierUnit?.supplier_name || "-"} />
                    <DetailRow label="Last Purchase" value={formatDate(supplierUnit?.purchase_date || supplierUnit?.crdate)} />
                    <DetailRow label="Last Cost" value={formatCurrency(lastCostUnit?.cost)} />
                  </dl>
                </section>

                <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
                  <SectionTitle title="Stock Availability" />
                  <div className="mt-4">
                    <div className="flex justify-between text-sm">
                      <span className="text-zinc-400">In-stock rate</span>
                      <span className="font-bold text-[var(--bim-orange-text)]">{stockPercent}%</span>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-zinc-800">
                      <div className="h-1.5 rounded-full bg-nexus-orange" style={{ width: `${stockPercent}%` }} />
                    </div>
                  </div>
                  <dl className="mt-4 divide-y divide-nexus-line">
                    <DetailRow label="Available" value={product.available_units} highlight />
                    <DetailRow label="Reserved" value={product.reserved_units} />
                    <DetailRow label="Total" value={product.total_units} strong />
                    <DetailRow label="Low Stock Alert" value={product.effective_low_stock_alert ?? product.reorder_stock_level} />
                  </dl>
                </section>
              </div>
            </div>
          </div>

          <aside className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Recent Activity" />
            {recentActivity.length ? (
              recentActivity.map((movement) => (
                <div key={movement.id} className="border-t border-nexus-line px-4 py-4">
                  <p className="text-sm font-bold text-white">{movement.movement_type_label || movement.movement_type}</p>
                  {movement.party ? (
                    <p className="mt-1 text-xs text-zinc-300"><PartyLink party={movement.party} /></p>
                  ) : null}
                  <p className="mt-1 text-xs text-zinc-500">
                    {movement.reference ||
                      (movement.serial_is_generated ? `No serial · ${movement.product_name}` : movement.serial_number) ||
                      "-"}
                  </p>
                  <p className="mt-1 text-xs text-zinc-600">{formatDate(movement.movement_date || movement.crdate)}</p>
                </div>
              ))
            ) : movementsAccessDenied ? (
              <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
                Movement history requires stock movement access.
              </p>
            ) : (
              <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
                No stock movements recorded yet.
              </p>
            )}
            <button
              onClick={() => setActiveTab("Movements")}
              className="block w-full border-t border-nexus-line px-4 py-4 text-center text-sm font-semibold text-[var(--bim-orange-text)] hover:bg-nexus-panel2"
            >
              View all movements
            </button>
          </aside>
        </div>
      ) : null}

      {activeTab === "Stock Units" ? (
        <div className="mt-4">
          <ProductUnitRegister
            data={data}
            units={units}
            accessDenied={unitsAccessDenied}
            initialQuery={unitQuery}
            onUnitSaved={handleUnitSaved}
          />
        </div>
      ) : null}

      {activeTab === "Movements" ? (
        <div className="mt-4">
          <UnitJourneyPanel data={data} units={units} accessDenied={movementsAccessDenied} />
          <div className="mt-4">
            <ProductMovementHistory
              movements={movements}
              total={movementsTotal}
              loadingMore={loadingMoreMovements}
              onLoadMore={loadMoreMovements}
              accessDenied={movementsAccessDenied}
              limit={movements.length}
            />
          </div>
        </div>
      ) : null}

      {activeTab === "Receiving" ? (
        <ProductRecordsPanel kind="receiving" productId={product.id} state={receivingRecords} />
      ) : null}

      {activeTab === "Deliveries" ? (
        <ProductRecordsPanel kind="deliveries" productId={product.id} state={deliveryRecords} />
      ) : null}

      {activeTab === "Documents" ? (
        <div className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel">
          <EmptyState
            icon="clock-3"
            title="Documents - Coming later"
            description="Per-product documents history isn't available yet."
          />
        </div>
      ) : null}
    </Shell>
  );
}

// One kind of record for one product, for the product page's tab and its count.
// `count` is "-" until the records are known (loading, no access or an error).
function useProductRecords(endpoint, productId) {
  const [state, setState] = useState({ records: [], loading: true, denied: false, error: "" });

  useEffect(() => {
    const controller = new AbortController();
    const done = (next) => setState({ records: [], loading: false, denied: false, error: "", ...next });

    async function load() {
      try {
        const response = await fetch(`${endpoint}?${new URLSearchParams({ product: productId })}`, {
          signal: controller.signal
        });
        if (response.status === 401 || response.status === 403) return done({ denied: true });
        if (!response.ok) throw new Error("Could not load these records.");
        done({ records: await response.json() });
      } catch (loadError) {
        if (loadError.name !== "AbortError") done({ error: loadError.message });
      }
    }

    load();
    return () => controller.abort();
  }, [endpoint, productId]);

  return { ...state, count: state.loading || state.denied || state.error ? "-" : state.records.length };
}

const PRODUCT_RECORD_TABS = {
  receiving: {
    label: "Receiving records for this product",
    path: "/operations/receiving/",
    numberKey: "receiving_number",
    dateKey: "received_date",
    headings: ["Receiving", "Received", "Supplier"],
    party: (record) =>
      record.supplier_name ? (
        <EntityLink href={record.supplier ? `/suppliers/${record.supplier}/` : null}>{record.supplier_name}</EntityLink>
      ) : "Manual source",
    quantity: (items) => items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    status: receivingStatus,
    denied: "Receiving records require receiving record access.",
    empty: "No receiving record includes this product yet."
  },
  deliveries: {
    label: "Delivery records for this product",
    path: "/operations/deliveries/",
    numberKey: "delivery_number",
    dateKey: "delivery_date",
    headings: ["Delivery", "Delivery Date", "Client"],
    party: (record) => (
      <EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name || record.customer_name || "-"}</EntityLink>
    ),
    quantity: (items) => items.length,
    status: (record) => ({ status: deliveryStatusLabel(record), statusClass: deliveryStatusClass(record) }),
    denied: "Delivery records require delivery record access.",
    empty: "No delivery record includes this product yet."
  }
};

// The records that carry this product, with this product's quantity on each. A
// cancelled record's lines are inactive but still counted: its status says so.
function ProductRecordsPanel({ kind, productId, state }) {
  const tab = PRODUCT_RECORD_TABS[kind];
  const message = state.loading ? "Loading records..." : state.denied ? tab.denied : state.error || (state.records.length ? "" : tab.empty);

  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel" aria-label={tab.label}>
      {message ? (
        <p className="px-4 py-5 text-sm text-zinc-400">{message}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                {tab.headings.map((heading) => (
                  <th key={heading} className="px-4 py-3 font-medium">{heading}</th>
                ))}
                <th className="px-4 py-3 font-medium">Quantity</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {state.records.map((record) => (
                <ClickableRow key={record.id} href={`${tab.path}${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="whitespace-nowrap px-4 py-4">
                    <RecordNumberLink href={`${tab.path}${record.id}/`}>{record[tab.numberKey]}</RecordNumberLink>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-zinc-300">{formatDate(record[tab.dateKey])}</td>
                  <td className="px-4 py-4 font-semibold text-white">{tab.party(record)}</td>
                  <td className="px-4 py-4 font-bold text-white">
                    {formatCount(tab.quantity((record.items || []).filter((item) => item.product === productId)))}
                  </td>
                  <td className="px-4 py-4">
                    <Status {...tab.status(record)} />
                  </td>
                </ClickableRow>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// A unit in the journey pick list. Generic units share the words "No serial", so
// the product, where the unit is and its id tell them apart.
function journeyUnitLabel(unit) {
  if (!unit.serial_is_generated) return unit.serial_number;
  const where = unit.location?.text || unit.status_label || unit.status;
  return ["No serial", unit.product_name, where, `#${unit.id}`].filter(Boolean).join(" · ");
}

// One unit's life as a chain: Sold to <client> -> Returned (RET-..) ->
// Repair (RPR-.., vendor) -> Returned to <client> (DLV-..). Built server-side
// from the unit's stock movements and the records they link to.
function UnitJourneyPanel({ data, units, accessDenied }) {
  const [unitId, setUnitId] = useState("");
  const [steps, setSteps] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!unitId && units.length) setUnitId(String(units[0].id));
  }, [units, unitId]);

  useEffect(() => {
    if (!unitId || accessDenied) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch(`${data.api.productUnitDetail.replace("{id}", unitId)}journey/`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load the unit journey.");
        return response.json();
      })
      .then(setSteps)
      .catch((loadError) => {
        if (loadError.name !== "AbortError") setError(loadError.message);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [data.api.productUnitDetail, unitId, accessDenied]);

  if (accessDenied || !units.length) return null;

  return (
    <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-4" aria-label="Unit Journey">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h2 className="bim-section-title">Unit Journey</h2>
        <div className="w-full md:w-96">
          <SelectInput
            value={unitId}
            onChange={setUnitId}
            options={units.map((unit) => [String(unit.id), journeyUnitLabel(unit)])}
            placeholder="Select a unit"
          />
        </div>
      </div>
      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      {loading ? <p className="mt-3 text-sm text-zinc-500">Loading journey...</p> : null}
      {!loading && !error && !steps.length ? <p className="mt-3 text-sm text-zinc-500">No history recorded for this unit yet.</p> : null}
      {steps.length ? (
        <ol className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-3">
          {steps.map((step, index) => (
            <li key={`${step.movement_type}-${index}`} className="flex items-center gap-2">
              {index > 0 ? <ChevronRight className="h-4 w-4 shrink-0 text-zinc-600" /> : null}
              <span className="rounded-md border border-nexus-line bg-nexus-panel2 px-3 py-2 text-sm">
                {step.href ? (
                  <a href={step.href} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                    {step.label}
                  </a>
                ) : (
                  <span className="font-semibold text-zinc-200">{step.label}</span>
                )}
                <span className="mt-0.5 block text-xs text-zinc-500">{formatDate(step.date)}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

const MOVEMENT_RECORD_LINKS = [
  ["receiving_record", "receiving_number", "/operations/receiving/"],
  ["delivery_record", "delivery_number", "/operations/deliveries/"],
  ["reservation_record", "reservation_number", "/operations/reservations/"],
  ["issue_record", "issue_number", "/operations/issues/"],
  ["repair_record", "repair_number", "/operations/repairs/"],
  ["client_return_record", "client_return_number", "/operations/client-returns/"],
  ["removal_record", "removal_number", "/operations/removals/"]
];

// A movement's reference: one link per record it belongs to, else its own text.
function MovementReference({ movement }) {
  const records = MOVEMENT_RECORD_LINKS.filter(([idKey, numberKey]) => movement[idKey] && movement[numberKey]);
  if (!records.length) return <>{movement.reference || "-"}</>;
  return (
    <>
      {records.map(([idKey, numberKey, path], index) => (
        <span key={idKey}>
          {index ? ", " : ""}
          <EntityLink href={`${path}${movement[idKey]}/`} className="font-mono text-xs">{movement[numberKey]}</EntityLink>
        </span>
      ))}
    </>
  );
}

const MOVEMENTS_PAGE_SIZE = 50;

function ProductMovementHistory({ movements, total = movements.length, loadingMore = false, onLoadMore, accessDenied, limit = 10 }) {
  const visibleMovements = movements.slice(0, limit);

  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Movement History">
      <PanelHeader title="Movement History" badge={`${formatCount(total)} events`} />
      {accessDenied ? (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          Movement history requires stock movement access.
        </p>
      ) : visibleMovements.length ? (
        <>
          <div className="overflow-x-auto border-t border-nexus-line">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-zinc-800/80 text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Serial</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Who</th>
                  <th className="px-4 py-3 font-medium">Reference</th>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody>
                {visibleMovements.map((movement) => (
                  <tr key={movement.id} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                    <td className="px-4 py-3 text-zinc-400">{formatDate(movement.movement_date || movement.crdate)}</td>
                    <td className="px-4 py-3 font-semibold text-white">{movement.movement_type_label || movement.movement_type}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">
                      {movement.serial_number ? (
                        <a href={unitProductHref({ product: movement.product, serial_number: movement.serial_number })} className="hover:text-[var(--bim-orange-hover)]">
                          {movement.serial_is_generated ? "No serial" : movement.serial_number}
                        </a>
                      ) : "-"}
                      {movement.serial_is_generated ? (
                        <span className="mt-1 block font-sans text-zinc-400">{movement.product_name}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-zinc-400">
                      {movement.from_status || "-"} {movement.to_status ? "->" : ""} {movement.to_status || ""}
                    </td>
                    <td className="px-4 py-3 text-zinc-300"><PartyLink party={movement.party} /></td>
                    <td className="px-4 py-3 text-zinc-400"><MovementReference movement={movement} /></td>
                    <td className="px-4 py-3 text-zinc-400">{movement.performed_by_name || "-"}</td>
                    <td className="px-4 py-3 text-zinc-400">{movement.notes || movement.reason || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {total > visibleMovements.length ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-nexus-line px-4 py-3 text-xs text-zinc-500">
              <span>
                Showing {formatCount(visibleMovements.length)} of {formatCount(total)} movement events.
              </span>
              {onLoadMore ? (
                <Button type="button" variant="outline" onClick={onLoadMore} disabled={loadingMore}>
                  {loadingMore ? "Loading..." : "Load more"}
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No stock movements are recorded for this product yet.
        </p>
      )}
    </section>
  );
}

const PRODUCT_DETAIL_ACTION_LABELS = [
  "Receive Stock",
  "Add Unit",
  "Create Delivery",
  "Create Reservation",
  "Create Assignment",
  "Create Repair",
  "Create Client Return",
  "Remove Unit"
];

// All operation buttons share one style: none is more important than another.
function ProductDetailActionLink({ action }) {
  return (
    <Button as="a" href={action.href} variant="secondary">
      <Icon name={action.icon} className="h-4 w-4" />
      {action.label}
    </Button>
  );
}

function ProductUnitRegister({ data, units, accessDenied, initialQuery = "", onUnitSaved }) {
  // A link to a generic unit shows just that unit, without putting its made-up
  // serial in the search box.
  const [pinnedId, setPinnedId] = useState(
    () => units.find((unit) => unit.serial_is_generated && unit.serial_number === initialQuery)?.id ?? null
  );
  const [query, setQuery] = useState(() => (pinnedId === null ? initialQuery : ""));
  const [filter, setFilter] = useState("all");
  const [editingUnit, setEditingUnit] = useState(null);
  const canEdit = Boolean(data.permissions?.canEditStockUnit);
  const search = query.trim().toLowerCase();
  const matchingUnits = pinnedId !== null
    ? units.filter((unit) => unit.id === pinnedId)
    : search
    ? units.filter((unit) =>
        [
          unit.serial_number,
          unit.supplier_name,
          unit.status_label || unit.status,
          unit.location?.holder,
          unit.location?.for,
          unit.notes
        ]
          .join(" ")
          .toLowerCase()
          .includes(search)
      )
    : units;
  const listedUnits = filterStockUnits(matchingUnits, filter);
  const visibleUnits = listedUnits.slice(0, INVENTORY_UNIT_ROW_LIMIT);
  const unitLabel = units.length === 1 ? "unit" : "units";

  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Stock unit register">
      <PanelHeader title="Stock Unit Register" badge={`${formatCount(units.length)} ${unitLabel}`} />
      {!accessDenied && units.length ? (
        <div className="space-y-3 border-t border-nexus-line p-4">
          <SearchBar
            value={query}
            onChange={(event) => {
              setPinnedId(null);
              setQuery(event.target.value);
            }}
            onScan={(code) => {
              setPinnedId(null);
              setQuery(code);
            }}
            placeholder="Search serial number, client, employee, supplier, status, or notes..."
          />
          {pinnedId !== null ? (
            <p className="flex flex-wrap items-center gap-2 text-sm text-zinc-400">
              Showing one unit with no serial.
              <button type="button" onClick={() => setPinnedId(null)} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                Show all units
              </button>
            </p>
          ) : null}
          <StockStatusChips units={matchingUnits} value={filter} onChange={setFilter} />
        </div>
      ) : null}
      {accessDenied ? (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          Stock-unit details require stock-unit access.
        </p>
      ) : search && !matchingUnits.length ? (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No stock unit of this product matches "{query.trim()}".
        </p>
      ) : units.length && !listedUnits.length ? (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-400">
          <NoUnitsUnderFilter filter={filter} total={matchingUnits.length} onShowAll={() => setFilter("all")} />
        </p>
      ) : visibleUnits.length ? (
        <>
          <div className="overflow-x-auto border-t border-nexus-line">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-zinc-800/80 text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Serial Number</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Where</th>
                  <th className="px-4 py-3 font-medium">Supplier</th>
                  <th className="px-4 py-3 font-medium">Cost</th>
                  <th className="px-4 py-3 font-medium">Purchased</th>
                  <th className="px-4 py-3 font-medium">Sold</th>
                  {canEdit ? <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th> : null}
                </tr>
              </thead>
              <tbody>
                {visibleUnits.map((unit) => (
                  <tr key={unit.id} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                    <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">
                      <UnitSerial unit={unit} />
                      {unit.owner_client_name ? (
                        <span className="ml-2 rounded border border-nexus-line px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wide text-zinc-400" title={`Belongs to ${unit.owner_client_name}`}>
                          Client item
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <Status status={unit.status_label || unit.status} statusClass={unit.status} />
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      <UnitWhere location={unit.location} />
                    </td>
                    <td className="px-4 py-3 text-zinc-400">
                      {unit.supplier_name ? <EntityLink href={unit.supplier ? `/suppliers/${unit.supplier}/` : null} className="font-normal">{unit.supplier_name}</EntityLink> : "-"}
                    </td>
                    <td className="px-4 py-3 text-zinc-400">{formatCurrency(unit.cost)}</td>
                    <td className="px-4 py-3 text-zinc-400">{formatDate(unit.purchase_date)}</td>
                    <td className="px-4 py-3 text-zinc-400">{formatDate(unit.sold_date)}</td>
                    {canEdit ? (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setEditingUnit(unit)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--bim-orange-text)] hover:text-white"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {listedUnits.length > visibleUnits.length ? (
            <p className="border-t border-nexus-line px-4 py-3 text-xs text-zinc-500">
              Showing {visibleUnits.length} of {formatCount(listedUnits.length)} units. Search or filter by status to find others.
            </p>
          ) : null}
        </>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No stock units are registered for this product yet.
        </p>
      )}
      {editingUnit ? (
        <EditUnitModal
          data={data}
          unit={editingUnit}
          onClose={() => setEditingUnit(null)}
          onSaved={(updated) => {
            onUnitSaved?.(updated);
            setEditingUnit(null);
          }}
        />
      ) : null}
    </section>
  );
}

// Corrects one stock unit's own details -- typically its real serial number in
// place of an auto-generated one. The status is not editable here: it only
// changes through the workflows. Every change shows in the unit's Edit History.
function EditUnitModal({ data, unit, onClose, onSaved }) {
  const [form, setForm] = useState({
    serialNumber: unit.serial_number || "",
    purchaseDate: unit.purchase_date || "",
    supplier: unit.supplier ? String(unit.supplier) : "",
    cost: unit.cost ?? "0.00",
    notes: unit.notes || ""
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { suppliers } = usePartyLookups(data, { suppliers: true });
  const { showSuccess } = useToast();

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape" && !saving) onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveUnit() {
    setSaving(true);
    setError("");
    try {
      if (!form.serialNumber.trim()) {
        throw new Error("Serial number is required.");
      }
      const response = await fetch(`${data.api.productUnitDetail.replace("{id}", unit.id)}details/`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          serial_number: form.serialNumber.trim(),
          purchase_date: form.purchaseDate || null,
          supplier: form.supplier || null,
          cost: form.cost || "0.00",
          notes: form.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update the stock unit.");
      }
      const updated = await response.json();
      showSuccess(`Stock unit ${updated.serial_number} updated.`);
      onSaved(updated);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  const supplierOptions = suppliers.map((supplier) => [String(supplier.id), supplier.name]);
  if (unit.supplier && !supplierOptions.some(([id]) => id === String(unit.supplier))) {
    supplierOptions.push([String(unit.supplier), unit.supplier_name || "Current supplier"]);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit stock unit"
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm sm:p-6"
    >
      <div className="my-4 w-full max-w-xl rounded-lg border border-nexus-line bg-nexus-panel shadow-2xl sm:my-8">
        <div className="flex items-start justify-between gap-4 border-b border-nexus-line px-5 py-4">
          <div>
            <h2 className="bim-section-title">Edit Stock Unit</h2>
            <p className="mt-1 text-sm text-zinc-400">
              {unit.product_name} <span className="mx-1">•</span> {unit.status_label || unit.status}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="text-zinc-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid gap-5 p-5">
          {error ? (
            <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {error}
            </div>
          ) : null}
          <Field label="Serial Number" required>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <TextInput value={form.serialNumber} onChange={(value) => updateField("serialNumber", value)} placeholder="Serial number on the unit" />
              </div>
              <ScanButton
                title="Scan Serial Number"
                label="Scan serial number"
                onScan={(code) => updateField("serialNumber", code)}
                className="h-10 w-10 rounded-md border border-nexus-line"
              />
            </div>
          </Field>
          <Field label="Purchase Date">
            <DateInput value={form.purchaseDate} onChange={(value) => updateField("purchaseDate", value)} />
          </Field>
          <Field label="Supplier">
            <SelectInput value={form.supplier} onChange={(value) => updateField("supplier", value)} options={supplierOptions} placeholder="No supplier" />
          </Field>
          <Field label="Cost">
            <TextInput value={form.cost} onChange={(value) => updateField("cost", value)} placeholder="0.00" />
          </Field>
          <Field label="Notes">
            <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Notes about this unit" />
          </Field>
          <p className="text-xs text-zinc-500">The status changes only through Delivery, Reservation, Repair and the other operations.</p>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} disabled={saving} className="inline-flex h-9 items-center gap-2 rounded-md px-3 text-sm font-semibold text-zinc-200 hover:bg-nexus-panel2">
              Cancel
            </button>
            <button type="button" onClick={saveUnit} disabled={saving} className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 text-sm font-semibold text-black">
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : "Save Unit"}
            </button>
          </div>
          <RecordHistory data={data} type="product_unit" id={unit.id} />
        </div>
      </div>
    </div>
  );
}

function ProductDetailMetric({ label, value, detail, warning = false, danger = false, info = false }) {
  const color = danger ? "text-nexus-red" : warning ? "text-[var(--bim-orange-text)]" : info ? "text-nexus-blue" : "text-white";
  return (
    <article className={`rounded-lg border bg-nexus-panel p-4 ${danger ? "border-[rgb(var(--bim-red-rgb)/70%)]" : warning ? "border-[rgb(var(--bim-orange-focus-rgb)/70%)]" : "border-nexus-line"}`}>
      <p className="text-sm text-zinc-400">{label}</p>
      <p className={`mt-4 text-2xl font-bold ${color}`}>{formatCount(value)}</p>
      <p className="mt-1 text-sm text-zinc-500">{detail}</p>
    </article>
  );
}

function AddProductPage({ data, isNew = true }) {
  const productId = isNew
    ? null
    : (data.currentPath || window.location.pathname).match(/\/inventory\/products\/(\d+)\/edit\//)?.[1];
  const emptyForm = {
    descript: "",
    category: "",
    brand: "",
    modelName: "",
    barcode: "",
    reorderStockLevel: "",
    group: "",
    groupLowStockAlert: "",
    imageFile: null,
    isactive: true
  };
  const [form, setForm] = useState(emptyForm);
  const [refs, setRefs] = useState({ categories: [], brands: [], groups: [] });
  const [refsLoading, setRefsLoading] = useState(true);
  const [productLoading, setProductLoading] = useState(!isNew);
  const [existingImageUrl, setExistingImageUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();
  const imageInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState("");
  const originalFormRef = useRef(emptyForm);

  useEffect(() => {
    if (!form.imageFile) {
      setImagePreviewUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(form.imageFile);
    setImagePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [form.imageFile]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadRefs() {
      setRefsLoading(true);
      const groupsRequest = data.permissions?.canViewProductGroups
        ? fetch(data.api.productGroups, { signal: controller.signal })
        : null;
      const [categoriesResponse, brandsResponse, groupsResponse] = await Promise.all([
        fetch(data.api.categories, { signal: controller.signal }),
        fetch(data.api.brands, { signal: controller.signal }),
        groupsRequest
      ]);

      setRefs({
        categories: categoriesResponse.ok ? await categoriesResponse.json() : [],
        brands: brandsResponse.ok ? await brandsResponse.json() : [],
        groups: groupsResponse?.ok ? await groupsResponse.json() : []
      });
      setRefsLoading(false);
    }

    loadRefs().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load product form data.");
        setRefsLoading(false);
      }
    });

    return () => controller.abort();
  }, [data.api.brands, data.api.categories, data.api.productGroups, data.permissions]);

  useEffect(() => {
    if (isNew || !productId) return undefined;
    const controller = new AbortController();

    async function loadProduct() {
      setProductLoading(true);
      setLoadError("");
      try {
        const response = await fetch(data.api.productDetail.replace("{id}", productId), {
          signal: controller.signal
        });
        if (!response.ok) {
          throw new Error("Product was not found.");
        }
        const record = await response.json();
        const loaded = {
          descript: record.descript || "",
          category: record.category != null ? String(record.category) : "",
          brand: record.brand_id != null ? String(record.brand_id) : "",
          modelName: record.model_name || "",
          barcode: record.barcode || "",
          reorderStockLevel: record.reorder_stock_level != null ? String(record.reorder_stock_level) : "",
          group: record.group != null && record.group_stock ? String(record.group) : "",
          groupLowStockAlert: "",
          imageFile: null,
          isactive: record.isactive !== false
        };
        originalFormRef.current = loaded;
        setForm(loaded);
        setExistingImageUrl(record.image || "");
      } catch (loadFailure) {
        if (loadFailure.name !== "AbortError") {
          setLoadError(loadFailure.message);
        }
      } finally {
        setProductLoading(false);
      }
    }

    loadProduct();
    return () => controller.abort();
  }, [isNew, productId, data.api.productDetail]);

  const selectedCategory = refs.categories.find((category) => String(category.id) === String(form.category));
  const selectedBrand = refs.brands.find((brand) => String(brand.id) === String(form.brand));
  const selectedGroup = refs.groups.find((group) => String(group.id) === String(form.group));
  const requiredDone = [form.descript, form.category, form.brand, form.modelName].filter(Boolean).length;
  const requiredTotal = 4;
  const requiredProgress = Math.round((requiredDone / requiredTotal) * 100);
  const skuPreview =
    selectedCategory && selectedBrand && form.modelName
      ? `${selectedCategory.name.slice(0, 3).toUpperCase()}-${selectedBrand.brandname.slice(0, 3).toUpperCase()}-${form.modelName.replace(/\s+/g, "").toUpperCase()}`
      : "auto-generate";

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function resetForm() {
    setForm(originalFormRef.current);
    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
    if (cameraInputRef.current) {
      cameraInputRef.current.value = "";
    }
  }

  function selectImageFile(file) {
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type)) {
      showError("Select a PNG or JPG product image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showError("Product image must be 5MB or smaller.");
      return;
    }

    setForm((current) => ({ ...current, imageFile: file }));
  }

  function handleImageInputChange(event) {
    selectImageFile(event.target.files?.[0]);
  }

  function handleImageDrop(event) {
    event.preventDefault();
    selectImageFile(event.dataTransfer.files?.[0]);
  }

  function handleImageDragOver(event) {
    event.preventDefault();
  }

  function clearImageFile() {
    setForm((current) => ({ ...current, imageFile: null }));
    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
    if (cameraInputRef.current) {
      cameraInputRef.current.value = "";
    }
  }

  function addLookupItem(listName, item, labelField) {
    setRefs((current) => ({
      ...current,
      [listName]: [...current[listName], item].sort((left, right) =>
        String(left[labelField] || "").localeCompare(String(right[labelField] || ""))
      )
    }));
  }

  function createLookupOption(kind, name) {
    // New Category/Brand values are held locally (not saved to the server) until the
    // product itself saves successfully -- so an abandoned or failed product save never
    // leaves a stray Category/Brand row behind. saveProduct() sends these as
    // category_name_input/brand_name_input and the backend creates (or reuses) the real
    // row atomically alongside the product.
    const lookupConfig = {
      category: {
        listName: "categories",
        labelField: "name",
        formField: "category",
        buildPending: (id, trimmedName) => ({ id, name: trimmedName, __pending: true })
      },
      brand: {
        listName: "brands",
        labelField: "brandname",
        formField: "brand",
        buildPending: (id, trimmedName) => ({ id, brandname: trimmedName, __pending: true })
      },
      group: {
        listName: "groups",
        labelField: "name",
        formField: "group",
        buildPending: (id, trimmedName) => ({ id, name: trimmedName, __pending: true })
      }
    };
    const config = lookupConfig[kind];
    const trimmedName = name.trim();

    if (!trimmedName) {
      throw new Error("Enter a name before creating a catalogue value.");
    }

    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const pending = config.buildPending(pendingId, trimmedName);
    addLookupItem(config.listName, pending, config.labelField);
    updateField(config.formField, pendingId);
    return pending;
  }

  async function saveProduct(mode = "default") {
    setSaving(true);
    try {
      const payload = new FormData();
      payload.append("descript", form.descript);
      if (selectedCategory?.__pending) {
        payload.append("category_name_input", selectedCategory.name);
      } else {
        payload.append("category", form.category);
      }
      if (selectedBrand?.__pending) {
        payload.append("brand_name_input", selectedBrand.brandname);
      } else {
        payload.append("brand", form.brand);
      }
      payload.append("model_name_input", form.modelName);
      if (selectedGroup?.__pending) {
        // A new group is created together with the product, like a new Category or Brand.
        payload.append("group_name_input", selectedGroup.name);
        if (form.groupLowStockAlert.trim()) {
          payload.append("group_low_stock_alert_input", form.groupLowStockAlert.trim());
        }
      } else if (form.group) {
        payload.append("group", form.group);
      } else if (!isNew) {
        payload.append("group", "");
      }
      payload.append("barcode", form.barcode);
      if (form.reorderStockLevel.trim()) {
        payload.append("reorder_stock_level", form.reorderStockLevel);
      } else if (!isNew) {
        payload.append("reorder_stock_level", "0");
      }
      payload.append("isactive", form.isactive ? "true" : "false");
      if (form.imageFile) {
        payload.append("image", form.imageFile);
      }

      const response = await fetch(
        isNew ? data.api.products : data.api.productDetail.replace("{id}", productId),
        {
          method: isNew ? "POST" : "PATCH",
          headers: {
            "X-CSRFToken": data.csrfToken
          },
          body: payload
        }
      );

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save product.");
      }

      if (!isNew) {
        showSuccess("Product updated.");
        navigateAfterDelay(`/inventory/products/${productId}/`);
        // saving intentionally stays true here until navigateAfterDelay's
        // redirect fires -- see SavingOverlay.
      } else if (mode === "addAnother") {
        showSuccess("Product saved. Form cleared for a new entry.");
        setTimeout(() => {
          resetForm();
          setSaving(false);
        }, SUCCESS_NAVIGATE_DELAY_MS);
        // saving intentionally stays true here until the timeout above fires
        // -- see SavingOverlay -- so the toast gets the same display window
        // as the other save actions instead of the page going interactive
        // (and the form resetting) instantly underneath it.
      } else if (mode === "addUnit") {
        const saved = await response.json();
        showSuccess("Product saved.");
        navigateAfterDelay(`${data.routes.addStockUnit}?product=${saved.id}`);
        // saving intentionally stays true here until navigateAfterDelay's
        // redirect fires -- see SavingOverlay.
      } else {
        showSuccess("Product saved.");
        navigateAfterDelay(data.routes.inventory);
        // saving intentionally stays true here until navigateAfterDelay's
        // redirect fires -- see SavingOverlay.
      }
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <AddProductHeader
            isNew={isNew}
            productId={productId}
            saving={saving || productLoading}
            onReset={resetForm}
            onSave={() => saveProduct("default")}
            onSaveAnother={() => saveProduct("addAnother")}
            onSaveAddUnit={() => saveProduct("addUnit")}
          />
          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          {productLoading ? (
            <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-sm text-zinc-500">
              Loading product...
            </div>
          ) : (
          <FormSection icon="box" title="Product Information" subtitle="Core catalogue fields that define this product.">
            <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_260px]">
              <div className="grid gap-5">
                <Field label="Product Name" required>
                  <TextInput value={form.descript} onChange={(value) => updateField("descript", value)} placeholder="Enter product name" />
                </Field>
                <SearchableCreatableSelect
                  label="Category"
                  required
                  value={form.category}
                  onChange={(value) => updateField("category", value)}
                  options={refs.categories}
                  getOptionLabel={(item) => item.name}
                  onCreate={(name) => createLookupOption("category", name)}
                  placeholder="Search or create category..."
                  loading={refsLoading}
                />
                <SearchableCreatableSelect
                  label="Brand"
                  required
                  value={form.brand}
                  onChange={(value) => updateField("brand", value)}
                  options={refs.brands}
                  getOptionLabel={(item) => item.brandname}
                  onCreate={(name) => createLookupOption("brand", name)}
                  placeholder="Search or create brand..."
                  loading={refsLoading}
                />
                <Field label="Model" required>
                  <TextInput value={form.modelName} onChange={(value) => updateField("modelName", value)} placeholder="Enter model" />
                </Field>
                <Field label="Barcode">
                  <TextInput value={form.barcode} onChange={(value) => updateField("barcode", value)} placeholder="EAN-13 or UPC barcode (optional)" />
                </Field>
                <ProductGroupField
                  value={form.group}
                  onChange={(value) => updateField("group", value)}
                  groups={refs.groups}
                  selectedGroup={selectedGroup}
                  loading={refsLoading}
                  onCreate={data.permissions?.canCreateProductGroup ? (name) => createLookupOption("group", name) : undefined}
                  alertValue={form.groupLowStockAlert}
                  onAlertChange={(value) => updateField("groupLowStockAlert", value)}
                  productAlert={form.reorderStockLevel.trim()}
                />
                <Field label="Low Stock Alert">
                  <TextInput value={form.reorderStockLevel} onChange={(value) => updateField("reorderStockLevel", value)} placeholder="When available stock is at or below this number, BIM Nexus shows low stock alerts" />
                  {selectedGroup ? (
                    <span className="mt-2 block text-xs text-zinc-500">Ignored while this product is in a group: the group's alert applies.</span>
                  ) : null}
                </Field>
              </div>

              <div>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={handleImageInputChange}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handleImageInputChange}
                />
                <div
                  className="relative aspect-square w-full overflow-hidden rounded-lg border border-dashed border-nexus-line bg-black"
                  onDrop={handleImageDrop}
                  onDragOver={handleImageDragOver}
                >
                  {form.imageFile || existingImageUrl ? (
                    <>
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="block h-full w-full"
                        aria-label="Replace image"
                      >
                        <img src={imagePreviewUrl || existingImageUrl} alt="Product preview" className="h-full w-full object-contain" />
                      </button>
                      {form.imageFile ? (
                        <button
                          type="button"
                          onClick={clearImageFile}
                          className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full border border-nexus-line bg-nexus-panel text-zinc-200 hover:bg-nexus-panel2"
                          aria-label="Remove image"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="grid h-full w-full place-items-center text-center text-xs text-zinc-500 hover:border-[var(--bim-orange-focus)] hover:text-zinc-300"
                    >
                      <span className="max-w-full break-words px-2">
                        <Package className="mx-auto mb-2 h-6 w-6 text-zinc-500" />
                        Drop image
                        <br />
                        or click to upload
                      </span>
                    </button>
                  )}
                </div>
                <div className="mt-3">
                  <p className="text-sm font-bold text-white">Product Image</p>
                  <p className="mt-2 text-xs text-zinc-400">
                    Upload a photo or icon for this product. Used in listings, detail views, and reports.
                  </p>
                  <p className="mt-2 text-xs text-zinc-500">PNG, JPG - max 5MB</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="inline-flex h-9 items-center gap-2 rounded-md border border-nexus-line px-3 text-xs font-semibold text-zinc-200 hover:bg-nexus-panel"
                    >
                      <Package className="h-4 w-4" />
                      Upload Image
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="inline-flex h-9 items-center gap-2 rounded-md border border-nexus-line px-3 text-xs font-semibold text-zinc-200 hover:bg-nexus-panel"
                    >
                      <Camera className="h-4 w-4" />
                      Take Photo
                    </button>
                  </div>
                  {form.imageFile ? (
                    <button type="button" onClick={clearImageFile} className="mt-3 text-xs font-semibold text-[var(--bim-orange-text)] hover:text-white">
                      Remove image
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </FormSection>
          )}
        </div>

        {productLoading ? null : (
          <AddProductPreview
            form={form}
            selectedCategory={selectedCategory}
            selectedBrand={selectedBrand}
            selectedGroup={selectedGroup}
            skuPreview={skuPreview}
            requiredDone={requiredDone}
            requiredTotal={requiredTotal}
            requiredProgress={requiredProgress}
            imagePreviewUrl={imagePreviewUrl || existingImageUrl}
          />
        )}
      </div>
    </Shell>
  );
}

function StockEntryPage({ data, mode = "add-unit" }) {
  const isReceiving = mode === "receive";
  const today = todayLocal();
  const [form, setForm] = useState({
    supplier: "",
    // Where received stock goes: "" keeps it in stock, "reserve" or "assign".
    destination: "",
    reservedForType: "client",
    destinationValue: "",
    entryDate: today,
    poNumber: "",
    supplierInvoiceNumber: "",
    notes: ""
  });
  const [products, setProducts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [refsLoading, setRefsLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState([]);
  const [newProductOpen, setNewProductOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();
  const canCreateProduct = Boolean(data.permissions?.canCreateProduct);
  // Reserving or assigning on receipt also creates that record and changes unit
  // status, so each needs the same permissions as creating it directly.
  const canReserve = isReceiving && Boolean(data.permissions?.canCreateReservation);
  const canAssign = isReceiving && Boolean(data.permissions?.canCreateIssue);
  const partyLookups = usePartyLookups(data, {
    clients: canReserve,
    internalParties: canReserve || canAssign,
    enabled: canReserve || canAssign
  });
  // One token per page load, reused for every submit attempt from this form
  // instance -- lets the backend recognize and no-op a retried/double-click
  // submission instead of creating a duplicate receiving record.
  const idempotencyKey = useMemo(
    () => `rcv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    []
  );
  // Set by "Save & Add Unit" on the Add Product page, which links here with
  // ?product=<id> so the just-created product is preselected instead of
  // making the user search for it again.
  const preselectedProductId = useMemo(
    () => new URLSearchParams(window.location.search).get("product") || "",
    []
  );
  const preselectApplied = useRef(false);

  // "From request": open client requests waiting for stock. A request page links
  // here with ?request=<id> to preselect its lines.
  const canReceiveFromRequest = isReceiving && Boolean(data.permissions?.canReceiveFromRequest);
  const openRequests =
    useUpgradeResource(
      canReceiveFromRequest ? `${data.api.clientRequests}?receivable=1` : "",
      "Could not load client requests."
    ).value || [];
  const selectedRequestIds = [...new Set(lines.filter((line) => line.requestLine).map((line) => line.requestLine.requestId))];
  const preselectedRequestId = useMemo(
    () => Number(new URLSearchParams(window.location.search).get("request")) || 0,
    []
  );
  const requestPreselectApplied = useRef(false);
  // What the picked requests last filled in, so a typed value is never replaced.
  const requestPrefill = useRef({ supplier: "", poNumber: "" });

  useEffect(() => {
    if (requestPreselectApplied.current || !preselectedRequestId || refsLoading) return;
    const match = openRequests.find((request) => request.id === preselectedRequestId);
    if (match) {
      requestPreselectApplied.current = true;
      toggleRequest(match);
    }
  }, [preselectedRequestId, openRequests, refsLoading]);

  useEffect(() => {
    const chosen = openRequests
      .filter((request) => selectedRequestIds.includes(request.id))
      .sort((a, b) => a.request_number.localeCompare(b.request_number));
    const supplierIds = [...new Set(chosen.map((request) => request.supplier).filter(Boolean))];
    const next = {
      supplier: supplierIds.length === 1 ? String(supplierIds[0]) : "",
      poNumber: [...new Set(chosen.map((request) => request.po_number).filter(Boolean))].join(", ").slice(0, 100)
    };
    const previous = requestPrefill.current;
    requestPrefill.current = next;
    setForm((current) => ({
      ...current,
      supplier: !current.supplier || current.supplier === previous.supplier ? next.supplier : current.supplier,
      poNumber: !current.poNumber || current.poNumber === previous.poNumber ? next.poNumber : current.poNumber
    }));
  }, [selectedRequestIds.join(",")]);

  // Adds (or removes) one line per outstanding product of a client request.
  function toggleRequest(request) {
    setLines((current) => {
      if (current.some((line) => line.requestLine?.requestId === request.id)) {
        return current.filter((line) => line.requestLine?.requestId !== request.id);
      }
      return [
        ...current,
        ...request.lines
          .filter((requested) => requested.outstanding > 0)
          .map((requested) => ({
            key: `request-${requested.id}`,
            product: products.find((product) => product.id === requested.product) || {
              id: requested.product,
              display_name: requested.product_name,
              sku: requested.product_sku
            },
            quantity: requested.outstanding,
            serials: "",
            cost: "0.00",
            reserve: true,
            requestLine: {
              id: requested.id,
              requestId: request.id,
              requestNumber: request.request_number,
              clientName: request.client_name,
              outstanding: requested.outstanding
            }
          }))
      ];
    });
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadData() {
      setRefsLoading(true);
      const requests = [fetch(data.api.products, { signal: controller.signal })];
      if (isReceiving) {
        requests.push(fetch(data.api.suppliers, { signal: controller.signal }));
      }
      const [productsResponse, suppliersResponse] = await Promise.all(requests);
      setProducts(productsResponse.ok ? await productsResponse.json() : []);
      setSuppliers(suppliersResponse?.ok ? await suppliersResponse.json() : []);
      setRefsLoading(false);
    }

    loadData().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError(`Could not load ${isReceiving ? "receiving" : "stock unit"} data.`);
        setRefsLoading(false);
      }
    });

    return () => controller.abort();
  }, [data.api.products, data.api.suppliers, isReceiving]);

  useEffect(() => {
    if (preselectApplied.current || !preselectedProductId || !products.length) return;
    preselectApplied.current = true;
    const match = products.find((product) => String(product.id) === preselectedProductId);
    if (match) {
      addProductLine(match);
    }
  }, [preselectedProductId, products]);

  const filteredProducts = products
    .filter((product) => {
      const text = `${product.display_name} ${product.sku} ${product.barcode || ""}`.toLowerCase();
      return query && text.includes(query.toLowerCase());
    })
    .slice(0, 6);
  const selectedSupplier = suppliers.find((supplier) => String(supplier.id) === String(form.supplier));
  // Lines from a client request go to that client, so a receipt made only of
  // them has no destination to choose.
  const onlyRequestLines = lines.length > 0 && lines.every((line) => line.requestLine);
  const destinationOptions = onlyRequestLines
    ? []
    : [
        ...(canReserve ? [["reserve", "Reserve for..."]] : []),
        ...(canAssign ? [["assign", "Assign to employee"]] : [])
      ];
  const destination = onlyRequestLines ? "" : form.destination;
  const isAssigning = destination === "assign";
  const destinationType = isAssigning ? "internal" : form.reservedForType;
  const destinationParties = destinationType === "client" ? partyLookups.clients : partyLookups.internalParties;
  const destinationParty = destination
    ? destinationParties.find((party) => String(party.id) === String(form.destinationValue))
    : undefined;
  const handledByName = data.user?.displayName || data.user?.username || "-";
  const totalUnits = lines.reduce((total, line) => total + Math.max(Number(line.quantity) || 0, 0), 0);
  const totalCost = lines.reduce(
    (total, line) => total + (Number(line.quantity) || 0) * (Number(line.cost) || 0),
    0
  );

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addSupplierItem(item) {
    setSuppliers((current) =>
      [...current, item].sort((left, right) =>
        String(left.name || "").localeCompare(String(right.name || ""))
      )
    );
  }

  function createSupplierOption(name) {
    // New Supplier values are held locally (not saved to the server) until the
    // receiving record itself saves successfully -- see createLookupOption in
    // AddProductPage for the identical pattern used for Category/Brand.
    const trimmedName = name.trim();

    if (!trimmedName) {
      throw new Error("Enter a supplier name before creating it.");
    }

    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const pending = { id: pendingId, name: trimmedName, __pending: true };
    addSupplierItem(pending);
    updateField("supplier", pendingId);
    return pending;
  }

  function handleProductCreated(product) {
    // The product is saved right away (it is a normal catalogue entry), then
    // dropped straight onto this receipt as a line ready for quantity/serials.
    setProducts((current) => [...current, product]);
    addProductLine(product);
    setNewProductOpen(false);
    showSuccess(`Product ${product.display_name} created and added.`);
  }

  function addProductLine(product) {
    setLines((current) => [
      ...current,
      {
        key: `${product.id}-${Date.now()}`,
        product,
        quantity: 1,
        serials: "",
        cost: "0.00",
        reserve: true
      }
    ]);
    setQuery("");
  }

  // A scanned product barcode or SKU that matches exactly one product adds its
  // line; anything else fills the search.
  function handleProductScan(code) {
    const wanted = code.trim().toLowerCase();
    const matches = products.filter((product) =>
      [product.barcode, product.sku].some((value) => String(value || "").trim().toLowerCase() === wanted)
    );
    if (matches.length === 1) {
      addProductLine(matches[0]);
      showSuccess(`Added ${matches[0].display_name}.`);
    } else {
      setQuery(code);
    }
  }

  // Each scanned serial is appended to the line; quantity grows to match.
  function addScannedSerial(key, code) {
    setLines((current) =>
      current.map((line) => {
        if (line.key !== key) return line;
        const serials = parseSerials(line.serials);
        if (serials.includes(code)) return line;
        const next = [...serials, code];
        return { ...line, serials: next.join("\n"), quantity: Math.max(Number(line.quantity) || 0, next.length) };
      })
    );
  }

  function updateLine(key, field, value) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, [field]: value } : line))
    );
  }

  function removeLine(key) {
    setLines((current) => current.filter((line) => line.key !== key));
  }

  function parseSerials(value) {
    return value
      .split(/\r?\n|,/)
      .map((serial) => serial.trim())
      .filter(Boolean);
  }

  // Only the typed/scanned serials are sent. Units with no serial are made by the
  // backend (auto_serial_count) and flagged as generic there.
  function typedReceivingSerials(line) {
    const quantity = Number(line.quantity) || 0;
    const serialNumbers = parseSerials(line.serials);

    if (serialNumbers.length > quantity) {
      throw new Error(`Serial number count cannot exceed quantity for ${line.product.display_name}.`);
    }

    return serialNumbers;
  }

  // The receiving API's fields for the chosen destination; a client or employee
  // created in the picker is sent by name and saved with the receipt.
  function destinationPayload() {
    if (!destination) return {};
    if (destinationType === "client") {
      return destinationParty.__pending
        ? { reserve_client_name_input: destinationParty.name }
        : { reserve_for_client: destinationParty.id };
    }
    return internalPartyPayload(
      form.destinationValue,
      partyLookups.internalParties,
      isAssigning
        ? { idKey: "assign_to", nameKey: "assign_to_name_input", kindKey: "assign_to_kind_input" }
        : { idKey: "reserve_for_internal", nameKey: "reserve_internal_name_input", kindKey: "reserve_internal_kind_input" }
    );
  }

  async function createReceivingRecord() {
    const itemInputs = lines.map((line) => {
      const quantity = Number(line.quantity) || 0;

      if (quantity < 1) {
        throw new Error(`Quantity must be at least 1 for ${line.product.display_name}.`);
      }

      const typedSerials = typedReceivingSerials(line);

      return {
        product: line.product.id,
        quantity,
        ...(typedSerials.length ? { serial_numbers: typedSerials } : {}),
        auto_serial_count: quantity - typedSerials.length,
        cost: line.cost || "0.00",
        reserve: line.reserve !== false,
        ...(line.requestLine ? { request_line: line.requestLine.id } : {})
      };
    });

    if (destination) {
      if (!destinationParty) {
        throw new Error(
          isAssigning
            ? "Choose the employee to assign the stock to, or keep it in stock."
            : "Choose who the stock is reserved for, or keep it in stock."
        );
      }
      if (!lines.some((line) => !line.requestLine && line.reserve !== false)) {
        throw new Error(`Tick at least one line to ${isAssigning ? "assign" : "reserve"}, or keep the stock.`);
      }
    }

    const response = await fetch(data.api.receivingRecords, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": data.csrfToken
      },
      body: JSON.stringify({
        ...(selectedSupplier?.__pending
          ? { supplier_name_input: selectedSupplier.name }
          : { supplier: form.supplier }),
        ...destinationPayload(),
        received_date: form.entryDate,
        po_number: form.poNumber,
        supplier_invoice_number: form.supplierInvoiceNumber,
        notes: form.notes,
        idempotency_key: idempotencyKey,
        item_inputs: itemInputs
      })
    });

    if (!response.ok) {
      const details = await response.json().catch(() => ({}));
      throw new Error(firstApiError(details) || "Could not create receiving record.");
    }

    const created = await response.json();
    let outcome = "";
    if (created.reservation) {
      outcome = ` Reserved for ${created.reservation.reserved_for} (${created.reservation.reservation_number}).`;
    } else if (created.assignment) {
      outcome = ` Assigned to ${created.assignment.issued_to} (${created.assignment.issue_number}).`;
    }
    if (created.request_reservations?.length) {
      outcome += ` Reserved for ${created.request_reservations
        .map((row) => `${row.client_name} (${row.request_number})`)
        .join(", ")}.`;
    }
    showSuccess(`Receiving record created.${outcome}`);
    navigateAfterDelay(created.id ? `/operations/receiving/${created.id}/` : data.routes.receivingRecords);
  }

  async function createProductUnits() {
    for (const line of lines) {
      const quantity = Number(line.quantity) || 0;
      const serials = parseSerials(line.serials);

      for (let index = 0; index < quantity; index += 1) {
        // No typed serial: omit it and the backend makes one and flags the unit.
        const serialNumber = serials[index] || "";
        const response = await fetch(data.api.productUnits, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": data.csrfToken
          },
          body: JSON.stringify({
            product: line.product.id,
            ...(serialNumber ? { serial_number: serialNumber } : {}),
            status: "available",
            supplier: null,
            cost: line.cost || "0.00",
            purchase_date: form.entryDate,
            notes: form.notes
          })
        });

        if (!response.ok) {
          const details = await response.json().catch(() => ({}));
          throw new Error(firstApiError(details) || "Could not create stock unit.");
        }
      }
    }

    showSuccess("Stock units added.");
    navigateAfterDelay(data.routes.inventory);
  }

  async function saveStockUnits() {
    setSaving(true);
    try {
      if (!form.entryDate) {
        throw new Error(`${isReceiving ? "Receiving Date" : "Entry Date"} is required.`);
      }
      if (!lines.length) {
        throw new Error("At least one product is required.");
      }
      if (isReceiving && !form.supplier) {
        throw new Error("Supplier is required when receiving stock.");
      }

      if (isReceiving) {
        await createReceivingRecord();
      } else {
        await createProductUnits();
      }
      // saving intentionally stays true here until navigateAfterDelay's
      // redirect fires (scheduled inside createReceivingRecord/
      // createProductUnits above) -- see SavingOverlay.
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">{isReceiving ? "Receive Stock" : "Add Unit"}</h1>
              <p className="bim-page-description">
                {isReceiving
                  ? "Record supplier stock received with reference details."
                  : "Add physical inventory units without supplier or receipt details."}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/inventory/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveStockUnits} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Save className="h-4 w-4" />
                {isReceiving ? "Receive Stock" : "Add Units"}
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          {canReceiveFromRequest && openRequests.length ? (
            <ReceiveFromRequests requests={openRequests} selectedIds={selectedRequestIds} onToggle={toggleRequest} />
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection
              icon={isReceiving ? "inbox" : "package-plus"}
              title={isReceiving ? "Receiving Information" : "Unit Entry"}
              subtitle={isReceiving ? "Supplier and reference details for this stock receipt." : "Minimal details for manual stock-unit entry."}
            >
              <div className="grid gap-5">
                <Field label={isReceiving ? "Receiving Date" : "Entry Date"} required>
                  <DateInput value={form.entryDate} onChange={(value) => updateField("entryDate", value)} />
                </Field>
                {isReceiving ? (
                  <SearchableCreatableSelect
                    label="Supplier"
                    required
                    value={form.supplier}
                    onChange={(value) => updateField("supplier", value)}
                    options={suppliers}
                    getOptionLabel={(item) => item.name}
                    onCreate={createSupplierOption}
                    placeholder="Search or create supplier..."
                    loading={refsLoading}
                  />
                ) : null}
                {destinationOptions.length ? (
                  <Field label="Destination">
                    <SelectInput
                      value={destination}
                      onChange={(value) => setForm((current) => ({ ...current, destination: value, destinationValue: "" }))}
                      options={destinationOptions}
                      placeholder="Keep in stock"
                    />
                  </Field>
                ) : null}
                {destination === "reserve" ? (
                  <ReservedForPicker
                    type={form.reservedForType}
                    onTypeChange={(value) => updateField("reservedForType", value)}
                    value={form.destinationValue}
                    onValueChange={(value) => updateField("destinationValue", value)}
                    typeOptions={RECEIVING_RESERVE_TYPE_OPTIONS}
                    clients={partyLookups.clients}
                    internalParties={partyLookups.internalParties}
                    setClients={partyLookups.setClients}
                    setInternalParties={partyLookups.setInternalParties}
                  />
                ) : null}
                {isAssigning ? (
                  <InternalPartyPicker
                    label="Assigned To"
                    required
                    value={form.destinationValue}
                    onChange={(value) => updateField("destinationValue", value)}
                    parties={partyLookups.internalParties}
                    setParties={partyLookups.setInternalParties}
                  />
                ) : null}
                {isReceiving ? (
                  <>
                    <Field label="Supplier Invoice #">
                      <TextInput value={form.supplierInvoiceNumber} onChange={(value) => updateField("supplierInvoiceNumber", value)} placeholder="Enter supplier invoice #" />
                    </Field>
                    <Field label="Purchase Order #">
                      <TextInput value={form.poNumber} onChange={(value) => updateField("poNumber", value)} placeholder="Enter purchase order #" />
                    </Field>
                  </>
                ) : null}
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Condition notes, discrepancies, special instructions..." />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Products" subtitle="Search or scan a product, then add physical units.">
              <div className="relative">
                <div className="flex flex-col gap-3 sm:flex-row">
                  <SearchBar
                    className="flex-1"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onScan={handleProductScan}
                    placeholder="Search product by name, SKU, or barcode..."
                  />
                  {canCreateProduct ? (
                    <button
                      type="button"
                      onClick={() => setNewProductOpen(true)}
                      className="inline-flex h-10 items-center gap-2 rounded-md border border-nexus-line px-3 text-sm font-semibold text-zinc-200 hover:bg-nexus-panel2"
                    >
                      <Plus className="h-4 w-4" />
                      New Product
                    </button>
                  ) : null}
                </div>
                {query && !filteredProducts.length && !refsLoading ? (
                  <div className="absolute z-20 mt-2 w-full rounded-lg border border-nexus-line bg-nexus-panel px-4 py-3 text-sm text-zinc-400 shadow-2xl">
                    No product matches &quot;{query}&quot;.
                    {canCreateProduct ? (
                      <button
                        type="button"
                        onClick={() => setNewProductOpen(true)}
                        className="ml-2 font-semibold text-[var(--bim-orange-text)] hover:text-white"
                      >
                        Create it now
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {filteredProducts.length ? (
                  <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel shadow-2xl">
                    {filteredProducts.map((product) => (
                      <button
                        key={product.id}
                        onClick={() => addProductLine(product)}
                        type="button"
                        className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                      >
                        <span>
                          <span className="block text-sm font-bold text-white">
                            {product.display_name}
                            <AvailableCount available={product.available_units} total={product.total_units} className="ml-2" />
                          </span>
                          <span className="font-mono text-xs text-[var(--bim-orange-text)]">{product.sku}</span>
                        </span>
                        <Plus className="h-4 w-4 text-zinc-500" />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="mt-4 rounded-lg border border-dashed border-nexus-line bg-black/30">
                {lines.length ? (
                  lines.map((line) => (
                    // Wraps by the card's own width, which a screen breakpoint cannot tell.
                    <div key={line.key} className="flex items-start gap-3 border-b border-nexus-line p-4 last:border-b-0">
                      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">
                        <div className="min-w-0 flex-[1_1_12rem]">
                          <p className="font-bold text-white">{line.product.display_name}</p>
                          <p className="mt-1 font-mono text-xs text-[var(--bim-orange-text)]">{line.product.sku}</p>
                          {line.requestLine ? (
                            <p className="mt-2 text-xs font-semibold text-zinc-300">
                              For{" "}
                              <RecordNumberLink href={clientRequestHref(line.requestLine.requestId)}>
                                {line.requestLine.requestNumber}
                              </RecordNumberLink>{" "}
                              {line.requestLine.clientName}, needs {formatCount(line.requestLine.outstanding)}
                            </p>
                          ) : destinationParty ? (
                            <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs font-semibold text-zinc-300">
                              <input
                                type="checkbox"
                                checked={line.reserve !== false}
                                onChange={(event) => updateLine(line.key, "reserve", event.target.checked)}
                              />
                              {isAssigning ? "Assign to" : "Reserve for"} {destinationParty.name}
                            </label>
                          ) : null}
                        </div>
                        <div className="max-w-[8rem] flex-[1_1_6rem]">
                          <CompactField label="Quantity">
                            <TextInput value={line.quantity} onChange={(value) => updateLine(line.key, "quantity", value)} />
                          </CompactField>
                        </div>
                        <div className="max-w-[8rem] flex-[1_1_6rem]">
                          <CompactField label="Unit Cost">
                            <TextInput value={line.cost} onChange={(value) => updateLine(line.key, "cost", value)} />
                          </CompactField>
                        </div>
                        <div className="min-w-0 flex-[1_1_16rem]">
                          <CompactField label="Serial Numbers">
                            <div className="flex items-start gap-2">
                              <textarea
                                value={line.serials}
                                onChange={(event) => updateLine(line.key, "serials", event.target.value)}
                                className="min-h-10 min-w-0 flex-1 rounded-md border border-nexus-line bg-black px-3 py-2 text-sm text-zinc-200 outline-none placeholder:text-zinc-600"
                                placeholder="One per line. Blank = no serial (generic unit)"
                              />
                              <ScanButton
                                multiple
                                title="Scan Serial Numbers"
                                label="Scan serial numbers"
                                onScan={(code) => addScannedSerial(line.key, code)}
                                className="h-10 w-10 rounded-md border border-nexus-line"
                              />
                            </div>
                          </CompactField>
                        </div>
                      </div>
                      <button onClick={() => removeLine(line.key)} type="button" className="shrink-0 text-zinc-500 hover:text-nexus-red" aria-label={`Remove ${line.product.display_name}`}>
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))
                ) : (
                  <div className="grid min-h-36 place-items-center text-center text-sm text-zinc-600">
                    <span>
                      <Package className="mx-auto mb-3 h-8 w-8" />
                      No products added yet
                      <br />
                      Search above, or create a new product, to add items
                    </span>
                  </div>
                )}
              </div>
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">{isReceiving ? "Receiving Summary" : "Unit Summary"}</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Date" value={formatDate(form.entryDate)} />
              {isReceiving ? <DetailRow label="Supplier" value={selectedSupplier?.name || "-"} /> : null}
              {destinationOptions.length ? (
                <DetailRow
                  label="Destination"
                  value={destinationOptions.find(([key]) => key === destination)?.[1].replace("...", "") || "Keep in stock"}
                />
              ) : null}
              {destination ? (
                <DetailRow label={isAssigning ? "Assigned To" : "Reserved For"} value={destinationParty?.name || "-"} />
              ) : null}
              {isReceiving ? <DetailRow label="Supplier Invoice #" value={form.supplierInvoiceNumber || "-"} /> : null}
              {isReceiving ? <DetailRow label="Purchase Order #" value={form.poNumber || "-"} /> : null}
              {selectedRequestIds.length ? (
                <DetailRow
                  label="Client Requests"
                  value={[...new Set(lines.filter((line) => line.requestLine).map((line) => line.requestLine.requestNumber))].join(", ")}
                />
              ) : null}
              <DetailRow label={isReceiving ? "Received By" : "Added By"} value={handledByName} />
              <DetailRow label="Products" value={lines.length} strong />
              <DetailRow label="Total Units" value={totalUnits} strong />
              <DetailRow label="Total Cost" value={totalCost ? `$${totalCost.toFixed(2)}` : "-"} />
            </dl>
          </section>
        </aside>
      </div>
      {newProductOpen ? (
        <QuickAddProductModal
          data={data}
          initialName={query}
          onClose={() => setNewProductOpen(false)}
          onCreated={handleProductCreated}
        />
      ) : null}
    </Shell>
  );
}

// Creates a catalogue product without leaving Receive Stock / Add Unit. Same
// fields and payload as AddProductPage (minus the image, which can be added
// later from the product's edit page); Category/Brand can be created inline too.
function QuickAddProductModal({ data, initialName = "", onClose, onCreated }) {
  const [form, setForm] = useState({
    descript: initialName,
    category: "",
    brand: "",
    modelName: "",
    barcode: "",
    reorderStockLevel: "",
    group: "",
    groupLowStockAlert: ""
  });
  const [refs, setRefs] = useState({ categories: [], brands: [], groups: [] });
  const [refsLoading, setRefsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRefs() {
      const groupsRequest = data.permissions?.canViewProductGroups
        ? fetch(data.api.productGroups, { signal: controller.signal })
        : null;
      const [categoriesResponse, brandsResponse, groupsResponse] = await Promise.all([
        fetch(data.api.categories, { signal: controller.signal }),
        fetch(data.api.brands, { signal: controller.signal }),
        groupsRequest
      ]);
      setRefs({
        categories: categoriesResponse.ok ? await categoriesResponse.json() : [],
        brands: brandsResponse.ok ? await brandsResponse.json() : [],
        groups: groupsResponse?.ok ? await groupsResponse.json() : []
      });
      setRefsLoading(false);
    }

    loadRefs().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setError("Could not load categories and brands.");
        setRefsLoading(false);
      }
    });

    return () => controller.abort();
  }, [data.api.brands, data.api.categories, data.api.productGroups, data.permissions]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape" && !saving) onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  const selectedCategory = refs.categories.find((category) => String(category.id) === String(form.category));
  const selectedBrand = refs.brands.find((brand) => String(brand.id) === String(form.brand));
  const selectedGroup = refs.groups.find((group) => String(group.id) === String(form.group));

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function createLookupOption(kind, name) {
    // Held locally until the product saves -- same pending pattern as AddProductPage,
    // so a failed save never leaves a stray Category/Brand row behind.
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error("Enter a name before creating a catalogue value.");
    }
    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const { listName, labelField } = {
      category: { listName: "categories", labelField: "name" },
      brand: { listName: "brands", labelField: "brandname" },
      group: { listName: "groups", labelField: "name" }
    }[kind];
    const pending = { id: pendingId, [labelField]: trimmedName, __pending: true };
    setRefs((current) => ({
      ...current,
      [listName]: [...current[listName], pending].sort((left, right) =>
        String(left[labelField] || "").localeCompare(String(right[labelField] || ""))
      )
    }));
    updateField(kind, pendingId);
    return pending;
  }

  async function saveProduct() {
    setError("");
    if (!form.descript.trim() || !form.category || !form.brand || !form.modelName.trim()) {
      setError("Product name, category, brand and model are required.");
      return;
    }
    setSaving(true);
    try {
      const payload = new FormData();
      payload.append("descript", form.descript.trim());
      if (selectedCategory?.__pending) {
        payload.append("category_name_input", selectedCategory.name);
      } else {
        payload.append("category", form.category);
      }
      if (selectedBrand?.__pending) {
        payload.append("brand_name_input", selectedBrand.brandname);
      } else {
        payload.append("brand", form.brand);
      }
      payload.append("model_name_input", form.modelName.trim());
      if (selectedGroup?.__pending) {
        payload.append("group_name_input", selectedGroup.name);
        if (form.groupLowStockAlert.trim()) {
          payload.append("group_low_stock_alert_input", form.groupLowStockAlert.trim());
        }
      } else if (form.group) {
        payload.append("group", form.group);
      }
      payload.append("barcode", form.barcode.trim());
      if (form.reorderStockLevel.trim()) {
        payload.append("reorder_stock_level", form.reorderStockLevel);
      }
      payload.append("isactive", "true");

      const response = await fetch(data.api.products, {
        method: "POST",
        headers: { "X-CSRFToken": data.csrfToken },
        body: payload
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save product.");
      }
      onCreated(await response.json());
    } catch (saveError) {
      setError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New product"
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/80 p-6 backdrop-blur-sm"
    >
      <div className="my-8 w-full max-w-xl rounded-lg border border-nexus-line bg-nexus-panel shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-nexus-line px-5 py-4">
          <div>
            <h2 className="bim-section-title">New Product</h2>
            <p className="mt-1 text-sm text-zinc-400">Add it to the catalogue and to this receipt in one step.</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="text-zinc-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid gap-5 p-5">
          {error ? (
            <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {error}
            </div>
          ) : null}
          <Field label="Product Name" required>
            <TextInput value={form.descript} onChange={(value) => updateField("descript", value)} placeholder="Enter product name" />
          </Field>
          <SearchableCreatableSelect
            label="Category"
            required
            value={form.category}
            onChange={(value) => updateField("category", value)}
            options={refs.categories}
            getOptionLabel={(item) => item.name}
            onCreate={(name) => createLookupOption("category", name)}
            placeholder="Search or create category..."
            loading={refsLoading}
          />
          <SearchableCreatableSelect
            label="Brand"
            required
            value={form.brand}
            onChange={(value) => updateField("brand", value)}
            options={refs.brands}
            getOptionLabel={(item) => item.brandname}
            onCreate={(name) => createLookupOption("brand", name)}
            placeholder="Search or create brand..."
            loading={refsLoading}
          />
          <Field label="Model" required>
            <TextInput value={form.modelName} onChange={(value) => updateField("modelName", value)} placeholder="Enter model" />
          </Field>
          <Field label="Barcode">
            <TextInput value={form.barcode} onChange={(value) => updateField("barcode", value)} placeholder="EAN-13 or UPC barcode (optional)" />
          </Field>
          <ProductGroupField
            value={form.group}
            onChange={(value) => updateField("group", value)}
            groups={refs.groups}
            selectedGroup={selectedGroup}
            loading={refsLoading}
            onCreate={data.permissions?.canCreateProductGroup ? (name) => createLookupOption("group", name) : undefined}
            alertValue={form.groupLowStockAlert}
            onAlertChange={(value) => updateField("groupLowStockAlert", value)}
            productAlert={form.reorderStockLevel.trim()}
          />
          <Field label="Low Stock Alert">
            <TextInput value={form.reorderStockLevel} onChange={(value) => updateField("reorderStockLevel", value)} placeholder="Optional" />
            {selectedGroup ? (
              <span className="mt-2 block text-xs text-zinc-500">Ignored while this product is in a group: the group's alert applies.</span>
            ) : null}
          </Field>
        </div>
        <div className="flex justify-end gap-3 border-t border-nexus-line px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="inline-flex h-9 items-center rounded-md px-3 text-sm font-semibold text-zinc-200 hover:bg-nexus-panel2"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={saveProduct}
            disabled={saving}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 text-sm font-semibold text-black"
          >
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Create & Add"}
          </button>
        </div>
      </div>
    </div>
  );
}

function CreateDeliveryPage({ data }) {
  const today = todayLocal();
  const reservationId = new URLSearchParams(window.location.search).get("reservation") || "";
  const [reservation, setReservation] = useState(null);
  const [form, setForm] = useState({
    client: "",
    customerName: "",
    receiverName: "",
    invoiceNumber: "",
    deliveryDate: today,
    notes: ""
  });
  const [units, setUnits] = useState([]);
  const [clients, setClients] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const [response, clientsResponse] = await Promise.all([
        fetch(`${data.api.productUnits}?status=available`, { signal: controller.signal }),
        fetch(data.api.clients, { signal: controller.signal })
      ]);
      setUnits(response.ok ? await response.json() : []);
      setClients(clientsResponse.ok ? await clientsResponse.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load available stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.clients, data.api.productUnits]);

  // Delivering a reservation: pre-fill its client and reserved units. The unit
  // list is fixed to the reservation lines (the whole reservation is delivered).
  useEffect(() => {
    if (!reservationId) return undefined;
    const controller = new AbortController();

    async function loadReservation() {
      const response = await fetch(data.api.reservationDetail.replace("{id}", reservationId), {
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Could not load the reservation.");
      const record = await response.json();
      if (record.status !== "active" || record.reserved_for_type !== "client") {
        throw new Error("Only active client reservations can be delivered.");
      }
      setReservation(record);
      setForm((current) => ({
        ...current,
        client: record.reserved_for_client ? String(record.reserved_for_client) : current.client,
        customerName: record.reserved_for || current.customerName
      }));
      setSelectedUnits(
        (record.items || [])
          .filter((item) => item.isactive)
          .map((item) => ({
            id: item.product_unit,
            product: item.product,
            product_name: item.product_name,
            product_sku: item.product_sku,
            serial_number: item.serial_number,
            serial_is_generated: item.serial_is_generated,
            status: item.product_unit_status,
            salePrice: "0.00"
          }))
      );
    }

    loadReservation().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError(loadFailure.message);
      }
    });

    return () => controller.abort();
  }, [data.api.reservationDetail, reservationId]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addClientItem(item) {
    setClients((current) =>
      current.some((client) => client.id === item.id)
        ? current
        : [...current, item].sort((a, b) => a.name.localeCompare(b.name))
    );
  }

  function createClientOption(name) {
    // New Client values are held locally (not saved to the server) until the
    // delivery itself saves successfully -- see createLookupOption in
    // AddProductPage for the identical pattern used for Category/Brand.
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error("Enter a client name before creating it.");
    }
    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const pending = { id: pendingId, name: trimmedName, __pending: true };
    addClientItem(pending);
    updateField("client", pendingId);
    updateField("customerName", pending.name);
    return pending;
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, { ...unit, salePrice: "0.00" }]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits.map((unit) => ({ ...unit, salePrice: "0.00" }))]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  const totalSalePrice = selectedUnits.reduce(
    (total, unit) => total + (Number(unit.salePrice) || 0),
    0
  );

  function updateUnitSalePrice(unitId, value) {
    setSelectedUnits((current) =>
      current.map((unit) => (unit.id === unitId ? { ...unit, salePrice: value } : unit))
    );
  }

  async function completeDelivery() {
    setSaving(true);
    try {
      const selectedClient = clients.find((client) => String(client.id) === String(form.client));
      if (!selectedClient || !selectedUnits.length) {
        throw new Error("Client and at least one stock unit are required.");
      }

      const response = await fetch(data.api.deliveries, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...(selectedClient.__pending
            ? { client_name_input: selectedClient.name }
            : { client: selectedClient.id }),
          customer_name: selectedClient.name,
          receiver_name: form.receiverName,
          invoice_number: form.invoiceNumber,
          delivery_date: form.deliveryDate,
          notes: form.notes,
          ...(reservation ? { from_reservation: reservation.id } : {}),
          unit_ids: selectedUnits.map((unit) => unit.id),
          unit_sale_prices: Object.fromEntries(
            selectedUnits.map((unit) => [unit.id, unit.salePrice || "0.00"])
          )
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not complete delivery.");
      }

      const created = await response.json();
      showSuccess("Delivery completed.");
      navigateAfterDelay(created.id ? `/operations/deliveries/${created.id}/` : data.routes.deliveryRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Create Delivery</h1>
              <p className="bim-page-description">
                {reservation
                  ? `Delivering reservation ${reservation.reservation_number}. Its reserved units are sold to the client and the reservation is closed.`
                  : "Record outgoing stock and update unit status."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3 text-sm">
              <a href={reservation ? `/operations/reservations/${reservation.id}/` : "/inventory/"} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={completeDelivery} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                Complete Delivery
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="delivery" title="Delivery Information" subtitle="Internal stock exit details for this dispatch.">
              <div className="grid gap-5">
                <Field label="Delivery Date" required>
                  <DateInput value={form.deliveryDate} onChange={(value) => updateField("deliveryDate", value)} />
                </Field>
                <SearchableCreatableSelect
                  label="Client"
                  required
                  value={form.client}
                  onChange={(value) => {
                    const selected = clients.find((client) => String(client.id) === String(value));
                    updateField("client", value);
                    updateField("customerName", selected?.name || "");
                  }}
                  options={clients}
                  onCreate={createClientOption}
                  placeholder="Search or create client..."
                />
                <Field label="Receiver">
                  <TextInput value={form.receiverName} onChange={(value) => updateField("receiverName", value)} placeholder="Person receiving the delivery (optional)" />
                </Field>
                <Field label="Invoice Number">
                  <TextInput value={form.invoiceNumber} onChange={(value) => updateField("invoiceNumber", value)} placeholder="Enter invoice number" />
                </Field>
              </div>
              <div className="mt-5">
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Delivery notes or handover instructions..." />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Stock Units" subtitle={reservation ? "Reserved units from this reservation." : "Search available stock units and add them to this delivery."}>
              <div className="relative" hidden={Boolean(reservationId)}>
                <SearchBar
                  className="flex-1"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onScan={handleScan}
                  placeholder="Search available unit by product, SKU, barcode, or serial..."
                />
                <UnitPickerResults
                  rows={pickerRows}
                  className="absolute z-20 mt-2 w-full overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel shadow-2xl"
                  onAddGeneric={addUnits}
                  renderUnit={(unit, available) => (
                      <button
                        key={unit.id}
                        onClick={() => addUnit(unit)}
                        type="button"
                        className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                      >
                        <span>
                          <span className="block text-sm font-bold text-white">
                            {unit.product_name}
                            <AvailableCount available={available} className="ml-2" />
                          </span>
                          <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.product_sku} / {unit.serial_number}</span>
                        </span>
                        <Plus className="h-4 w-4 text-zinc-500" />
                      </button>
                  )}
                />
              </div>

              <div className="mt-4 rounded-lg border border-dashed border-nexus-line bg-black/30">
                {selectedUnits.length ? (
                  groupSelectedUnits(selectedUnits).map((entry) => {
                    const unit = entry.units[0];
                    const many = entry.generic && entry.units.length > 1;
                    return (
                      <div key={entry.key} className="flex items-start gap-3 border-b border-nexus-line p-4 last:border-b-0">
                        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">
                          <div className="min-w-0 flex-[1_1_12rem]">
                            <p className="font-bold text-white">{unit.product_name}</p>
                            <p className="mt-1 font-mono text-xs text-[var(--bim-orange-text)]">{unit.product_sku}</p>
                          </div>
                          <p className="min-w-0 flex-[1_1_8rem] break-all font-mono text-sm text-zinc-300">
                            {entry.generic ? (
                              <>
                                No serial
                                <span className="ml-2 font-sans text-xs text-zinc-500">
                                  {formatCount(entry.units.length)} {entry.units.length === 1 ? "unit" : "units"}
                                </span>
                              </>
                            ) : (
                              unit.serial_number
                            )}
                          </p>
                          <div className="max-w-[14rem] flex-[1_1_9rem]">
                            <CompactField label={many ? "Reference Sale Price (each)" : "Reference Sale Price"}>
                              <TextInput
                                value={unit.salePrice}
                                onChange={(value) => entry.units.forEach((member) => updateUnitSalePrice(member.id, value))}
                              />
                            </CompactField>
                          </div>
                        </div>
                        {reservationId ? null : (
                          <button
                            onClick={() => entry.units.forEach((member) => removeUnit(member.id))}
                            type="button"
                            className="shrink-0 text-zinc-500 hover:text-nexus-red"
                            aria-label={entry.generic ? `Remove ${unit.product_name} (no serial)` : `Remove ${unit.serial_number}`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="grid min-h-36 place-items-center text-center text-sm text-zinc-600">
                    <span>
                      <Package className="mx-auto mb-3 h-8 w-8" />
                      No stock units selected yet
                      <br />
                      Search above to add available units
                    </span>
                  </div>
                )}
              </div>
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Delivery Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Date" value={formatDate(form.deliveryDate)} />
              <DetailRow label="Client" value={clients.find((client) => String(client.id) === String(form.client))?.name || "-"} />
              <DetailRow label="Receiver" value={form.receiverName || "-"} />
              <DetailRow label="Invoice Number" value={form.invoiceNumber || "-"} />
              <DetailRow label="Units" value={selectedUnits.length} strong />
              <DetailRow label="Reference Sale Price" value={totalSalePrice ? `$${totalSalePrice.toFixed(2)}` : "-"} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function AddProductHeader({ isNew = true, productId, saving, onReset, onSave, onSaveAnother, onSaveAddUnit }) {
  return (
    <header className="mb-5 border-b border-nexus-line pb-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div>
        <h1 className="bim-page-title">{isNew ? "Add Product" : "Edit Product"}</h1>
        <p className="bim-page-description">
          {isNew ? "Create a new product definition for the catalogue." : "Update the catalogue details for this product."}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {!isNew ? (
          <Button as="a" href={`/inventory/products/${productId}/`} variant="secondary">
            Cancel
          </Button>
        ) : null}
        <Button onClick={onReset} type="button" variant="secondary">
          <RotateCcw className="h-4 w-4" />
          Reset
        </Button>
        {isNew ? (
          <Button
            disabled={saving}
            onClick={onSaveAddUnit}
            type="button"
            variant="secondary"
            title="Save the product, then add physical stock units already on hand"
          >
            <Icon name={workflowMeta.add_stock_unit.icon} className="h-4 w-4" />
            Save & Add Unit
          </Button>
        ) : null}
        {isNew ? (
          <Button disabled={saving} onClick={onSaveAnother} type="button" variant="secondary">
            <Plus className="h-4 w-4" />
            Save & Add Another
          </Button>
        ) : null}
        <Button disabled={saving} onClick={onSave} type="button" variant="primary">
          <Save className="h-4 w-4" />
          {isNew ? "Save Product" : "Save Changes"}
        </Button>
      </div>
      </div>
    </header>
  );
}

function FormSection({ icon, title, subtitle, children }) {
  return (
    <Card className="mb-5 min-w-0 p-4 sm:p-5">
      <CardHeader className="flex items-start gap-3 px-0 py-0 pb-5">
        <span className="rounded-lg bg-[rgb(var(--bim-orange-rgb)/10%)] p-2 text-[var(--bim-orange-text)]">
          <Icon name={icon} className="h-5 w-5" />
        </span>
        <div>
          <CardTitle className="normal-case tracking-normal text-white">{title}</CardTitle>
          <CardDescription>{subtitle}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="pt-5">{children}</CardContent>
    </Card>
  );
}

function Field({ label, required = false, children }) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-white">
        {label}
        {required ? <span className="text-[var(--bim-orange-text)]">*</span> : null}
      </span>
      <span className="mt-2 block">{children}</span>
    </label>
  );
}

function TextInput({ value, onChange, placeholder, disabled = false, type = "text" }) {
  return (
    <Input
      type={type}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange?.(event.target.value)}
      placeholder={placeholder}
      className=""
    />
  );
}

function CompactField({ label, children }) {
  return (
    <label className="grid gap-1.5 text-xs font-semibold text-zinc-500">
      <span>{label}</span>
      {children}
    </label>
  );
}

function SelectInput({ value, onChange, options, placeholder, disabled = false }) {
  return (
    <select
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-10 w-full rounded-md border border-nexus-line bg-black px-3 text-sm text-zinc-200 outline-none disabled:bg-zinc-800/80 disabled:text-zinc-500"
    >
      <option value="">{placeholder}</option>
      {options.map(([optionValue, optionLabel]) => (
        <option key={optionValue} value={optionValue}>
          {optionLabel}
        </option>
      ))}
    </select>
  );
}

const RESERVED_FOR_TYPE_OPTIONS = [
  ["client", "Client"],
  ["supplier", "Supplier"],
  ["internal", "Employee"]
];
// Receive Stock reserves for a client or an employee, never for a supplier.
const RECEIVING_RESERVE_TYPE_OPTIONS = RESERVED_FOR_TYPE_OPTIONS.filter(([type]) => type !== "supplier");

const REPAIR_SOURCE_OPTIONS = [
  ["internal_stock", "Internal stock"],
  ["client_return", "Client return (warranty)"],
  ["internal_party", "Employee"],
  ["client_item", "Client's item (not in system)"]
];

// Loads the lookup lists the party pickers need. Failed/forbidden requests just
// leave a list empty, the same way the Delivery page treats its client list.
function usePartyLookups(data, { clients = false, suppliers = false, internalParties = false, enabled = true } = {}) {
  const [lookups, setLookups] = useState({ clients: [], suppliers: [], internalParties: [] });

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const wanted = [
      ["clients", clients, data.api.clients],
      ["suppliers", suppliers, data.api.suppliers],
      ["internalParties", internalParties, data.api.internalParties]
    ].filter(([, isWanted]) => isWanted);

    Promise.all(
      wanted.map(([, , url]) =>
        fetch(url, { signal: controller.signal })
          .then((response) => (response.ok ? response.json() : []))
          .catch(() => [])
      )
    ).then((results) => {
      if (controller.signal.aborted) return;
      setLookups((current) => {
        const next = { ...current };
        wanted.forEach(([key], index) => {
          next[key] = results[index];
        });
        return next;
      });
    });

    return () => controller.abort();
  }, [data.api.clients, data.api.suppliers, data.api.internalParties, clients, suppliers, internalParties, enabled]);

  const setInternalParties = useCallback(
    (updater) =>
      setLookups((current) => ({
        ...current,
        internalParties: typeof updater === "function" ? updater(current.internalParties) : updater
      })),
    []
  );
  const setClients = useCallback(
    (updater) =>
      setLookups((current) => ({
        ...current,
        clients: typeof updater === "function" ? updater(current.clients) : updater
      })),
    []
  );
  const setSuppliers = useCallback(
    (updater) =>
      setLookups((current) => ({
        ...current,
        suppliers: typeof updater === "function" ? updater(current.suppliers) : updater
      })),
    []
  );

  return { ...lookups, setInternalParties, setClients, setSuppliers };
}

function internalPartyLabel(party) {
  return party.kind_label ? `${party.name} (${party.kind_label})` : party.name;
}

// Request-body fragment for a picked internal party: an existing one is sent by
// id, one created inline in the picker is sent by name + kind and created by
// the server when the record itself saves.
function internalPartyPayload(value, parties, { idKey, nameKey, kindKey }) {
  const selected = parties.find((party) => String(party.id) === String(value));
  if (!selected) return {};
  return selected.__pending ? { [nameKey]: selected.name, [kindKey]: selected.kind } : { [idKey]: selected.id };
}

function InternalPartyPicker({ label, required = false, value, onChange, parties, setParties, disabled = false }) {

  function createParty(name) {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Enter a name before creating it.");
    }
    const existing = parties.find(
      (party) => party.kind === "employee" && party.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (existing) return existing;
    // Only employees are entered; departments are no longer created.
    const pending = {
      id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: trimmed,
      kind: "employee",
      kind_label: "Employee",
      __pending: true
    };
    // Held locally until the record itself saves, same as a new Client in
    // CreateDeliveryPage.
    setParties((current) => [...current, pending]);
    return pending;
  }

  return (
    <div className="grid gap-2">
      <SearchableCreatableSelect
        label={label}
        required={required}
        value={value}
        onChange={onChange}
        options={parties}
        getOptionLabel={internalPartyLabel}
        onCreate={createParty}
        placeholder="Search or create an employee"
        disabled={disabled}
      />
    </div>
  );
}

// "Reserved for" type + the matching record dropdown. Changing the type clears
// the picked record, since an id only makes sense within one list.
// Request-body fragment for a supplier picked (or created inline) in a picker:
// an existing one is sent by id, a new one by name and created by the server when
// the record itself saves.
function supplierPayload(value, suppliers, idKey, nameKey) {
  if (!value) return {};
  const selected = suppliers.find((supplier) => String(supplier.id) === String(value));
  if (!selected) return {};
  return selected.__pending ? { [nameKey]: selected.name } : { [idKey]: selected.id };
}

// A client/supplier created in a picker is held locally (not saved to the
// server) until the record itself saves, same as a new Client on
// CreateDeliveryPage.
function pendingNamedPartyCreator(list, setList) {
  return (name) => {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Enter a name before creating it.");
    }
    const existing = list.find((party) => party.name.trim().toLowerCase() === trimmed.toLowerCase());
    if (existing) return existing;
    const pending = {
      id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: trimmed,
      __pending: true
    };
    setList((current) => [...current, pending].sort((a, b) => a.name.localeCompare(b.name)));
    return pending;
  };
}

function ReservedForPicker({ type, onTypeChange, value, onValueChange, clients, suppliers, internalParties, setInternalParties, setClients, setSuppliers, typeOptions = RESERVED_FOR_TYPE_OPTIONS }) {
  return (
    <>
      <Field label="Reserved For Type" required>
        <SelectInput
          value={type}
          onChange={(nextType) => {
            onTypeChange(nextType);
            onValueChange("");
          }}
          options={typeOptions}
          placeholder="Select type"
        />
      </Field>
      {type === "client" ? (
        <SearchableCreatableSelect
          label="Client"
          required
          value={value}
          onChange={onValueChange}
          options={clients}
          onCreate={setClients ? pendingNamedPartyCreator(clients, setClients) : undefined}
          placeholder="Search or create client..."
        />
      ) : null}
      {type === "supplier" ? (
        <SearchableCreatableSelect
          label="Supplier"
          required
          value={value}
          onChange={onValueChange}
          options={suppliers}
          onCreate={setSuppliers ? pendingNamedPartyCreator(suppliers, setSuppliers) : undefined}
          placeholder="Search or create supplier..."
        />
      ) : null}
      {type === "internal" ? (
        <InternalPartyPicker
          label="Employee"
          required
          value={value}
          onChange={onValueChange}
          parties={internalParties}
          setParties={setInternalParties}
        />
      ) : null}
    </>
  );
}

function reservedForPayload(type, value, lookups) {
  if (type === "internal") {
    return {
      reserved_for_type: "internal",
      ...internalPartyPayload(value, lookups.internalParties, {
        idKey: "reserved_for_internal",
        nameKey: "internal_name_input",
        kindKey: "internal_kind_input"
      })
    };
  }
  if (!value) return { reserved_for_type: type };
  const list = type === "client" ? lookups.clients : lookups.suppliers;
  const selected = list.find((party) => String(party.id) === String(value));
  if (selected?.__pending) {
    return { reserved_for_type: type, [type === "client" ? "client_name_input" : "supplier_name_input"]: selected.name };
  }
  return { reserved_for_type: type, [type === "client" ? "reserved_for_client" : "reserved_for_supplier"]: Number(value) };
}

// Where a repair's unit came from. Label only: it does not change which units
// can be picked. Changing the source clears the matching picker.
function RepairSourcePicker({ source, onSourceChange, clientValue, onClientChange, internalValue, onInternalChange, lookups }) {
  return (
    <>
      <Field label="Source" required>
        <SelectInput
          value={source}
          onChange={(nextSource) => {
            onSourceChange(nextSource);
            onClientChange("");
            onInternalChange("");
          }}
          options={REPAIR_SOURCE_OPTIONS}
          placeholder="Select source"
        />
      </Field>
      {source === "client_return" || source === "client_item" ? (
        <SearchableCreatableSelect
          label="Client"
          required
          value={clientValue}
          onChange={onClientChange}
          options={lookups.clients}
          onCreate={pendingNamedPartyCreator(lookups.clients, lookups.setClients)}
          placeholder="Search or create client..."
        />
      ) : null}
      {source === "client_item" ? (
        <p className="-mt-2 text-xs text-zinc-500">
          For an item the client owns that was never entered here (for example sold before the system was used). It is
          added to your stock in Repair and removed from it when it goes back to the client. It can only go back to the client.
        </p>
      ) : null}
      {source === "internal_party" ? (
        <InternalPartyPicker
          label="Employee"
          required
          value={internalValue}
          onChange={onInternalChange}
          parties={lookups.internalParties}
          setParties={lookups.setInternalParties}
        />
      ) : null}
    </>
  );
}

function repairSourcePayload(source, clientValue, internalValue, internalParties, clients = []) {
  if (source === "client_return" || source === "client_item") {
    const client = clients.find((candidate) => String(candidate.id) === String(clientValue));
    if (client?.__pending) return { source, source_client_name_input: client.name };
    return { source, ...(clientValue ? { source_client: Number(clientValue) } : {}) };
  }
  if (source === "internal_party") {
    return {
      source,
      ...internalPartyPayload(internalValue, internalParties, {
        idKey: "source_internal",
        nameKey: "source_internal_name_input",
        kindKey: "source_internal_kind_input"
      })
    };
  }
  return { source };
}

function repairVendorParty(record) {
  return record?.vendor ? { type: "supplier", id: record.vendor, name: record.vendor_name } : null;
}

function reservedForSummary(type, value, lookups) {
  const list =
    type === "client" ? lookups.clients : type === "supplier" ? lookups.suppliers : lookups.internalParties;
  const selected = list.find((party) => String(party.id) === String(value));
  if (!selected) return "";
  return type === "internal" ? internalPartyLabel(selected) : selected.name;
}

// Clickable references. EntityLink is the one link style for a product, unit,
// supplier, client or record shown inside a table or detail row; with no id
// (nothing to open) it falls back to plain text. ClickableRow is the one
// pattern for a list row that opens a detail page: the record number inside is
// a real link (middle-click / open in new tab work), the whole row also
// navigates on click, Enter and middle-click, and clicks on a link, button or
// field inside the row (or while selecting text) are left alone so nothing
// navigates twice.
const ROW_INTERACTIVE_SELECTOR = "a, button, input, select, textarea, label, summary, [role='button'], [role='link']";

function productHref(productId) {
  return productId ? `/inventory/products/${productId}/` : null;
}

function EntityLink({ href, children, className = "" }) {
  if (!href) return <>{children}</>;
  return (
    <a href={href} className={`font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)] ${className}`}>
      {children}
    </a>
  );
}

// The link back from a reservation, receiving or delivery to its client
// request(s); nothing when it has none or the user cannot view requests.
function ClientRequestLinksRow({ requests }) {
  if (!requests?.length) return null;
  return (
    <DetailRow
      label={requests.length === 1 ? "Client Request" : "Client Requests"}
      value={
        <span className="flex flex-wrap gap-x-3 gap-y-1">
          {requests.map((request) => (
            <EntityLink key={request.id} href={`/operations/client-requests/${request.id}/`}>
              {request.request_number}
            </EntityLink>
          ))}
        </span>
      }
    />
  );
}

function RecordNumberLink({ href, children }) {
  return (
    <a href={href} className="font-mono text-xs font-bold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
      {children}
    </a>
  );
}

function ClickableRow({ as: Tag = "tr", href, className = "", children, ...rest }) {
  if (!href) {
    return (
      <Tag className={className} {...rest}>
        {children}
      </Tag>
    );
  }
  const open = (event) => {
    if (event.metaKey || event.ctrlKey || event.button === 1) window.open(href, "_blank", "noopener");
    else window.location.assign(href);
  };
  const insideControl = (event) => {
    const control = event.target.closest?.(ROW_INTERACTIVE_SELECTOR);
    return Boolean(control && event.currentTarget.contains(control));
  };
  return (
    <Tag
      {...rest}
      tabIndex={0}
      className={`cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--bim-orange-focus)] ${className}`}
      onClick={(event) => {
        if (event.defaultPrevented || insideControl(event)) return;
        if (window.getSelection?.().toString()) return;
        open(event);
      }}
      onAuxClick={(event) => {
        if (event.button !== 1 || event.defaultPrevented || insideControl(event)) return;
        event.preventDefault();
        open(event);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.target !== event.currentTarget) return;
        event.preventDefault();
        open(event);
      }}
    >
      {children}
    </Tag>
  );
}

function partyHref(party) {
  if (!party?.id) return null;
  if (party.type === "client") return `/clients/${party.id}/`;
  if (party.type === "supplier") return `/suppliers/${party.id}/`;
  return null;
}

function partyTypeLabel(party) {
  if (party.type === "internal") return party.kind_label || "Internal";
  return party.type === "supplier" ? "Supplier" : "Client";
}

// Clients and suppliers link to their page; employees have no page, so they
// show as plain text with an Employee tag (older department rows keep theirs).
function PartyLink({ party, fallback = "-" }) {
  if (!party?.name) return fallback;
  const href = partyHref(party);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {href ? (
        <a href={href} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
          {party.name}
        </a>
      ) : (
        <span>{party.name}</span>
      )}
      <span className="rounded border border-nexus-line px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
        {partyTypeLabel(party)}
      </span>
    </span>
  );
}

// The Group picker of the product forms: pick a group, or type a new name to
// create it together with the product (nothing is saved until the product is).
// A new group's Low Stock Alert starts at this product's own level.
function ProductGroupField({ value, onChange, groups, selectedGroup, loading, onCreate, alertValue, onAlertChange, productAlert }) {
  const existing = selectedGroup && !selectedGroup.__pending ? selectedGroup : null;
  return (
    <>
      <SearchableCreatableSelect
        label="Group"
        value={value}
        onChange={onChange}
        options={groups}
        getOptionLabel={(item) => item.name}
        onCreate={onCreate}
        placeholder={onCreate ? "Search or create group (optional)..." : "Search group (optional)..."}
        helperText="Interchangeable products in one group share a merged stock count and one Low Stock Alert."
        loading={loading}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          className="-mt-3 justify-self-start text-xs font-semibold text-[var(--bim-orange-text)] hover:text-white"
        >
          Remove from group
        </button>
      ) : null}
      {selectedGroup?.__pending ? (
        <Field label="Group Low Stock Alert">
          <TextInput
            value={alertValue}
            onChange={onAlertChange}
            placeholder={productAlert ? `Starts at ${productAlert}, this product's own alert` : "Optional"}
          />
        </Field>
      ) : null}
      {existing ? (
        <p className="-mt-3 text-xs text-zinc-500">
          This group's Low Stock Alert is {existing.low_stock_alert}. It applies to every product in the group.
        </p>
      ) : null}
    </>
  );
}

// Inventory > Groups: interchangeable products counted and alerted on as one.
// Groups are created from a product's Group field; here they are renamed, given
// a Low Stock Alert, deactivated, and their members and merged stock are shown.
function InventoryGroupsPage({ data }) {
  const canEdit = Boolean(data.permissions?.canEditProductGroup);
  const [groups, setGroups] = useState([]);
  const [query, setQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  // ?open=<id> (from a product page or search) opens that group.
  const [openIds, setOpenIds] = useState(() => {
    const id = Number(new URLSearchParams(window.location.search).get("open"));
    return new Set(id ? [id] : []);
  });

  useEffect(() => {
    const controller = new AbortController();

    async function loadGroups() {
      setError("");
      try {
        const response = await fetch(`${data.api.productGroups}?all=1`, { signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          throw new Error("Viewing product groups requires group access.");
        }
        if (!response.ok) throw new Error("Could not load product groups.");
        setGroups(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") setError(loadError.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadGroups();
    return () => controller.abort();
  }, [data.api.productGroups, reloadKey]);

  const needle = query.trim().toLowerCase();
  const visibleGroups = groups.filter(
    (group) =>
      (showInactive || group.isactive) &&
      (!needle ||
        group.name.toLowerCase().includes(needle) ||
        group.members.some(
          (member) => member.display_name.toLowerCase().includes(needle) || member.sku.toLowerCase().includes(needle)
        ))
  );
  const inactiveCount = groups.filter((group) => !group.isactive).length;

  function toggleOpen(groupId) {
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.inventory} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to Inventory
          </a>
          <h1 className="bim-page-title">Product Groups</h1>
          <p className="bim-page-description">
            Interchangeable products share one merged stock count and one Low Stock Alert. Units and records stay on the real product.
          </p>
        </div>
      </header>

      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search groups by name or member product..."
          />
          {inactiveCount ? (
            <label className="inline-flex items-center gap-2 text-sm text-zinc-400">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(event) => setShowInactive(event.target.checked)}
                className="h-4 w-4 rounded border-nexus-line bg-black"
              />
              Show inactive ({inactiveCount})
            </label>
          ) : null}
          <span className="text-xs text-zinc-500">{groups.filter((group) => group.isactive).length} active</span>
        </div>
      </section>

      <div className="mt-4 space-y-3">
        {loading ? (
          <p className="rounded-lg border border-nexus-line bg-nexus-panel px-4 py-6 text-sm text-zinc-500">Loading groups...</p>
        ) : error ? (
          <p className="rounded-lg border border-nexus-line bg-nexus-panel px-4 py-6 text-sm text-[var(--tone-red-text)]">{error}</p>
        ) : visibleGroups.length ? (
          visibleGroups.map((group) => (
            <ProductGroupCard
              key={group.id}
              data={data}
              group={group}
              open={openIds.has(group.id)}
              onToggle={() => toggleOpen(group.id)}
              canEdit={canEdit}
              onChanged={() => setReloadKey((current) => current + 1)}
            />
          ))
        ) : (
          <EmptyState
            className="rounded-lg border border-nexus-line bg-nexus-panel"
            title={groups.length ? "No group matches this search." : "No product groups yet."}
            description={
              groups.length
                ? "Try another name or product."
                : "Open a product, choose Edit Product, and use its Group field to create a group."
            }
          />
        )}
      </div>
    </Shell>
  );
}

function ProductGroupCard({ data, group, open, onToggle, canEdit, onChanged }) {
  const { showSuccess, showError } = useToast();
  const [name, setName] = useState(group.name);
  const [alertLevel, setAlertLevel] = useState(String(group.low_stock_alert));
  const [saving, setSaving] = useState(false);
  const [showEmpty, setShowEmpty] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  useEffect(() => {
    setName(group.name);
    setAlertLevel(String(group.low_stock_alert));
  }, [group.name, group.low_stock_alert]);

  const stock = group.stock;
  const members = group.members || [];
  const emptyMembers = members.filter((member) => member.total_units === 0);
  const shownMembers = showEmpty ? members : members.filter((member) => member.total_units > 0);
  const changed = name.trim() !== group.name || alertLevel.trim() !== String(group.low_stock_alert);

  async function save(body, message) {
    setSaving(true);
    try {
      const response = await fetch(`${data.api.productGroups}${group.id}/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save the group.");
      }
      showSuccess(message);
      setHistoryKey((current) => current + 1);
      onChanged();
    } catch (saveError) {
      showError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  function saveDetails() {
    const level = alertLevel.trim();
    if (!name.trim()) {
      showError("Group name is required.");
      return;
    }
    if (!/^\d+$/.test(level)) {
      showError("Low Stock Alert must be a whole number, 0 or more.");
      return;
    }
    save({ name: name.trim(), low_stock_alert: Number(level) }, "Group saved.");
  }

  function deactivate() {
    const count = members.length;
    const confirmed = window.confirm(
      `Deactivate ${group.name}? ${count ? `Its ${count} ${count === 1 ? "product leaves" : "products leave"} the group and ${count === 1 ? "goes" : "go"} back to ${count === 1 ? "its" : "their"} own Low Stock Alert. ` : ""}Units and records are not affected.`
    );
    if (confirmed) save({ isactive: false }, "Group deactivated.");
  }

  return (
    <article className={`overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel ${group.isactive ? "" : "opacity-75"}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-4 text-left hover:bg-nexus-panel2"
      >
        <ChevronRight className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-zinc-800 text-[var(--bim-orange-text)]">
          <Icon name={workflowMeta.product_groups.icon} className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-white">{group.name}</span>
          <span className="mt-1 block truncate text-xs text-zinc-500">
            {group.isactive
              ? `${members.length} ${members.length === 1 ? "product" : "products"} - Low Stock Alert ${group.low_stock_alert}`
              : "Deactivated"}
          </span>
        </span>
        {stock ? (
          <span className="hidden shrink-0 text-right text-xs text-zinc-400 sm:block">
            <span className="block text-sm font-semibold text-white">{stock.available_units} available</span>
            {stock.total_units} in stock
          </span>
        ) : null}
        <ProductStatus product={{ isactive: group.isactive, is_low_stock: group.is_low_stock, is_out_of_stock: group.is_out_of_stock }} />
      </button>

      {open ? (
        <div className="space-y-5 border-t border-nexus-line p-4">
          {group.isactive ? (
            <>
              <div>
                <h3 className="bim-label">Members</h3>
                {shownMembers.length ? (
                  <ul className="mt-2 divide-y divide-nexus-line rounded-md border border-nexus-line">
                    {shownMembers.map((member) => (
                      <li key={member.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                        <span className="min-w-0">
                          <a href={`/inventory/products/${member.id}/`} className="font-semibold text-white hover:text-[var(--bim-orange-hover)]">
                            {member.display_name}
                          </a>
                          <span className="ml-2 font-mono text-xs text-zinc-500">{member.sku}</span>
                        </span>
                        <span className="text-xs text-zinc-400">
                          {member.available_units} available - {member.reserved_units} reserved - {member.total_units} in stock
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-zinc-500">{members.length ? "No member has stock." : "No products in this group."}</p>
                )}
                {emptyMembers.length ? (
                  <button
                    type="button"
                    onClick={() => setShowEmpty((current) => !current)}
                    className="mt-2 text-xs font-semibold text-[var(--bim-orange-text)] hover:text-white"
                  >
                    {showEmpty ? "Hide empty" : `Show empty (${emptyMembers.length})`}
                  </button>
                ) : null}
              </div>

              {canEdit ? (
                <div>
                  <h3 className="bim-label">Group details</h3>
                  <div className="mt-2 grid gap-4 md:grid-cols-2">
                    <Field label="Group Name">
                      <TextInput value={name} onChange={setName} placeholder="Group name" />
                    </Field>
                    <Field label="Low Stock Alert">
                      <TextInput value={alertLevel} onChange={setAlertLevel} placeholder="0 turns the alert off" />
                    </Field>
                  </div>
                  <p className="mt-2 text-xs text-zinc-500">
                    The group is low on stock when its merged available count is at or below this number. Members' own alerts are ignored.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <Button type="button" variant="primary" loading={saving} disabled={!changed || saving} onClick={saveDetails}>
                      <Save className="h-4 w-4" />
                      Save Group
                    </Button>
                    <Button type="button" variant="outline" disabled={saving} onClick={deactivate}>
                      Deactivate
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          ) : canEdit ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-zinc-400">This group is deactivated and has no members. Reactivate it to use it again.</p>
              <Button type="button" variant="outline" loading={saving} onClick={() => save({ isactive: true }, "Group reactivated.")}>
                Reactivate
              </Button>
            </div>
          ) : null}

          <RecordHistory data={data} type="product_group" id={group.id} refreshKey={historyKey} />
        </div>
      ) : null}
    </article>
  );
}

function SearchableCreatableSelect({
  label,
  required = false,
  value,
  onChange,
  options,
  getOptionLabel = (option) => option.name,
  getOptionValue = (option) => option.id,
  renderOptionMeta,
  onCreate,
  placeholder,
  helperText,
  loading = false,
  disabled = false
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const selected = options.find((option) => String(getOptionValue(option)) === String(value));
  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();
  const filteredOptions = normalizedQuery
    ? options.filter((option) => getOptionLabel(option).toLowerCase().includes(normalizedQuery))
    : options;
  const visibleOptions = filteredOptions.slice(0, 8);
  const hasExactMatch = options.some((option) => getOptionLabel(option).trim().toLowerCase() === normalizedQuery);
  const canCreate = Boolean(onCreate && trimmedQuery && !hasExactMatch && !creating && !disabled);

  function selectOption(option) {
    onChange(String(getOptionValue(option)));
    setQuery("");
    setOpen(false);
    setCreateError("");
  }

  async function createOption() {
    if (!canCreate) return;

    setCreating(true);
    setCreateError("");
    try {
      const created = await onCreate(trimmedQuery);
      selectOption(created);
    } catch (error) {
      setCreateError(error.message || "Could not create lookup value.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="relative">
      <label className="block">
        <span className="text-sm font-semibold text-white">
          {label}
          {required ? <span className="text-[var(--bim-orange-text)]">*</span> : null}
        </span>
        <span className="relative mt-2 block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-600" />
          <input
            disabled={disabled}
            value={open ? query : selected ? getOptionLabel(selected) : ""}
            onFocus={() => {
              if (disabled) return;
              setOpen(true);
              setQuery("");
            }}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
              setCreateError("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && canCreate) {
                event.preventDefault();
                createOption();
              }
              if (event.key === "Escape") {
                setOpen(false);
                setQuery("");
              }
            }}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            placeholder={loading ? "Loading..." : placeholder}
            className="h-10 w-full rounded-md border border-nexus-line bg-black py-2 pl-9 pr-3 text-sm text-zinc-200 outline-none placeholder:text-zinc-600 disabled:bg-zinc-800/80 disabled:text-zinc-500"
          />
        </span>
      </label>
      {helperText ? <p className="mt-2 text-xs text-zinc-400">{helperText}</p> : null}
      {createError ? <p className="mt-2 text-xs font-semibold text-[var(--tone-red-text)]">{createError}</p> : null}
      {open && !disabled ? (
        <div className="absolute z-30 mt-2 max-h-72 w-full overflow-auto rounded-md border border-nexus-line bg-nexus-panel p-1 shadow-panel">
          {loading ? <div className="px-3 py-2 text-sm text-zinc-400">Loading...</div> : null}
          {!loading && visibleOptions.length ? (
            visibleOptions.map((option) => (
              <button
                key={getOptionValue(option)}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectOption(option)}
                className="flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm text-zinc-200 hover:bg-nexus-panel2"
              >
                {renderOptionMeta ? (
                  // The name wraps, with its detail on the line below, so neither is cut off.
                  <span className="min-w-0">
                    <span className="block break-words">{getOptionLabel(option)}</span>
                    <span className="block">{renderOptionMeta(option)}</span>
                  </span>
                ) : (
                  <span className="min-w-0 truncate">{getOptionLabel(option)}</span>
                )}
                {String(getOptionValue(option)) === String(value) ? <span className="text-xs text-[var(--bim-orange-text)]">Selected</span> : null}
              </button>
            ))
          ) : null}
          {!loading && !visibleOptions.length ? (
            <div className="px-3 py-2 text-sm text-zinc-400">No matches found.</div>
          ) : null}
          {!loading && canCreate ? (
            <button
              type="button"
              disabled={creating}
              onMouseDown={(event) => event.preventDefault()}
              onClick={createOption}
              className="mt-1 flex w-full items-center gap-2 rounded border border-dashed border-nexus-line px-3 py-2 text-left text-sm font-semibold text-[var(--bim-orange-text)] hover:border-[var(--bim-orange-focus)] hover:bg-nexus-panel disabled:text-zinc-600"
            >
              <Plus className="h-4 w-4" />
              {creating ? "Creating..." : `Create "${trimmedQuery}"`}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function AddProductPreview({
  form,
  selectedCategory,
  selectedBrand,
  selectedGroup,
  skuPreview,
  requiredDone,
  requiredTotal,
  requiredProgress,
  imagePreviewUrl
}) {
  const missing = [
    ["Product Name", form.descript],
    ["Category", selectedCategory?.name],
    ["Brand", selectedBrand?.brandname],
    ["Model", form.modelName]
  ];
  const optionalFields = [
    ["Barcode", form.barcode],
    ["Group", selectedGroup?.name],
    ["Low Stock Alert", form.reorderStockLevel],
    ["Product Image", form.imageFile]
  ];

  return (
    <aside className="space-y-4 xl:sticky xl:top-5 xl:h-fit">
      <section className="rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="border-b border-nexus-line px-4 py-4">
        <h2 className="bim-section-title">Live Preview</h2>
      </div>
      <div className="space-y-5 p-4">
        <div className="flex gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-zinc-800 text-zinc-500">
            {imagePreviewUrl ? (
              <img src={imagePreviewUrl} alt="Product preview" className="h-full w-full object-contain" />
            ) : (
              <Package className="h-5 w-5" />
            )}
          </span>
          <div>
            <h3 className="font-bold italic text-zinc-400">{form.descript || "Product Name"}</h3>
            <p className="text-sm text-zinc-500">-</p>
          </div>
        </div>

        <div className="rounded-lg border border-nexus-line bg-nexus-panel2 p-3">
          <p className="text-xs font-semibold text-zinc-400">SKU</p>
          <p className="mt-2 text-sm italic text-zinc-500">
            {skuPreview === "auto-generate" ? "Full Category, Brand & Model" : skuPreview}
          </p>
          <p className="mt-2 text-xs text-zinc-600">Auto-generated from Category + Brand + Model.</p>
        </div>

        <dl className="space-y-3 text-sm">
          <DetailRow label="Category" value={selectedCategory?.name || "-"} />
          <DetailRow label="Brand" value={selectedBrand?.brandname || "-"} />
          <DetailRow label="Model" value={form.modelName || "-"} />
          <DetailRow label="Group" value={selectedGroup?.name || "-"} />
          <DetailRow label="Tracking Method" value="Serial Number Tracking" strong />
        </dl>

        <div className="border-t border-nexus-line pt-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-zinc-400">Required fields</span>
            <span className="font-bold text-[var(--bim-orange-text)]">{requiredProgress}%</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-zinc-800">
            <div className="h-1.5 rounded-full bg-nexus-orange" style={{ width: `${requiredProgress}%` }} />
          </div>
        </div>

        <div className="space-y-2 border-t border-nexus-line pt-4">
          <h3 className="bim-label">Required</h3>
          {missing.map(([label, done]) => (
            <p key={label} className={`flex items-center gap-1.5 text-sm ${done ? "text-zinc-300" : "text-zinc-600"}`}>
              {done ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Circle className="h-3.5 w-3.5 shrink-0" />}
              {label}
            </p>
          ))}
        </div>
        <div className="space-y-2 border-t border-nexus-line pt-4">
          <h3 className="bim-label">Optional</h3>
          {optionalFields.map(([label, done]) => (
            <p key={label} className={`flex items-center gap-1.5 text-sm ${done ? "text-zinc-300" : "text-zinc-600"}`}>
              {done ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Circle className="h-3.5 w-3.5 shrink-0" />}
              {label}
            </p>
          ))}
        </div>
      </div>
      </section>
    </aside>
  );
}

const API_FIELD_LABELS = {
  descript: "Product Name",
  model_name_input: "Model",
  reorder_stock_level: "Low Stock Alert",
  group_name_input: "Group",
  group_low_stock_alert_input: "Group Low Stock Alert"
};

function humanizeFieldName(field) {
  if (API_FIELD_LABELS[field]) {
    return API_FIELD_LABELS[field];
  }
  return field
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function firstApiError(details) {
  if (typeof details === "string") {
    return details;
  }
  if (Array.isArray(details)) {
    return details[0] || "";
  }
  if (!details || typeof details !== "object") {
    return "";
  }
  const firstKey = Object.keys(details)[0];
  if (!firstKey) {
    return "";
  }
  const firstValue = details[firstKey];
  const message = Array.isArray(firstValue) ? firstValue[0] : typeof firstValue === "string" ? firstValue : "";
  if (!message) {
    return "";
  }
  if (firstKey === "non_field_errors" || firstKey === "detail" || /^\d+$/.test(firstKey)) {
    return message;
  }
  if (/^this field /i.test(message)) {
    return `${humanizeFieldName(firstKey)} ${message.replace(/^this field /i, "")}`;
  }
  return message;
}

// Give the success toast its full 1s display window before a full-page
// navigation unmounts it -- otherwise it's shown and torn down early.
const SUCCESS_NAVIGATE_DELAY_MS = 1000;

function navigateAfterDelay(path) {
  setTimeout(() => window.location.assign(path), SUCCESS_NAVIGATE_DELAY_MS);
}

// Blocks all page interaction (Save button, Cancel link, sidebar nav,
// topbar search, everything) from the moment a save starts until the
// post-success navigation actually fires. Callers must keep their `saving`
// state true all the way through navigateAfterDelay's timeout on the
// success path -- only clear it early on a caught error -- otherwise this
// overlay disappears before the redirect happens and the page is briefly
// interactive again, reopening the double-submit window this exists to close.
function SavingOverlay({ active, message = "Saving..." }) {
  if (!active) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[55] flex items-center justify-center bg-black/50 backdrop-blur-[1px]"
    >
      <div className="flex items-center gap-3 rounded-lg border border-nexus-line bg-nexus-panel px-5 py-3 text-sm font-semibold text-zinc-200 shadow-2xl">
        <RefreshCw className="h-4 w-4 animate-spin text-[var(--bim-orange-text)]" aria-hidden="true" />
        {message}
      </div>
    </div>
  );
}

function DetailRow({ label, value, highlight = false, strong = false }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3 text-sm">
      <dt className="text-zinc-500">{label}</dt>
      <dd className={`${highlight ? "text-nexus-green" : strong ? "text-white" : "text-zinc-300"} font-semibold`}>
        {value}
      </dd>
    </div>
  );
}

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

// What someone has to act on, from every module the user can see (built by
// apps/core/dashboard.py from each module's provider). Red rows come first;
// with nothing to do it says so instead of disappearing.
function NeedsAttention({ items, moreHref, moreLabel }) {
  return (
    <section className="mb-5 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Needs attention">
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

// One card per module the user can see. Each module's backend provider decides
// its numbers (apps/stock/dashboard.py, ...), so a new module shows up here
// without a frontend change.
function ModuleSummaryCards({ sections }) {
  if (!sections.length) return null;

  const statTone = (tone) =>
    tone === "danger" ? "text-[var(--tone-red-text)]" : tone === "warning" ? "text-[var(--bim-orange-text)]" : "text-white";

  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Modules">
      {sections.map((section) => (
        <article key={section.key} className="flex min-w-0 flex-col rounded-lg border border-nexus-line bg-nexus-panel p-4">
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

function KpiGrid({ items }) {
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

const RECENT_ACTIVITY_PAGE_SIZE = 8;
// Scroll-near-bottom threshold, in pixels, that triggers fetching the next
// (older) page -- see RecentActivity's onScroll handler below.
const RECENT_ACTIVITY_SCROLL_THRESHOLD = 120;
// Workflow types shown in the type filter, matching recent_stock_activity()'s
// "type" values (apps/stock/selectors.py) -- "All" is added at render time.
const RECENT_ACTIVITY_TYPES = [
  "Receiving",
  "Delivery",
  "Reservation",
  "Assignment",
  "Repair",
  "Client Return",
  "Removal"
];

function RecentActivity({ items, endpoint }) {
  const [rows, setRows] = useState(items);
  const [hasMore, setHasMore] = useState(items.length >= RECENT_ACTIVITY_PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);
  const [typeFilter, setTypeFilter] = useState("All");
  const loadingRef = useRef(false);

  useEffect(() => {
    setRows(items);
    setHasMore(items.length >= RECENT_ACTIVITY_PAGE_SIZE);
  }, [items]);

  const loadMore = useCallback(async () => {
    if (!endpoint || loadingRef.current || !hasMore) return;
    loadingRef.current = true;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        offset: String(rows.length),
        limit: String(RECENT_ACTIVITY_PAGE_SIZE)
      });
      const response = await fetch(`${endpoint}?${params.toString()}`, {
        headers: { Accept: "application/json" }
      });
      if (!response.ok) {
        setHasMore(false);
        return;
      }
      const data = await response.json();
      setRows((current) => [...current, ...(data.results || [])]);
      setHasMore(Boolean(data.hasMore));
    } catch {
      setHasMore(false);
    } finally {
      loadingRef.current = false;
      setLoadingMore(false);
    }
  }, [endpoint, hasMore, rows.length]);

  function handleScroll(event) {
    const el = event.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < RECENT_ACTIVITY_SCROLL_THRESHOLD) {
      loadMore();
    }
  }

  // Client-side filter over whatever pages have been fetched so far -- no
  // per-filter-change API call, per the feature's own scoping. Since a
  // filtered view can be shorter than the scrollable area (and so never
  // fire the onScroll handler above), the explicit "Load more" button below
  // is the fallback way to keep fetching older rows regardless of filter.
  const visibleRows = typeFilter === "All" ? rows : rows.filter((item) => item.type === typeFilter);

  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h2 className="bim-section-title">Recent Activity</h2>
        <select
          aria-label="Filter Recent Activity by workflow type"
          className="h-9 rounded-md border border-nexus-line bg-nexus-panel2 px-3 text-xs font-semibold text-zinc-300 outline-none"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
        >
          <option value="All">All types</option>
          {RECENT_ACTIVITY_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
      </div>
      <div className="max-h-[26rem] overflow-auto" onScroll={handleScroll}>
        <table className="min-w-full text-left text-sm">
          <thead className="sticky top-0 z-10 bg-nexus-panel2 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Reference</th>
              <th className="px-4 py-3 font-medium">Activity</th>
              <th className="px-4 py-3 font-medium">Product / Record</th>
              <th className="px-4 py-3 font-medium">Client / Supplier</th>
              <th className="px-4 py-3 font-medium">Performed by</th>
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.length ? (
              visibleRows.map((item, index) => {
                const rowClass = `border-t border-nexus-line ${item.href ? "hover:bg-nexus-panel2" : "hover:bg-nexus-panel2/60"}`;
                const content = (
                  <>
                    <td className="px-4 py-4 font-mono text-xs text-[var(--bim-orange-text)]">
                      {item.href && item.reference ? <RecordNumberLink href={item.href}>{item.reference}</RecordNumberLink> : item.reference || "-"}
                    </td>
                    <td className="px-4 py-4 font-semibold text-white">{item.type || "-"}</td>
                    <td className="px-4 py-4 text-zinc-400">{item.related || "-"}</td>
                    <td className="px-4 py-4 text-zinc-400">{item.party || "-"}</td>
                    <td className="px-4 py-4 text-zinc-400">{item.user || "-"}</td>
                    <td className="px-4 py-4 text-zinc-400">{formatDate(item.date)}</td>
                    <td className="px-4 py-4">
                      <span className="inline-flex items-center gap-2">
                        <Status status={item.status || "-"} statusClass={item.status_class} />
                        {item.href ? <ChevronRight className="h-4 w-4 text-zinc-600" /> : null}
                      </span>
                    </td>
                  </>
                );

                return (
                  <ClickableRow key={`${item.reference}-${item.type}-${index}`} href={item.href} className={rowClass}>
                    {content}
                  </ClickableRow>
                );
              })
            ) : (
              <tr className="border-t border-nexus-line">
                <td className="px-4 py-8 text-center text-sm text-zinc-500" colSpan="7">
                  {rows.length
                    ? `No ${typeFilter} activity in the rows loaded so far.`
                    : "No activity recorded yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {loadingMore ? (
          <p className="border-t border-nexus-line px-4 py-3 text-center text-xs text-zinc-500">Loading more...</p>
        ) : hasMore ? (
          <button
            type="button"
            onClick={loadMore}
            className="block w-full border-t border-nexus-line px-4 py-3 text-center text-xs font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
          >
            Load more
          </button>
        ) : rows.length > 0 ? (
          <p className="border-t border-nexus-line px-4 py-3 text-center text-xs text-zinc-600">No more activity to show.</p>
        ) : null}
      </div>
    </section>
  );
}

function Status({ status, statusClass }) {
  return <Badge status={statusClass}>{status}</Badge>;
}

function PanelHeader({ title, action, actionHref, badge }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <h2 className="bim-section-title">{title}</h2>
      {badge ? <Badge className="rounded-full bg-nexus-orange px-2 py-1 font-bold text-white">{badge}</Badge> : null}
      {action && actionHref ? (
        <a className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]" href={actionHref}>
          {action}
          <ChevronRight className="h-4 w-4" />
        </a>
      ) : action ? (
        <button className="text-xs font-semibold text-[var(--bim-orange-text)]">{action}</button>
      ) : null}
    </div>
  );
}

const SIGNATURE_ROLE_BY_TYPE = {
  receiving: "Deliverer",
  delivery: "Receiver",
  issue: "Assigned to",
  client_return: "Returned by"
};

// Digital signatures collected on a record (append-only: they can be added, never edited
// or removed). Sits directly above the record's edit history; onSaved lets the page bump
// its history reload key after a signature is saved.
function SignatureSection({ data, type, id, onSaved, defaultSignerName = "" }) {
  const canView = Boolean(data.permissions?.canViewSignature);
  const canAdd = Boolean(data.permissions?.canAddSignature);
  const { showSuccess, showError } = useToast();
  const padRef = useRef(null);
  const [signatures, setSignatures] = useState(null);
  const [collecting, setCollecting] = useState(false);
  const [image, setImage] = useState(null);
  const [signerName, setSignerName] = useState(defaultSignerName);
  const [roleLabel, setRoleLabel] = useState(SIGNATURE_ROLE_BY_TYPE[type] || "");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [reload, setReload] = useState(0);
  const loaded = signatures !== null;

  useEffect(() => {
    if (!id || !(canView || canAdd)) return undefined;
    const controller = new AbortController();
    fetch(`${data.api.signatures}?type=${type}&id=${id}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((rows) => setSignatures(Array.isArray(rows) ? rows : null))
      .catch(() => {});
    return () => controller.abort();
  }, [data.api.signatures, type, id, canView, canAdd, reload]);

  // Landing from a create page with #signature: open the pad and scroll to it (first load only).
  useEffect(() => {
    if (!canAdd || !loaded || window.location.hash !== "#signature") return;
    setCollecting(true);
    document.getElementById("signature")?.scrollIntoView({ block: "start" });
  }, [canAdd, loaded]);

  // The record may load after this section mounts, so prefill when the form opens.
  useEffect(() => {
    if (collecting && defaultSignerName) setSignerName((current) => current || defaultSignerName);
  }, [collecting, defaultSignerName]);

  if (!canView && !canAdd) return null;

  function closeForm() {
    setCollecting(false);
    setImage(null);
    setSignerName(defaultSignerName);
    setRoleLabel(SIGNATURE_ROLE_BY_TYPE[type] || "");
    setFormError("");
  }

  async function saveSignature() {
    if (!image) {
      setFormError("Draw a signature first.");
      return;
    }
    if (!signerName.trim()) {
      setFormError("Enter the signer's name.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const response = await fetch(data.api.signatures, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify({ type, id, image, signer_name: signerName.trim(), role_label: roleLabel.trim() })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save the signature.");
      }
      closeForm();
      setReload((current) => current + 1);
      onSaved?.();
      showSuccess("Signature saved.");
    } catch (saveError) {
      setFormError(saveError.message);
      showError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section id="signature" className="mt-5 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Signatures">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <h2 className="bim-section-title">Signatures</h2>
          {signatures?.length ? <Badge className="rounded-full bg-nexus-orange px-2 py-1 font-bold text-white">{formatCount(signatures.length)}</Badge> : null}
        </div>
        {canAdd && !collecting ? (
          <Button type="button" variant="secondary" onClick={() => setCollecting(true)}>
            Collect signature
          </Button>
        ) : null}
      </div>

      {collecting && canAdd ? (
        <div className="border-t border-nexus-line p-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Input label="Signer name" value={signerName} onChange={(event) => setSignerName(event.target.value)} disabled={saving} />
            <Input label="Role" value={roleLabel} onChange={(event) => setRoleLabel(event.target.value)} disabled={saving} />
          </div>
          <div className="mt-4 max-w-[600px]">
            <p className="mb-2 text-sm font-semibold text-white">Signature</p>
            <SignaturePad ref={padRef} onChange={setImage} disabled={saving} />
            <div className="mt-2 flex gap-2">
              <Button type="button" variant="ghost" disabled={saving || !image} onClick={() => padRef.current?.undo()}>
                Undo
              </Button>
              <Button type="button" variant="ghost" disabled={saving || !image} onClick={() => padRef.current?.clear()}>
                Clear
              </Button>
            </div>
          </div>
          {formError ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{formError}</p> : null}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button type="button" loading={saving} disabled={!image || saving} onClick={saveSignature}>
              <Save className="h-4 w-4" />
              Save signature
            </Button>
            <Button type="button" variant="secondary" disabled={saving} onClick={closeForm}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {signatures === null ? null : signatures.length ? (
        <ul className="divide-y divide-nexus-line border-t border-nexus-line">
          {signatures.map((signature) => (
            <li key={signature.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
              <div className="w-full max-w-[240px] shrink-0 rounded-lg border border-nexus-line bg-white p-1">
                <img src={signature.image_url} alt={`Signature of ${signature.signer_name}`} className="block h-auto w-full" />
              </div>
              <div className="min-w-0 text-sm">
                <p className="font-semibold text-white">{signature.signer_name}</p>
                {signature.role_label ? <p className="text-zinc-300">{signature.role_label}</p> : null}
                <p className="mt-1 text-xs leading-5 text-zinc-400">
                  Captured by {signature.captured_by || "-"} on{" "}
                  {new Date(signature.signed_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">No signatures collected yet.</p>
      )}
    </section>
  );
}

// Print button for a record's A4 operational note. Loads the record's signatures each time
// the preview opens so a just-collected signature is on the note; items go through
// groupGenericItems like the record pages.
function PrintNoteButton({ data, type, id, record }) {
  const [open, setOpen] = useState(false);
  const [signatures, setSignatures] = useState([]);
  const canSeeSignatures = Boolean(data.permissions?.canViewSignature || data.permissions?.canAddSignature);

  useEffect(() => {
    if (!open || !id || !canSeeSignatures) return undefined;
    const controller = new AbortController();
    fetch(`${data.api.signatures}?type=${type}&id=${id}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : []))
      .then((rows) => setSignatures(Array.isArray(rows) ? rows : []))
      .catch(() => {});
    return () => controller.abort();
  }, [open, data.api.signatures, type, id, canSeeSignatures]);

  const closePreview = useCallback(() => setOpen(false), []);

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Print
      </Button>
      <PrintPreview
        open={open}
        onClose={closePreview}
        type={type}
        record={record}
        groupedItems={open ? groupGenericItems(record?.items || []) : []}
        signatures={signatures}
      />
    </>
  );
}

// Edit history of one record (who changed which field, from what to what, when).
// Written by the backend whenever a record's details are edited; reloads when the
// page does (refreshKey) so a just-saved edit shows up straight away.
function RecordHistory({ data, type, id, refreshKey = 0 }) {
  const [changes, setChanges] = useState(null);

  useEffect(() => {
    if (!id) return undefined;
    const controller = new AbortController();
    fetch(`${data.api.recordHistory}?type=${type}&id=${id}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((rows) => setChanges(rows))
      .catch(() => {});
    return () => controller.abort();
  }, [data.api.recordHistory, type, id, refreshKey]);

  if (!changes) return null;

  const valueText = (value) => (value ? value : <span className="text-zinc-600">(empty)</span>);

  return (
    <section className="mt-5 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Edit history">
      <PanelHeader title="Edit History" badge={changes.length ? formatCount(changes.length) : null} />
      {changes.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">When</th>
                <th className="px-4 py-3 font-medium">Field</th>
                <th className="px-4 py-3 font-medium">From</th>
                <th className="px-4 py-3 font-medium">To</th>
                <th className="px-4 py-3 font-medium">By</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((change) => (
                <tr key={change.id} className="border-t border-nexus-line align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-zinc-300">
                    {new Date(change.changed_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                  </td>
                  <td className="px-4 py-3 font-semibold text-white">{change.field_label}</td>
                  <td className="whitespace-pre-wrap break-words px-4 py-3 text-zinc-400">{valueText(change.old_value)}</td>
                  <td className="whitespace-pre-wrap break-words px-4 py-3 text-zinc-200">{valueText(change.new_value)}</td>
                  <td className="px-4 py-3 text-zinc-300">{change.changed_by_name || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No edits recorded yet. Changes made to this record's details from now on are listed here.
        </p>
      )}
    </section>
  );
}

function SectionTitle({ title }) {
  return <h2 className="mb-3 bim-section-title">{title}</h2>;
}

function NotFoundPage({ data }) {
  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Page Not Found</h1>
      </header>

      <EmptyState
        className="rounded-lg border border-nexus-line bg-nexus-panel"
        icon="package-x"
        title="This page doesn't exist."
        description="The link may be out of date, or the page may have been moved."
        action={
          <a
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
          >
            Back to Command Center
          </a>
        }
      />
    </Shell>
  );
}

const appRoutes = [
  {
    match: (path) => path.startsWith("/settings"),
    render: (data) => <SettingsPage data={data} />
  },
  {
    match: (path) => /^\/suppliers\/\d+\//.test(path),
    render: (data) => <MasterDataDetailPage data={data} type="suppliers" />
  },
  {
    match: (path) => path.startsWith("/suppliers/new"),
    render: (data) => <MasterDataDetailPage data={data} type="suppliers" isNew />
  },
  {
    match: (path) => path === "/suppliers/",
    render: (data) => <MasterDataListPage data={data} type="suppliers" />
  },
  {
    match: (path) => /^\/clients\/\d+\//.test(path),
    render: (data) => <MasterDataDetailPage data={data} type="clients" />
  },
  {
    match: (path) => path.startsWith("/clients/new"),
    render: (data) => <MasterDataDetailPage data={data} type="clients" isNew />
  },
  {
    match: (path) => path === "/clients/",
    render: (data) => <MasterDataListPage data={data} type="clients" />
  },
  {
    match: (path) => path.startsWith("/assets"),
    render: (data) => <PlaceholderPage data={data} title="Assets" />
  },
  {
    match: (path) => path.startsWith("/knowledge-base"),
    render: (data) => <PlaceholderPage data={data} title="Knowledge Base" />
  },
  {
    match: (path) => /^\/operations\/client-requests\/\d+\//.test(path),
    render: (data) => <ClientRequestDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/client-requests/new"),
    render: (data) => <CreateClientRequestPage data={data} />
  },
  {
    match: (path) => path === "/operations/client-requests/",
    render: (data) => <ClientRequestsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/receiving\/\d+\//.test(path),
    render: (data) => <ReceivingRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/receiving/new"),
    render: (data) => <StockEntryPage data={data} mode="receive" />
  },
  {
    match: (path) => path === "/operations/receiving/",
    render: (data) => <ReceivingRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/deliveries\/\d+\//.test(path),
    render: (data) => <DeliveryRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/deliveries/new"),
    render: (data) => <CreateDeliveryPage data={data} />
  },
  {
    match: (path) => path === "/operations/deliveries/",
    render: (data) => <DeliveryRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/reservations\/\d+\//.test(path),
    render: (data) => <ReservationRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/reservations/new"),
    render: (data) => <CreateReservationPage data={data} />
  },
  {
    match: (path) => path === "/operations/reservations/",
    render: (data) => <ReservationRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/upgrades\/\d+\//.test(path),
    render: (data) => <ClientUpgradeRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/upgrades/new"),
    render: (data) => <CreateClientUpgradePage data={data} />
  },
  {
    match: (path) => path === "/operations/upgrades/",
    render: (data) => <ClientUpgradeRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/updaters\/\d+\/rollout\//.test(path),
    render: (data) => <UpdaterRolloutPage data={data} />
  },
  {
    match: (path) => /^\/operations\/updaters\/\d+\//.test(path),
    render: (data) => <UpdaterDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/updaters/new"),
    render: (data) => <CreateUpdaterPage data={data} />
  },
  {
    match: (path) => path === "/operations/updaters/",
    render: (data) => <UpdaterRecordsPage data={data} />
  },
  {
    match: (path) => path === "/operations/pending/",
    render: (data) => <PendingActionsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/issues\/\d+\//.test(path),
    render: (data) => <IssueRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/issues/new"),
    render: (data) => <CreateIssuePage data={data} />
  },
  {
    match: (path) => path === "/operations/issues/",
    render: (data) => <IssueRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/repairs\/\d+\//.test(path),
    render: (data) => <RepairRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/repairs/new"),
    render: (data) => <CreateRepairPage data={data} />
  },
  {
    match: (path) => path === "/operations/repairs/",
    render: (data) => <RepairRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/removals\/\d+\//.test(path),
    render: (data) => <RemovalRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/removals/new"),
    render: (data) => <CreateRemovalPage data={data} />
  },
  {
    match: (path) => path === "/operations/removals/",
    render: (data) => <RemovalRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/client-returns\/\d+\//.test(path),
    render: (data) => <ClientReturnRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/client-returns/new"),
    render: (data) => <CreateClientReturnPage data={data} />
  },
  {
    match: (path) => path === "/operations/client-returns/",
    render: (data) => <ClientReturnRecordsPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations"),
    render: (data) => <OperationsPage data={data} />
  },
  {
    match: (path) => path === "/inventory/groups/",
    render: (data) => <InventoryGroupsPage data={data} />
  },
  {
    match: (path) => path.startsWith("/inventory/products/new"),
    render: (data) => <AddProductPage data={data} />
  },
  {
    match: (path) => /^\/inventory\/products\/\d+\/edit\/?$/.test(path),
    render: (data) => <AddProductPage data={data} isNew={false} />
  },
  {
    match: (path) => /^\/inventory\/products\/\d+\//.test(path),
    render: (data) => <ProductDetailsPage data={data} />
  },
  {
    match: (path) => path.startsWith("/inventory/stock-units/new"),
    render: (data) => <StockEntryPage data={data} mode="add-unit" />
  },
  {
    match: (path) => path.startsWith("/inventory"),
    render: (data) => <InventoryPage data={data} />
  }
];

export default function AppRouter({ initialData }) {
  if (!initialData) {
    return (
      <div className="grid min-h-screen place-items-center bg-nexus-page text-white">
        BIM Nexus could not load dashboard data.
      </div>
    );
  }

  if (initialData.page?.type === "login") {
    return <LoginPage data={initialData.page} />;
  }

  if (initialData.page?.type === "password_setup") {
    return <PasswordSetupPage data={initialData.page} />;
  }

  const currentPath = initialData.currentPath || window.location.pathname;
  const route = appRoutes.find((candidate) => candidate.match(currentPath));

  if (route) {
    return route.render(initialData);
  }

  if (currentPath && currentPath !== "/") {
    return <NotFoundPage data={initialData} />;
  }

  return <CommandCenter data={initialData} />;
}
