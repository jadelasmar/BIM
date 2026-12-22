import { useState } from "react";
import { RefreshCw, X } from "../../constants/icons";
import { Button } from "../../components/ui";
import { sendClientRequest } from "../../utils/clientRequests";

// The result of one sync: what changed, then the lists to review by hand.
const RESULT_LISTS = [
  ["created_names", "New clients (give them a Group)", (name) => name],
  ["renamed", "Renamed", (item) => `${item.from} → ${item.to}`],
  ["client_id_changed", "Client ID changed", (item) => `${item.name}: ${item.from} → ${item.to}`],
  ["conflicts", "Not applied (needs a look)", (text) => text],
  ["skipped", "Skipped", (text) => text],
  ["missing", "In BIM but no longer in Tasklogger", (name) => name]
];

function ResultCounts({ result }) {
  const counts = [
    ["Updated", result.updated],
    ["Created", result.created],
    ["Newly linked", result.linked],
    ["Unchanged", result.unchanged]
  ];
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2">
      {counts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-zinc-400">{label}</dt>
          <dd className="text-lg font-semibold text-zinc-100">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ResultList({ title, items, format, open }) {
  return (
    <details className="rounded-panel border border-nexus-line bg-nexus-panel2" open={open}>
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-zinc-200">
        {title} <span className="text-zinc-400">({items.length})</span>
      </summary>
      <ul className="max-h-64 overflow-y-auto border-t border-nexus-line px-3 py-2 text-sm text-zinc-300">
        {items.map((item, index) => (
          <li key={index} className="py-0.5">
            {format(item)}
          </li>
        ))}
      </ul>
    </details>
  );
}

// "Update from Tasklogger" on the Clients page: one click reads the Lebanon companies
// from Tasklogger and updates Client ID, name and status, and adds new companies.
export function TaskloggerSyncPanel({ data, onDone }) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  if (!data.permissions?.canSyncClients) {
    return null;
  }

  async function runSync() {
    setRunning(true);
    setError("");
    try {
      const summary = await sendClientRequest(
        data,
        data.api.clientTaskloggerSync,
        {},
        "Could not update from Tasklogger."
      );
      setResult(summary);
      onDone?.();
    } catch (syncError) {
      setResult(null);
      setError(syncError.message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="mb-4 rounded-panel border border-nexus-line bg-nexus-panel p-3" aria-label="Update from Tasklogger">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <p className="text-sm text-zinc-400">
          Reads the companies in Tasklogger: updates Client ID, name and status of existing clients and adds new ones.
        </p>
        <Button variant="outline" iconLeft={<RefreshCw className="h-4 w-4" />} loading={running} onClick={runSync}>
          {running ? "Updating…" : "Update from Tasklogger"}
        </Button>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-panel border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-3 py-2 text-sm text-[var(--tone-red-text)]"
        >
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="mt-3 space-y-3" aria-live="polite">
          <div className="flex items-start justify-between gap-3">
            <ResultCounts result={result} />
            <button
              type="button"
              className="rounded p-1 text-zinc-400 hover:bg-nexus-panel2 hover:text-zinc-200"
              aria-label="Close the result"
              onClick={() => setResult(null)}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {RESULT_LISTS.filter(([key]) => result[key]?.length).map(([key, title, format]) => (
            <ResultList key={key} title={title} items={result[key]} format={format} open={key === "conflicts"} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
