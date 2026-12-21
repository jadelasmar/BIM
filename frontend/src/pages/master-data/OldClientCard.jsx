import { useState } from "react";
import { Badge, Button, Card } from "../../components/ui";
import { formatCount } from "../../utils/formatters";
import { preselectedCandidate } from "../../utils/clientMerge";

function Detail({ label, value }) {
  return (
    <>
      <dt className="text-zinc-500">{label}</dt>
      <dd className="break-words text-zinc-300">{value || "-"}</dd>
    </>
  );
}

// One old client (no Client ID) and the imported clients it may be. The chosen
// imported client is kept; the old one is merged away.
export function OldClientCard({ row, busy, onMerge, onKeep }) {
  const { client, candidates } = row;
  const [selected, setSelected] = useState(() => preselectedCandidate(candidates));
  const radioName = `old-${client.id}`;
  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <a href={`/clients/${client.id}/`} className="font-semibold text-zinc-100 hover:underline">
            {client.name}
          </a>
          <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-1 text-xs">
            <Detail label="Group" value={client.group} />
            <Detail label="Phone" value={client.phone} />
            <Detail label="Email" value={client.email} />
            <Detail label="Records" value={formatCount(client.records)} />
          </dl>
        </div>
        {candidates.length ? null : <Badge tone="warning">No match found</Badge>}
      </div>
      {candidates.length ? (
        <div className="space-y-2">
          {candidates.map((candidate) => (
            <label
              key={candidate.id}
              className={`flex cursor-pointer items-start gap-2 rounded-control border p-3 ${
                selected === candidate.id ? "border-[var(--bim-orange-focus)] bg-nexus-panel2" : "border-nexus-line"
              }`}
            >
              <input
                type="radio"
                name={radioName}
                checked={selected === candidate.id}
                onChange={() => setSelected(candidate.id)}
                className="mt-1"
              />
              <span className="min-w-0 flex-1">
                <a
                  href={`/clients/${candidate.id}/`}
                  className="font-semibold text-zinc-100 hover:underline"
                  onClick={(event) => event.stopPropagation()}
                >
                  {candidate.name}
                </a>
                <span className="ml-2 text-xs text-zinc-500">{candidate.client_code}</span>
                <span className="mt-1 flex flex-wrap items-center gap-1">
                  {candidate.reasons.map((reason) => (
                    <Badge key={reason} tone="info">{reason}</Badge>
                  ))}
                </span>
                <span className="mt-1 block text-xs text-zinc-500">
                  {[candidate.group, candidate.phone, candidate.email].filter(Boolean).join(" · ") || "-"}
                  {" · "}
                  {formatCount(candidate.records)} records
                </span>
              </span>
            </label>
          ))}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="outline" disabled={busy} onClick={() => onKeep(row)}>Keep as it is</Button>
            <Button
              variant="primary"
              disabled={busy || selected === null}
              onClick={() => onMerge(row, candidates.find((candidate) => candidate.id === selected))}
            >
              Merge into selected
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
