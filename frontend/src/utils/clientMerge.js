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
