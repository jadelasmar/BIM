import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { cancelDelayedNavigation, setNavigator } from "../utils/navigation";
import { setClientMarkers } from "../utils/clientMarkers";
import { loadPage } from "./AppRouter";

// Moves between pages without a full load: the old page stays on screen while the next one's HTML is
// fetched, then React renders it from that HTML's initial data. Anything unexpected falls back to a
// normal page load.

// Not the React app: Django admin, downloads, files and the account pages.
const SERVER_PATHS = /^\/(admin|api|static|media|accounts)(\/|$)/;

// The app's script tags. A different list in the fetched page means a new build was deployed.
const buildOf = (doc) =>
  [...doc.querySelectorAll('body > script[type="module"][src]')].map((script) => script.getAttribute("src")).join();

function appLinkUrl(event) {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.target.closest?.("a[href]");
  if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return null;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin || SERVER_PATHS.test(url.pathname)) return null;
  // A jump within the current page is the browser's job.
  if (url.hash && url.pathname === window.location.pathname && url.search === window.location.search) return null;
  return url;
}

async function fetchPage(url, signal) {
  const response = await fetch(url, { headers: { Accept: "text/html" }, signal });
  if (!response.ok) throw new Error(`Page request failed with ${response.status}`);
  const doc = new DOMParser().parseFromString(await response.text(), "text/html");
  const data = JSON.parse(doc.getElementById("bim-nexus-initial-data")?.textContent || "null");
  // Login and password pages post real forms, so they load normally.
  if (!data || data.page?.type) throw new Error("Not an app page");
  if (buildOf(doc) !== buildOf(document)) throw new Error("A new version is available");
  await loadPage(data);
  const finalUrl = new URL(response.url);
  finalUrl.hash = url.hash;
  return { data, title: doc.title, url: finalUrl };
}

export function usePageNavigation(initialData) {
  const [page, setPage] = useState({ data: initialData, visit: 0 });

  useEffect(() => {
    let request = null;
    let shownPath = window.location.pathname;

    // history: "push" for a new entry, "replace" for the current page again, "pop" for Back/Forward.
    async function show(url, history) {
      cancelDelayedNavigation();
      request?.abort();
      const controller = new AbortController();
      request = controller;
      document.documentElement.dataset.navigating = "true";
      try {
        const next = await fetchPage(url, controller.signal);
        if (controller.signal.aborted) return;
        // The address changes first: pages read it as they mount.
        if (history === "push") window.history.pushState(null, "", next.url);
        else window.history.replaceState(window.history.state, "", next.url);
        shownPath = next.url.pathname;
        document.title = next.title;
        setClientMarkers(next.data.clientMarkers);
        flushSync(() => setPage((current) => ({ data: next.data, visit: current.visit + 1 })));
        window.scrollTo(0, 0);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.warn("Loading the page normally", error);
        if (history === "pop") window.location.reload();
        else window.location.assign(url);
      }
      delete document.documentElement.dataset.navigating;
    }

    const go = (path) => {
      const url = new URL(path, window.location.href);
      if (url.origin !== window.location.origin || SERVER_PATHS.test(url.pathname)) window.location.assign(url);
      else show(url, url.href === window.location.href ? "replace" : "push");
    };

    function onClick(event) {
      const url = appLinkUrl(event);
      if (!url) return;
      event.preventDefault();
      go(url.href);
    }

    function onPopState() {
      // A #anchor on the page already shown needs no new page.
      if (window.location.hash && window.location.pathname === shownPath) return;
      show(new URL(window.location.href), "pop");
    }

    window.history.scrollRestoration = "manual";
    setNavigator(go);
    document.addEventListener("click", onClick);
    window.addEventListener("popstate", onPopState);
    return () => {
      request?.abort();
      setNavigator((path) => window.location.assign(path));
      document.removeEventListener("click", onClick);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  return page;
}
