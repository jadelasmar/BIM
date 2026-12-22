import { useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "../../constants/icons";
import { Button } from "../../components/ui";
import { sendClientRequest } from "../../utils/clientRequests";
import {
  TASKLOGGER_COMPANIES_URL,
  bimSyncWindowName,
  parseCompaniesFile,
  readTaskloggerMessage,
  taskloggerExportBookmark
} from "../../utils/taskloggerExport";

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

// "Update from Tasklogger" on the Clients page. Tasklogger refuses logins from a server, so the
// companies are read in the user's own browser: BIM opens Tasklogger in a new tab and the browser
// extension (or, without it, the bookmark) sends the list back here. A saved file works too.
export function TaskloggerSyncPanel({ data, onDone }) {
  const [running, setRunning] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const fileInput = useRef(null);
  const bookmark = useRef(null);
  const tab = useRef(null);

  // React refuses javascript: links in JSX, so the bookmark's address is set on the element itself.
  useEffect(() => {
    bookmark.current?.setAttribute("href", taskloggerExportBookmark(window.location.origin));
  });

  async function applyCompanies(companies) {
    setRunning(true);
    setError("");
    try {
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

  // The answer from the Tasklogger tab BIM opened (re-subscribed each render so it sees the latest data).
  useEffect(() => {
    function onMessage(event) {
      const message = readTaskloggerMessage(event, tab.current);
      if (!message) {
        return;
      }
      tab.current = null; // one answer per request
      setWaiting(false);
      if (message.error) {
        setError(message.error);
      } else {
        applyCompanies(message.companies);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  });

  if (!data.permissions?.canSyncClients) {
    return null;
  }

  function startFromTasklogger() {
    setError("");
    setResult(null);
    // Not "noopener": the tab must be able to answer this page.
    const opened = window.open(TASKLOGGER_COMPANIES_URL, bimSyncWindowName(window.location.origin));
    if (!opened) {
      setError("The browser blocked the Tasklogger tab. Allow pop-ups for this site and try again.");
      return;
    }
    tab.current = opened;
    setWaiting(true);
  }

  function cancelWaiting() {
    tab.current = null;
    setWaiting(false);
  }

  async function copyBookmark() {
    try {
      await navigator.clipboard.writeText(taskloggerExportBookmark(window.location.origin));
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
    try {
      await applyCompanies(parseCompaniesFile(await file.text()));
    } catch (fileError) {
      setResult(null);
      setError(fileError.message);
    }
  }

  return (
    <section className="mb-4 rounded-panel border border-nexus-line bg-nexus-panel p-3" aria-label="Update from Tasklogger">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <p className="text-sm text-zinc-400">
          Update from Tasklogger: opens Tasklogger, reads the companies with your own sign-in, then updates Client ID, name
          and status of existing clients and adds new companies.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            iconLeft={<RefreshCw className="h-4 w-4" />}
            loading={running}
            disabled={waiting}
            onClick={startFromTasklogger}
          >
            {running ? "Updating…" : "Update from Tasklogger"}
          </Button>
          <input ref={fileInput} type="file" accept=".json,application/json" className="hidden" onChange={importFile} />
          <button type="button" className="text-xs text-sky-400 underline" onClick={() => fileInput.current?.click()}>
            or choose a saved file
          </button>
        </div>
      </div>

      {waiting ? (
        <p className="mt-3 flex flex-wrap items-center gap-3 rounded-panel border border-nexus-line bg-nexus-panel2 px-3 py-2 text-sm text-zinc-300" aria-live="polite">
          Waiting for the Tasklogger tab… It closes by itself when the extension is installed. Without it, click the
          Tasklogger bookmark in that tab.
          <button type="button" className="text-sky-400 underline" onClick={cancelWaiting}>
            Cancel
          </button>
        </p>
      ) : null}

      <details className="mt-2 text-sm text-zinc-400">
        <summary className="cursor-pointer text-zinc-300">First time? Set up one-click</summary>
        <div className="mt-2 space-y-3">
          <div>
            <p className="font-medium text-zinc-300">Best: the BIM Tasklogger extension (Chrome or Edge, once)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              <li>Open chrome://extensions (Edge: edge://extensions) and turn on Developer mode.</li>
              <li>Click Load unpacked and choose the folder tools\tasklogger-extension inside the BIM folder.</li>
              <li>Be signed in to Tasklogger in that browser, then click Update from Tasklogger. The tab opens, reads and closes by itself.</li>
            </ol>
          </div>
          <div>
            <p className="font-medium text-zinc-300">Or: a bookmark (no install, one extra click)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              <li>
                Drag this link to your bookmarks bar:{" "}
                <a ref={bookmark} onClick={(event) => event.preventDefault()} className="text-sky-400 underline" title="Drag me to the bookmarks bar">
                  Tasklogger companies
                </a>
                . If dragging does not work,{" "}
                <button type="button" className="text-sky-400 underline" onClick={copyBookmark}>
                  copy the bookmark
                </button>
                {copied ? " (copied)" : ""}, make a new bookmark and paste it as its address.
              </li>
              <li>Click Update from Tasklogger, then click that bookmark in the Tasklogger tab that opens. The result arrives here by itself.</li>
            </ol>
          </div>
        </div>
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
