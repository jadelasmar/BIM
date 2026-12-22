import { useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "../../constants/icons";
import { Button } from "../../components/ui";
import { sendClientRequest } from "../../utils/clientRequests";
import { TASKLOGGER_EXPORT_BOOKMARK, parseCompaniesFile } from "../../utils/taskloggerExport";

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
  const [copied, setCopied] = useState(false);
  const fileInput = useRef(null);
  const bookmark = useRef(null);

  // React refuses javascript: links in JSX, so the bookmark's address is set on the element itself.
  useEffect(() => {
    bookmark.current?.setAttribute("href", TASKLOGGER_EXPORT_BOOKMARK);
  });

  if (!data.permissions?.canSyncClients) {
    return null;
  }

  async function copyBookmark() {
    try {
      await navigator.clipboard.writeText(TASKLOGGER_EXPORT_BOOKMARK);
      setCopied(true);
    } catch {
      setError("Could not copy. Drag the blue link to your bookmarks bar instead.");
    }
  }

  async function importFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    setRunning(true);
    setError("");
    try {
      const companies = parseCompaniesFile(await file.text());
      const summary = await sendClientRequest(
        data,
        data.api.clientTaskloggerSync,
        { companies },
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
          Update from Tasklogger: in Tasklogger (signed in) click the bookmark, then choose the file it saves here. Client ID,
          name and status of existing clients are updated and new companies are added.
        </p>
        <input ref={fileInput} type="file" accept=".json,application/json" className="hidden" onChange={importFile} />
        <Button
          variant="outline"
          iconLeft={<RefreshCw className="h-4 w-4" />}
          loading={running}
          onClick={() => fileInput.current?.click()}
        >
          {running ? "Updating…" : "Choose companies file"}
        </Button>
      </div>

      <details className="mt-2 text-sm text-zinc-400">
        <summary className="cursor-pointer text-zinc-300">First time? Add the Tasklogger bookmark</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>
            Drag this link to your browser's bookmarks bar:{" "}
            <a ref={bookmark} onClick={(event) => event.preventDefault()} className="text-sky-400 underline" title="Drag me to the bookmarks bar">
              Tasklogger companies
            </a>
            . If dragging does not work,{" "}
            <button type="button" className="text-sky-400 underline" onClick={copyBookmark}>
              copy the bookmark
            </button>
            {copied ? " (copied)" : ""}, make a new bookmark and paste it as its address.
          </li>
          <li>Open Tasklogger and sign in, then click that bookmark. It saves tasklogger-companies.json (about 2,700 companies).</li>
          <li>Come back here and choose that file.</li>
        </ol>
      </details>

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
