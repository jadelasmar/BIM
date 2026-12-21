import { useEffect, useState } from "react";
import { Badge, Button, Card, EmptyState, SearchBar, useToast } from "../../components/ui";
import { Shell } from "../../components/layout/Shell";
import { firstApiError } from "../../utils/apiErrors";
import { formatCount } from "../../utils/formatters";
import { mergeConfirmMessage, mergeDirection, mergeSummary, pairsAfterMerge, samePair } from "../../utils/clientMerge";

const PAGE_SIZE = 40;

const DETAIL_ROWS = [
  ["Client ID", "client_code"],
  ["Group", "group"],
  ["Phone", "phone"],
  ["Email", "email"]
];

function ClientSide({ client, keepId, onKeep, name }) {
  const keeping = client.id === keepId;
  return (
    <label
      className={`block cursor-pointer rounded-control border p-3 ${
        keeping ? "border-[var(--bim-orange-focus)] bg-nexus-panel2" : "border-nexus-line"
      }`}
    >
      <span className="flex items-start gap-2">
        <input type="radio" name={name} checked={keeping} onChange={() => onKeep(client.id)} className="mt-1" />
        <span className="min-w-0 flex-1">
          <a
            href={`/clients/${client.id}/`}
            className="font-semibold text-zinc-100 hover:underline"
            onClick={(event) => event.stopPropagation()}
          >
            {client.name}
          </a>
          <span className="ml-2 text-xs text-zinc-500">{keeping ? "Keep" : "Merge away"}</span>
          <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-1 text-xs">
            {DETAIL_ROWS.map(([label, key]) => (
              <div key={key} className="contents">
                <dt className="text-zinc-500">{label}</dt>
                <dd className="break-words text-zinc-300">{client[key] || "-"}</dd>
              </div>
            ))}
            <dt className="text-zinc-500">Records</dt>
            <dd className="text-zinc-300">{formatCount(client.records)}</dd>
          </dl>
          {client.is_closed || client.is_blacklisted ? (
            <div className="mt-2 flex gap-1">
              {client.is_closed ? <Badge tone="warning">Closed</Badge> : null}
              {client.is_blacklisted ? <Badge tone="danger">Blacklisted</Badge> : null}
            </div>
          ) : null}
        </span>
      </span>
    </label>
  );
}

function DuplicatePairCard({ pair, busy, onMerge, onDismiss }) {
  const [keepId, setKeepId] = useState(pair.suggested_target_id);
  const radioName = `keep-${pair.a.id}-${pair.b.id}`;
  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {pair.reasons.map((reason) => (
          <Badge key={reason} tone="info">{reason}</Badge>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <ClientSide client={pair.a} keepId={keepId} onKeep={setKeepId} name={radioName} />
        <ClientSide client={pair.b} keepId={keepId} onKeep={setKeepId} name={radioName} />
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={() => onDismiss(pair)}>Not the same</Button>
        <Button variant="primary" disabled={busy} onClick={() => onMerge(pair, keepId)}>Merge</Button>
      </div>
    </Card>
  );
}

export function MergeClientsPage({ data }) {
  const { showSuccess, showError } = useToast();
  const [pairs, setPairs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(data.api.clientDuplicates, { signal: controller.signal });
        if (!response.ok) throw new Error("Could not look for duplicate clients.");
        setPairs(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") setError(loadError.message);
      } finally {
        setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [data.api.clientDuplicates]);

  async function post(url, body) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
      body: JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(firstApiError(payload) || "The request failed.");
    return payload;
  }

  async function merge(pair, keepId) {
    const { keep, lose } = mergeDirection(pair, keepId);
    if (!window.confirm(mergeConfirmMessage(pair, keepId))) return;
    setBusy(true);
    try {
      const result = await post(data.api.clientMerge.replace("{id}", lose.id), { into: keep.id });
      const text = mergeSummary(result, keep.name, lose.name);
      setPairs((current) => pairsAfterMerge(current, lose.id));
      setSummary(text);
      showSuccess(text);
    } catch (mergeError) {
      showError(mergeError.message);
    } finally {
      setBusy(false);
    }
  }

  async function dismiss(pair) {
    setBusy(true);
    try {
      await post(data.api.clientDuplicateDismiss, { a: pair.a.id, b: pair.b.id });
      setPairs((current) => current.filter((item) => !samePair(item, pair.a.id, pair.b.id)));
    } catch (dismissError) {
      showError(dismissError.message);
    } finally {
      setBusy(false);
    }
  }

  const needle = query.trim().toLowerCase();
  const shown = needle
    ? pairs.filter((pair) => `${pair.a.name} ${pair.b.name}`.toLowerCase().includes(needle))
    : pairs;

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Merge Clients</h1>
        <p className="bim-page-description">
          Clients that look like the same company. Pick the one to keep: its records and details stay,
          and the other one's records move to it.
        </p>
      </header>
      <section className="mb-4 flex items-center gap-3">
        <SearchBar
          className="flex-1"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search the pairs by client name..."
        />
        <span className="text-xs text-zinc-500">{formatCount(shown.length)} pairs</span>
      </section>
      {summary ? <p className="mb-4 text-sm text-zinc-300">{summary}</p> : null}
      {loading ? <p className="py-8 text-center text-zinc-500">Looking for duplicates...</p> : null}
      {error ? <p className="py-8 text-center text-[var(--tone-red-text)]">{error}</p> : null}
      {!loading && !error && !shown.length ? (
        <EmptyState icon="clients" title="No duplicate clients found" description="Nothing left to merge." />
      ) : null}
      <div className="space-y-4">
        {shown.slice(0, visible).map((pair) => (
          <DuplicatePairCard
            key={`${pair.a.id}-${pair.b.id}`}
            pair={pair}
            busy={busy}
            onMerge={merge}
            onDismiss={dismiss}
          />
        ))}
      </div>
      {shown.length > visible ? (
        <div className="mt-4 text-center">
          <Button variant="outline" onClick={() => setVisible((count) => count + PAGE_SIZE)}>
            Show more ({formatCount(shown.length - visible)} left)
          </Button>
        </div>
      ) : null}
    </Shell>
  );
}
