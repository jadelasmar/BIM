// Runs in every Tasklogger tab but acts only in the one BIM Nexus opened: BIM names that tab
// "bim-sync|<BIM address>" (the Clients page, companies) or "bim-sync-users|<BIM address>" (the
// Employees page, users), and the answer is sent back to exactly that address.
// Same reading as the bookmark in frontend/src/utils/taskloggerExport.js; only a few fields are kept.

// The BIM Nexus addresses this extension answers. Any other page could open Tasklogger in a tab named
// "bim-sync|<its own address>" to receive your company list, so an address that is not listed here is
// ignored before anything is read. Add the address you open BIM Nexus at (exactly: scheme, host, port).
const ALLOWED_BIM_ORIGINS = new Set([
  "http://127.0.0.1:8001",
  "http://localhost:8001",
  "http://127.0.0.1:8000",
  "http://localhost:8000",
  "http://10.10.20.20:8000",
  "http://10.10.20.20"
]);

(async () => {
  const reply = /^bim-sync(-users)?\|(.+)$/.exec(window.name || "");
  if (!reply || !window.opener || !ALLOWED_BIM_ORIGINS.has(reply[2])) {
    return;
  }
  const wantsUsers = Boolean(reply[1]);
  const send = (message) => window.opener.postMessage(message, reply[2]);
  const base = "https://api.tasklogger.io/api/v1";

  async function get(path) {
    const response = await fetch(base + path, { credentials: "include" });
    if (response.status === 401 || response.status === 403) {
      const error = new Error("Sign in to Tasklogger in the tab that just opened, then click the button in BIM again.");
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
    if (wantsUsers) {
      const result = await get("/users?selectedBranchIds=" + branchId);
      const rows = Array.isArray(result) ? result : (result.data && !result.rows ? result.data : result).rows || [];
      send({
        type: "bim-tasklogger-users",
        users: rows.map((u) => ({
          id: u.id,
          full_name: u.full_name || "",
          department_name: u.department_name || ""
        }))
      });
      window.close();
      return;
    }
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
      message: error.userMessage
        ? error.message
        : "Could not read " + (wantsUsers ? "the users" : "the companies") + " from Tasklogger: " + error.message
    });
  }
})();
