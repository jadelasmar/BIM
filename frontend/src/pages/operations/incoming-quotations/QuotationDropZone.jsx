import { useRef, useState } from "react";
import { Badge, Button, useToast } from "../../../components/ui";
import { uploadOutcomeLabel, useQuotationUpload } from "../../../hooks/useQuotationUpload";

// Drop emails dragged from Outlook (or pick saved .msg / .eml files): each one
// is read on the server and becomes a request or waits for review below.
export function QuotationDropZone({ data, onUploaded }) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);
  const { showSuccess, showError } = useToast();
  const { upload, addAsNew, uploading, results, clearResults } = useQuotationUpload(data, {
    onDone: (items) => {
      showSuccess(`${items.length} ${items.length === 1 ? "email" : "emails"} processed.`);
      onUploaded();
    },
    onError: showError
  });

  function onDrop(event) {
    event.preventDefault();
    setDragging(false);
    if (!uploading) upload(event.dataTransfer.files);
  }

  function onChoose(event) {
    upload(event.target.files);
    event.target.value = "";
  }

  return (
    <section aria-label="Upload quotation emails" className="mb-4">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!uploading) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        aria-busy={uploading}
        className={`flex flex-col items-center gap-3 rounded-panel border border-dashed px-4 py-6 text-center md:flex-row md:justify-center ${
          dragging ? "border-[var(--bim-orange-focus)] bg-[var(--bim-orange-soft)]" : "border-nexus-line bg-nexus-panel"
        }`}
      >
        <p className="text-sm text-zinc-300">{uploading ? "Reading the emails..." : "Drop emails here from Outlook"}</p>
        <input ref={inputRef} type="file" multiple accept=".msg,.eml" className="hidden" onChange={onChoose} aria-label="Choose email files" />
        <Button type="button" loading={uploading} onClick={() => inputRef.current?.click()}>
          Choose files
        </Button>
      </div>
      {results.length ? (
        <div className="mt-3 rounded-panel border border-nexus-line bg-nexus-panel">
          <ul className="divide-y divide-nexus-line">
            {results.map((result, index) => {
              const [label, status] = uploadOutcomeLabel(result);
              return (
                <li key={`${result.file}-${index}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                  <Badge status={status}>{label}</Badge>
                  <span className="min-w-0 break-all text-zinc-300">{result.file}</span>
                  {result.message ? <span className="text-xs text-zinc-500">{result.message}</span> : null}
                  {result.outcome === "dismissed" ? (
                    <Button type="button" variant="outline" disabled={uploading} onClick={() => addAsNew(result.file)}>
                      Add as new
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="border-t border-nexus-line px-4 py-2 text-right">
            <Button type="button" variant="ghost" onClick={clearResults}>
              Clear
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
