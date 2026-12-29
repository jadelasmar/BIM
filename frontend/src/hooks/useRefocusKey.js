import { useEffect, useState } from "react";

// Goes up each time the person comes back to this tab or window. A list loaded
// earlier takes it as a dependency, so what was added elsewhere shows up without
// a page refresh.
export function useRefocusKey() {
  const [key, setKey] = useState(0);

  useEffect(() => {
    let last = 0;
    function refresh() {
      // Returning to a window can fire both events; one reload is enough.
      if (document.visibilityState !== "visible" || Date.now() - last < 2000) return;
      last = Date.now();
      setKey((count) => count + 1);
    }
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return key;
}
