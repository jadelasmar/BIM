import { useEffect, useState } from "react";
import { Settings } from "../../constants/icons";
import { applyTheme, currentTheme } from "../../hooks/useTheme";
import { Shell } from "../../components/layout/Shell";

export function SettingsPage({ data }) {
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

      <section className="max-w-xl rounded-panel border border-nexus-line bg-nexus-panel p-5">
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
