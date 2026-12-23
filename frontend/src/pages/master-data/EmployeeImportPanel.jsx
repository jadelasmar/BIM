import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "../../constants/icons";
import { Button } from "../../components/ui";
import { sendClientRequest } from "../../utils/clientRequests";
import { looksLikeSharedAccount, sortUsersForImport } from "../../utils/employeeImport";
import { TASKLOGGER_COMPANIES_URL, bimUsersWindowName, readTaskloggerMessage } from "../../utils/taskloggerExport";

// "Import from Tasklogger" on the Employees page. Same route as the Clients update: BIM opens
// Tasklogger, the browser extension reads the users with the person's own sign-in and sends them
// back. They are shown as a checklist (shared and test logins start unticked); only the ticked
// people are imported.
export function EmployeeImportPanel({ data, onDone }) {
  const [waiting, setWaiting] = useState(false);
  const [users, setUsers] = useState(null);
  const [ticked, setTicked] = useState(new Set());
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const tab = useRef(null);

  useEffect(() => {
    function onMessage(event) {
      const message = readTaskloggerMessage(event, tab.current);
      if (!message) return;
      tab.current = null;
      setWaiting(false);
      if (message.error) {
        setError(message.error);
      } else if (message.users) {
        const sorted = sortUsersForImport(message.users);
        setUsers(sorted);
        setTicked(new Set(sorted.filter((user) => !looksLikeSharedAccount(user)).map((user) => user.id)));
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  });

  function start() {
    setError("");
    setResult(null);
    setUsers(null);
    // Not "noopener": the tab must be able to answer this page.
    const opened = window.open(TASKLOGGER_COMPANIES_URL, bimUsersWindowName(window.location.origin));
    if (!opened) {
      setError("The browser blocked the Tasklogger tab. Allow pop-ups for this site and try again.");
      return;
    }
    tab.current = opened;
    setWaiting(true);
  }

  function toggle(id) {
    setTicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function runImport() {
    setRunning(true);
    setError("");
    try {
      const summary = await sendClientRequest(
        data,
        data.api.employeesTaskloggerSync,
        { users: users.filter((user) => ticked.has(user.id)) },
        "Could not import from Tasklogger."
      );
      setResult(summary);
      setUsers(null);
      onDone?.();
    } catch (importError) {
      setError(importError.message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="mb-4 rounded-panel border border-nexus-line bg-nexus-panel p-3" aria-label="Import from Tasklogger">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <p className="text-sm text-zinc-400">
          Import from Tasklogger: opens Tasklogger with your own sign-in, lists its users, and adds the ones you tick.
          People already here with the same name are linked, not duplicated. It needs the BIM Tasklogger extension
          (see Clients, "First time?").
        </p>
        <Button variant="outline" iconLeft={<RefreshCw className="h-4 w-4" />} disabled={waiting || running} onClick={start}>
          Import from Tasklogger
        </Button>
      </div>

      {waiting ? (
        <p className="mt-3 flex flex-wrap items-center gap-3 rounded-panel border border-nexus-line bg-nexus-panel2 px-3 py-2 text-sm text-zinc-300" aria-live="polite">
          Waiting for the Tasklogger tab… It closes by itself.
          <button
            type="button"
            className="text-sky-400 underline"
            onClick={() => {
              tab.current = null;
              setWaiting(false);
            }}
          >
            Cancel
          </button>
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 rounded-panel border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-3 py-2 text-sm text-[var(--tone-red-text)]">
          {error}
        </p>
      ) : null}

      {users ? (
        <div className="mt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-zinc-300">
              {ticked.size} of {users.length} ticked. Shared and test logins are unticked.
            </p>
            <div className="flex gap-2">
              <Button variant="primary" loading={running} disabled={!ticked.size} onClick={runImport}>
                Import {ticked.size} {ticked.size === 1 ? "person" : "people"}
              </Button>
              <Button variant="outline" disabled={running} onClick={() => setUsers(null)}>
                Cancel
              </Button>
            </div>
          </div>
          <ul className="max-h-80 divide-y divide-nexus-line overflow-y-auto rounded-panel border border-nexus-line">
            {users.map((user) => (
              <li key={user.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-nexus-panel2">
                  <input type="checkbox" checked={ticked.has(user.id)} onChange={() => toggle(user.id)} />
                  <span className="text-zinc-200">{user.full_name}</span>
                  <span className="text-xs text-zinc-500">{user.department_name}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {result ? (
        <div className="mt-3 space-y-2 text-sm text-zinc-300" aria-live="polite">
          <p>
            Added {result.created}, linked {result.linked}, updated {result.updated}, unchanged {result.unchanged}.
          </p>
          {result.conflicts.length ? (
            <ul className="list-disc pl-5 text-amber-300">
              {result.conflicts.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
