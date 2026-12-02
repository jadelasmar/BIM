import { useCallback, useEffect, useState } from "react";
import { Button } from "../ui";
import PrintPreview from "./PrintPreview";
import { groupGenericItems } from "../stock/genericUnits";

// Print button for a record's A4 operational note. Loads the record's signatures each time
// the preview opens so a just-collected signature is on the note; items go through
// groupGenericItems like the record pages.
export function PrintNoteButton({ data, type, id, record }) {
  const [open, setOpen] = useState(false);
  const [signatures, setSignatures] = useState([]);
  const canSeeSignatures = Boolean(data.permissions?.canViewSignature || data.permissions?.canAddSignature);

  useEffect(() => {
    if (!open || !id || !canSeeSignatures) return undefined;
    const controller = new AbortController();
    fetch(`${data.api.signatures}?type=${type}&id=${id}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : []))
      .then((rows) => setSignatures(Array.isArray(rows) ? rows : []))
      .catch(() => {});
    return () => controller.abort();
  }, [open, data.api.signatures, type, id, canSeeSignatures]);

  const closePreview = useCallback(() => setOpen(false), []);

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Print
      </Button>
      <PrintPreview
        open={open}
        onClose={closePreview}
        type={type}
        record={record}
        groupedItems={open ? groupGenericItems(record?.items || []) : []}
        signatures={signatures}
      />
    </>
  );
}
