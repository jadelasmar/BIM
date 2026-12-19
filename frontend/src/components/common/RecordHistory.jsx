import { useEffect, useState } from "react";
import { formatCount } from "../../utils/formatters";
import { PanelHeader } from "./display";

// Edit history of one record (who changed which field, from what to what, when).
// Written by the backend whenever a record's details are edited; reloads when the
// page does (refreshKey) so a just-saved edit shows up straight away.
export function RecordHistory({ data, type, id, refreshKey = 0 }) {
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
    <section className="mt-5 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel" aria-label="Edit history">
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
