// Pure helpers for the Merge Clients page (pages/master-data/MergeClientsPage.jsx).

export function recordTotal(client) {
  return client.records || 0;
}

// The pair's other client once `keepId` is chosen: the one that is merged away.
export function mergeDirection(pair, keepId) {
  const keep = pair.a.id === keepId ? pair.a : pair.b;
  const lose = keep === pair.a ? pair.b : pair.a;
  return { keep, lose };
}

export function mergeConfirmMessage(pair, keepId) {
  const { keep, lose } = mergeDirection(pair, keepId);
  const count = recordTotal(lose);
  const records = count === 1 ? "1 record" : `${count} records`;
  return (
    `Merge "${lose.name}" into "${keep.name}"?\n\n` +
    `${records} will move to "${keep.name}". ` +
    `"${lose.name}" is kept as an inactive client with a note, and its blank details are not lost: ` +
    `empty fields of "${keep.name}" are filled from it.`
  );
}

// Every pair that does not involve the merged-away client.
export function pairsAfterMerge(pairs, mergedAwayId) {
  return pairs.filter((pair) => pair.a.id !== mergedAwayId && pair.b.id !== mergedAwayId);
}

export function samePair(pair, a, b) {
  return (
    (pair.a.id === a && pair.b.id === b) || (pair.a.id === b && pair.b.id === a)
  );
}

export function mergeSummary(result, keepName, loseName) {
  const parts = result.moved.map((row) => `${row.count} ${row.label.toLowerCase()}`);
  const moved = parts.length ? parts.join(", ") : "no records";
  return `Merged ${loseName} into ${keepName}: moved ${moved}.`;
}

// "Without Client ID" tab: an old hand-made client (row.client) and the imported
// clients (row.candidates) it may be. The imported one is always the one kept.
const SAME_NAME = "Same name apart";

// Candidate to preselect: an exact same name, or a score of 0.9+ that beats the
// next one. Otherwise nothing, so the owner chooses.
export function preselectedCandidate(candidates) {
  const [best, next] = candidates;
  if (!best) return null;
  if (best.reasons.some((reason) => reason.startsWith(SAME_NAME)) && !(next && next.reasons.some((r) => r.startsWith(SAME_NAME)))) {
    return best.id;
  }
  if (best.score >= 0.9 && (!next || best.score > next.score)) return best.id;
  return null;
}

export function oldMergeConfirmMessage(oldClient, keep) {
  const count = recordTotal(oldClient);
  const records = count === 1 ? "1 record" : `${count} records`;
  return (
    `Merge "${oldClient.name}" into "${keep.name}"?\n\n` +
    `${records} of the old client "${oldClient.name}" will move to the imported client "${keep.name}". ` +
    `"${oldClient.name}" is kept as an inactive client with a note, and its blank details are not lost: ` +
    `empty fields of "${keep.name}" are filled from it.`
  );
}

export function oldRowsAfterMerge(rows, mergedAwayId) {
  return rows.filter((row) => row.client.id !== mergedAwayId);
}

export function oldRowCounts(rows) {
  return { total: rows.length, withMatch: rows.filter((row) => row.candidates.length).length };
}

export function filterOldRows(rows, query, onlyWithMatch) {
  const needle = query.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (!onlyWithMatch || row.candidates.length) && (!needle || row.client.name.toLowerCase().includes(needle))
  );
}
