import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { loadPage } from "./routes/AppRouter";
import { setClientMarkers } from "./utils/clientMarkers";
import "./styles.css";

function readInitialData() {
  const node = document.getElementById("bim-nexus-initial-data");
  if (!node) {
    return null;
  }

  try {
    return JSON.parse(node.textContent);
  } catch (error) {
    console.error("Could not parse BIM Nexus initial data", error);
    return null;
  }
}

const initialData = readInitialData();
setClientMarkers(initialData?.clientMarkers);

const root = createRoot(document.getElementById("bim-nexus-root"));

loadPage(initialData).then(
  () =>
    root.render(
      <React.StrictMode>
        <App initialData={initialData} />
      </React.StrictMode>
    ),
  (error) => {
    console.error("Could not load this page", error);
    root.render(
      <div className="grid min-h-screen place-items-center bg-nexus-page text-sm text-zinc-500" role="alert">
        This page could not load. Refresh to try again.
      </div>
    );
  }
);
