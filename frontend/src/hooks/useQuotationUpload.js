import { useState } from "react";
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

  async function upload(fileList) {
    const { files } = pickEmailFiles(fileList);
    if (!files.length) {
      onError("Drop .msg or .eml emails saved from Outlook.");
      return;
    }
    const body = new FormData();
    files.forEach((file) => body.append("files", file));
    setUploading(true);
    try {
      const response = await fetch(data.api.incomingQuotationUpload, {
        method: "POST",
        headers: { "X-CSRFToken": data.csrfToken },
        body
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(firstApiError(payload) || "Could not upload the emails.");
      setResults(payload.results || []);
      onDone(payload.results || []);
    } catch (uploadError) {
      onError(uploadError.message);
    } finally {
      setUploading(false);
    }
  }

  return { upload, uploading, results, clearResults: () => setResults([]) };
}
