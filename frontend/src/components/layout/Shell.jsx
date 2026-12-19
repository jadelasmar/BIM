import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Menu, Moon, Sun, X } from "../../constants/icons";
import Icon from "../common/Icon";
import { Button } from "../ui";
import { DEFAULT_THEME_STORAGE_KEY, applyTheme, currentTheme } from "../../hooks/useTheme";
import logoPrimary from "../../assets/brand/logo-primary.svg";
import logoWhite from "../../assets/brand/logo-white.svg";
import { GlobalSearch } from "../search/GlobalSearch";

export function Shell({ data, children }) {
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
      className={`fixed inset-y-0 left-0 z-50 w-[min(82vw,248px)] overflow-y-auto border-r border-nexus-line bg-nexus-page px-4 py-5 transition-transform duration-200 lg:static lg:z-auto lg:block lg:min-h-screen lg:w-auto lg:translate-x-0 ${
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

      <p className="mt-8 px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-zinc-500">Workspace</p>
      <nav className="space-y-1" aria-label="Primary navigation">
        {data.navigation.primary.map((item) =>
          item.enabled === false || !item.href ? (
            <span
              key={item.name}
              className="flex min-h-10 items-center gap-3 rounded-[9px] px-3 text-sm font-medium text-zinc-600"
            >
              <Icon name={item.icon} className="h-4 w-4" />
              {item.name}
            </span>
          ) : (
            <a
              key={item.name}
              href={item.href}
              onClick={onClose}
              className={`group flex min-h-10 items-center gap-3 rounded-[9px] px-3 text-sm font-medium ${
                item.active
                  ? "bg-[var(--bim-orange-soft)] text-[var(--bim-orange-text)] shadow-[inset_0_0_0_1px_rgb(var(--bim-orange-focus-rgb)/40%)]"
                  : "text-zinc-400 hover:bg-nexus-panel2 hover:text-zinc-100"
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
          <p className="mt-6 px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-zinc-500">System</p>
          <nav className="space-y-1" aria-label="Secondary navigation">
            {secondaryNavigation.map((item) =>
              item.enabled && item.href ? (
                <a
                  key={item.name}
                  href={item.href}
                  onClick={onClose}
                  className={`group flex min-h-10 items-center gap-3 rounded-[9px] px-3 text-sm font-medium ${
                    item.active
                      ? "bg-[var(--bim-orange-soft)] text-[var(--bim-orange-text)] shadow-[inset_0_0_0_1px_rgb(var(--bim-orange-focus-rgb)/40%)]"
                      : "text-zinc-400 hover:bg-nexus-panel2 hover:text-zinc-100"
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
                  className="flex min-h-10 items-center gap-3 rounded-[9px] px-3 text-sm font-medium text-zinc-600"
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
    <div className="z-30 -mx-4 -mt-5 mb-5 flex flex-wrap items-center gap-3 border-b border-nexus-line bg-[color-mix(in_srgb,var(--bim-page)_85%,transparent)] px-4 py-3 text-xs sm:sticky sm:top-0 sm:backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-7 lg:px-7">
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
      <div className="absolute right-0 z-20 mt-2 w-44 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel shadow-2xl">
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
