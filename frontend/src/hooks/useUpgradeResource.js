import { useEffect, useState } from "react";

// Fetches a JSON list or object; reloads when the URL or reloadKey changes.
export function useUpgradeResource(url, failureMessage, reloadKey = 0) {
  const [state, setState] = useState({ value: null, loading: Boolean(url), error: "" });

  useEffect(() => {
    if (!url) {
      setState({ value: null, loading: false, error: "" });
      return undefined;
    }
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: "" }));
    fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(failureMessage);
        return response.json();
      })
      .then((value) => setState({ value, loading: false, error: "" }))
      .catch((loadError) => {
        if (loadError.name !== "AbortError") {
          setState({ value: null, loading: false, error: loadError.message });
        }
      });
    return () => controller.abort();
  }, [url, failureMessage, reloadKey]);

  return state;
}
