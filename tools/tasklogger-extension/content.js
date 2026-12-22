// Runs in every Tasklogger tab but acts only in the one BIM Nexus opened: BIM names that tab
// "bim-sync|<BIM address>", and the companies are sent back to exactly that address.
// Same reading as the bookmark in frontend/src/utils/taskloggerExport.js; only five fields are kept.
(async () => {
  const reply = /^bim-sync\|(.+)$/.exec(window.name || "");
  if (!reply || !window.opener) {
    return;
  }
  const send = (message) => window.opener.postMessage(message, reply[1]);
  const base = "https://api.tasklogger.io/api/v1";

  async function get(path) {
    const response = await fetch(base + path, { credentials: "include" });
    if (response.status === 401 || response.status === 403) {
      const error = new Error("Sign in to Tasklogger in the tab that just opened, then click Update from Tasklogger again.");
      error.userMessage = true;
      throw error;
    }
    if (!response.ok) {
      throw new Error("Tasklogger answered HTTP " + response.status);
    }
    return response.json();
  }

  try {
    const branch = await get("/branches/account/bimpos.lb");
    const branchId = (branch.data && !branch.id ? branch.data : branch).id;
    const companies = [];
    for (const status of ["open", "closed"]) {
      for (let page = 1; page < 200; page++) {
        const result = await get(
          "/companies?status=" + status + "&page=" + page + "&pageSize=100&selectedBranchIds=" + branchId + "&paged=1"
        );
        const body = result.data && !result.rows ? result.data : result;
        for (const c of body.rows) {
          companies.push({
            id: c.id,
            client_id: c.client_id || "",
            business_name: c.business_name || "",
            is_closed: !!c.is_closed,
            is_black_listed: !!c.is_black_listed
          });
        }
        if (!body.hasMore) {
          break;
        }
      }
    }
    send({ type: "bim-tasklogger-companies", companies });
    window.close();
  } catch (error) {
    send({
      type: "bim-tasklogger-error",
      message: error.userMessage ? error.message : "Could not read the companies from Tasklogger: " + error.message
    });
  }
})();
