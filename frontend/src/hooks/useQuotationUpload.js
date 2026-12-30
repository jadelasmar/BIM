import { useRef, useState } from "react";
import { firstApiError } from "../utils/apiErrors";

export const UPLOAD_EXTENSIONS = [".msg", ".eml"];
export const UPLOAD_MAX_FILES = 20;

// How each upload outcome reads in the results list: [label, Badge status].
export function uploadOutcomeLabel(result) {
  switch (result.outcome) {
    case "created":
      return [result.request_number ? `Request created ${result.request_number}` : "Request created", "approved"];
    case "pending":
      return ["Waiting for review", "pending"];
    case "dismissed":
      return ["Dismissed or cancelled", "pending"];
    case "skipped":
      return ["Already imported", "dismissed"];
    case "no_hardware":
      return ["Nothing to order", "dismissed"];
    case "ignored":
      return ["Not imported", "dismissed"];
    default:
      return ["Could not read", "cancelled"];
  }
}

// Keeps only .msg / .eml files, at most UPLOAD_MAX_FILES.
export function pickEmailFiles(fileList) {
  const files = Array.from(fileList || []).filter((file) =>
    UPLOAD_EXTENSIONS.some((extension) => file.name.toLowerCase().endsWith(extension))
  );
  return { files: files.slice(0, UPLOAD_MAX_FILES), skipped: files.length > UPLOAD_MAX_FILES };
}

// Posts dropped or chosen Outlook emails and holds the per-file results.
export function useQuotationUpload(data, { onDone, onError }) {
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState([]);
  const sent = useRef([]); // kept so a dismissed one can be sent again

  async function send(files, replaceDismissed) {
    const body = new FormData();
    files.forEach((file) => body.append("files", file));
    if (replaceDismissed) body.append("replace_dismissed", "1");
    const response = await fetch(data.api.incomingQuotationUpload, {
      method: "POST",
      headers: { "X-CSRFToken": data.csrfToken },
      body
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(firstApiError(payload) || "Could not upload the emails.");
    return payload.results || [];
  }

  async function upload(fileList) {
    const { files } = pickEmailFiles(fileList);
    if (!files.length) {
      onError("Drop .msg or .eml emails saved from Outlook.");
      return;
    }
    sent.current = files;
    setUploading(true);
    try {
      const rows = await send(files, false);
      setResults(rows);
      onDone(rows);
    } catch (uploadError) {
      onError(uploadError.message);
    } finally {
      setUploading(false);
    }
  }

  // Sends one file again, removing the entry dismissed before.
  async function addAsNew(name) {
    const files = sent.current.filter((file) => file.name === name);
    if (!files.length) return;
    setUploading(true);
    try {
      const rows = await send(files, true);
      setResults((current) => [...rows, ...current.filter((row) => row.file !== name)]);
      onDone(rows);
    } catch (uploadError) {
      onError(uploadError.message);
    } finally {
      setUploading(false);
    }
  }

  return { upload, addAsNew, uploading, results, clearResults: () => setResults([]) };
}
