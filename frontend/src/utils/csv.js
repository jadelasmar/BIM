// Downloads rows as a CSV file that Excel opens directly. The UTF-8 BOM keeps
// Arabic names readable, and a cell that would start a formula is prefixed so
// Excel shows it as text instead of running it.
// Unit tests: frontend/tests/csv.test.js.
export function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  // "-2+3" is a formula too: only a plain negative number keeps its minus.
  if (/^[=+@\t\r]/.test(text) || (/^-/.test(text) && !/^-\d+(\.\d+)?$/.test(text))) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function downloadCsv(filename, header, rows) {
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
