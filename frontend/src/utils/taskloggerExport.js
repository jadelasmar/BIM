// The browser bookmark that reads Tasklogger's companies while the user is signed in there, and the
// reader for the file it saves (pages/master-data/TaskloggerSyncPanel.jsx). It runs in the user's own
// browser session, so BIM never needs a Tasklogger password. Only the five fields BIM uses are kept.

// The script for BIM at `bimOrigin` (for example "http://192.168.1.50:8000"). BIM's own address is written
// into it, so a tab that merely carries a name chosen by some other page can never receive the companies.
export function taskloggerExportSource(bimOrigin) {
  return `(async () => {
  const bimOrigin = ${JSON.stringify(bimOrigin)};
  try {
    if (!location.hostname.endsWith("tasklogger.io")) {
      alert("Open this on the Tasklogger website (signed in), then click the bookmark again.");
      return;
    }
    const base = "https://api.tasklogger.io/api/v1";
    const get = async (path) => {
      const response = await fetch(base + path, { credentials: "include" });
      if (!response.ok) throw new Error("Tasklogger answered HTTP " + response.status);
      return response.json();
    };
    const branch = await get("/branches/account/bimpos.lb");
    const branchId = (branch.data && !branch.id ? branch.data : branch).id;
    const companies = [];
    for (const status of ["open", "closed"]) {
      for (let page = 1; page < 200; page++) {
        const reply = await get("/companies?status=" + status + "&page=" + page + "&pageSize=100&selectedBranchIds=" + branchId + "&paged=1");
        const body = reply.data && !reply.rows ? reply.data : reply;
        for (const c of body.rows) {
          companies.push({ id: c.id, client_id: c.client_id || "", business_name: c.business_name || "", is_closed: !!c.is_closed, is_black_listed: !!c.is_black_listed });
        }
        if (!body.hasMore) break;
      }
    }
    if (window.opener && window.name === "bim-sync|" + bimOrigin) {
      window.opener.postMessage({ type: "bim-tasklogger-companies", companies }, bimOrigin);
      alert(companies.length + " companies sent to BIM Nexus. You can close this tab.");
    } else {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(companies)], { type: "application/json" }));
      link.download = "tasklogger-companies.json";
      link.click();
      alert(companies.length + " companies saved as tasklogger-companies.json. Now choose that file in BIM Nexus.");
    }
  } catch (error) {
    alert("Could not read the companies: " + error.message);
  }
})()`;
}

export const TASKLOGGER_ORIGIN = "https://tasklogger.io";
export const TASKLOGGER_COMPANIES_URL = TASKLOGGER_ORIGIN + "/admin/companies";

// BIM opens Tasklogger in a tab with this name; the bookmark and the browser extension send the companies
// back only when the name is BIM's own address (the extension also checks it against its list).
export function bimSyncWindowName(bimOrigin) {
  return "bim-sync|" + bimOrigin;
}

// The same, asking the extension for the users (the Employees page). The bookmark only does companies.
export function bimUsersWindowName(bimOrigin) {
  return "bim-sync-users|" + bimOrigin;
}

// What a message from the Tasklogger tab says: { companies }, { users }, { error } or null when it is not for us.
// Only the tab BIM opened, and only from Tasklogger's own address, is believed.
export function readTaskloggerMessage(event, tab) {
  if (!tab || event.source !== tab || event.origin !== TASKLOGGER_ORIGIN || !event.data) {
    return null;
  }
  if (event.data.type === "bim-tasklogger-companies") {
    return { companies: event.data.companies };
  }
  if (event.data.type === "bim-tasklogger-users") {
    return { users: event.data.users };
  }
  if (event.data.type === "bim-tasklogger-error") {
    return { error: event.data.message || "Tasklogger could not be read." };
  }
  return null;
}

export function taskloggerExportBookmark(bimOrigin) {
  return "javascript:" + encodeURIComponent(taskloggerExportSource(bimOrigin));
}

const NOT_A_COMPANIES_FILE = "This is not a Tasklogger companies file. Make it with the bookmark inside Tasklogger.";

// The companies in the saved file, ready to send; throws with a message to show.
export function parseCompaniesFile(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(NOT_A_COMPANIES_FILE);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(NOT_A_COMPANIES_FILE);
  }
  if (parsed.length === 0) {
    throw new Error("The file has no companies in it.");
  }
  return parsed;
}
