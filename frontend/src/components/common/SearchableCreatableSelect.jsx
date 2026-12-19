import { useState } from "react";
import { Plus, Search } from "../../constants/icons";

export function SearchableCreatableSelect({
  label,
  // For a select with no visible label (a filter): names the input for screen readers.
  ariaLabel,
  required = false,
  value,
  onChange,
  options,
  getOptionLabel = (option) => option.name,
  getOptionValue = (option) => option.id,
  renderOptionMeta,
  // Options left out of the list (still shown when selected, still counted as
  // existing so they are never offered for creation again).
  isOptionHidden,
  // Replaces the name-only matching: (options, query, isOptionHidden) =>
  // { matches, closedMatches, canCreate, emptyText }. See utils/clientSearch.js.
  search,
  hiddenMatchesText,
  onShowHidden,
  // How many matches the list shows before the visitor types more.
  maxOptions = 8,
  // A first entry that clears the choice (a filter's "All groups"); needs no onCreate.
  clearLabel,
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
  const found = search ? search(options, trimmedQuery, isOptionHidden) : null;
  const filteredOptions = found
    ? found.matches
    : options.filter((option) => !isOptionHidden?.(option) && getOptionLabel(option).toLowerCase().includes(normalizedQuery));
  const closedMatches = found?.closedMatches || 0;
  const visibleOptions = filteredOptions.slice(0, maxOptions);
  const isNew = found
    ? found.canCreate
    : Boolean(trimmedQuery) && !options.some((option) => getOptionLabel(option).trim().toLowerCase() === normalizedQuery);
  const canCreate = Boolean(onCreate && isNew && !loading && !creating && !disabled);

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
        {label ? (
          <span className="text-sm font-semibold text-white">
            {label}
            {required ? <span className="text-[var(--bim-orange-text)]">*</span> : null}
          </span>
        ) : null}
        <span className={`relative block ${label ? "mt-2" : ""}`}>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-600" />
          <input
            disabled={disabled}
            aria-label={label ? undefined : ariaLabel}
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
            className="h-10 w-full rounded-md border border-nexus-line bg-nexus-page py-2 pl-9 pr-3 text-sm text-zinc-200 outline-none placeholder:text-zinc-600 disabled:bg-zinc-800/80 disabled:text-zinc-500"
          />
        </span>
      </label>
      {helperText ? <p className="mt-2 text-xs text-zinc-400">{helperText}</p> : null}
      {createError ? <p className="mt-2 text-xs font-semibold text-[var(--tone-red-text)]">{createError}</p> : null}
      {open && !disabled ? (
        <div className="absolute z-30 mt-2 max-h-72 w-full overflow-auto rounded-md border border-nexus-line bg-nexus-panel p-1 shadow-panel">
          {loading ? <div className="px-3 py-2 text-sm text-zinc-400">Loading...</div> : null}
          {!loading && clearLabel && !trimmedQuery ? (
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange("");
                setQuery("");
                setOpen(false);
              }}
              className="flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm text-zinc-200 hover:bg-nexus-panel2"
            >
              <span className="min-w-0 truncate">{clearLabel}</span>
              {!value ? <span className="text-xs text-[var(--bim-orange-text)]">Selected</span> : null}
            </button>
          ) : null}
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
          {!loading && closedMatches ? (
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={onShowHidden}
              className="block w-full rounded px-3 py-2 text-left text-sm font-semibold text-[var(--bim-orange-text)] hover:bg-nexus-panel2"
            >
              {hiddenMatchesText(closedMatches)}
            </button>
          ) : null}
          {!loading && !visibleOptions.length && !closedMatches ? (
            <div className="px-3 py-2 text-sm text-zinc-400">{found?.emptyText || "No matches found."}</div>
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
