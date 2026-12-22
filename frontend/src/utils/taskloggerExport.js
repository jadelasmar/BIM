// The browser bookmark that reads Tasklogger's companies while the user is signed in there, and the
// reader for the file it saves (pages/master-data/TaskloggerSyncPanel.jsx). It runs in the user's own
// browser session, so BIM never needs a Tasklogger password. Only the five fields BIM uses are kept.

export const TASKLOGGER_EXPORT_SOURCE = `(async () => {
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
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(companies)], { type: "application/json" }));
    link.download = "tasklogger-companies.json";
    link.click();
    alert(companies.length + " companies saved as tasklogger-companies.json. Now choose that file in BIM Nexus.");
  } catch (error) {
    alert("Could not read the companies: " + error.message);
  }
})()`;

export const TASKLOGGER_EXPORT_BOOKMARK = "javascript:" + encodeURIComponent(TASKLOGGER_EXPORT_SOURCE);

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
