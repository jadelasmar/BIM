import { useState } from "react";
import { clientFlags } from "../../utils/clientMarkers";
import { NOT_LOADED, searchClients } from "../../utils/clientSearch";
import { ClientMarkers } from "../common/ClientMarkers";
import { SearchableCreatableSelect } from "../common/SearchableCreatableSelect";

// A list row may not carry its own flags yet (the record's own client while the
// list loads); the page data's markers fill that in.
function flagsOf(client) {
  return client.is_closed === undefined ? clientFlags(client.id) : client;
}

// The one client dropdown: open clients by default, closed ones with "Include
// closed". warnBlacklisted is for reservations, deliveries and client requests;
// it warns and never blocks.
export function ClientPicker({ label = "Client", required = true, value, onChange, options, onCreate, disabled = false, warnBlacklisted = false, loading = options === NOT_LOADED }) {
  const [includeClosed, setIncludeClosed] = useState(false);
  const selected = options.find((client) => String(client.id) === String(value));
  const selectedFlags = selected ? flagsOf(selected) : null;

  return (
    <div>
      <SearchableCreatableSelect
        label={label}
        required={required}
        value={value}
        onChange={onChange}
        options={options}
        onCreate={onCreate}
        disabled={disabled}
        placeholder={onCreate ? "Search or create client..." : "Search client..."}
        isOptionHidden={includeClosed ? undefined : (client) => flagsOf(client).is_closed}
        loading={loading}
        search={searchClients}
        hiddenMatchesText={(count) => `${count} closed ${count === 1 ? "client matches — show it" : "clients match — show them"}`}
        onShowHidden={() => setIncludeClosed(true)}
        renderOptionMeta={(client) => <ClientMarkers client={flagsOf(client)} />}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <ClientMarkers client={selectedFlags || {}} />
        {disabled ? null : (
          <label className="ml-auto inline-flex items-center gap-2 text-xs font-semibold text-zinc-400">
            <input
              type="checkbox"
              checked={includeClosed}
              onChange={(event) => setIncludeClosed(event.target.checked)}
              className="h-4 w-4 rounded border-nexus-line bg-nexus-page"
            />
            Include closed
          </label>
        )}
      </div>
      {warnBlacklisted && selectedFlags?.is_blacklisted ? (
        <p role="alert" className="mt-2 rounded-md border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-3 py-2 text-sm font-semibold text-[var(--tone-red-text)]">
          {selected.name} is blacklisted. Check before going ahead; you can still continue.
        </p>
      ) : null}
    </div>
  );
}
