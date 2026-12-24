// The trail shown above a page (components/layout/Breadcrumbs.jsx): Operations > Deliveries > New.
// Record ids are left out; the page's own title says which record it is.
const LABELS = {
  operations: "Operations",
  deliveries: "Deliveries",
  receiving: "Receiving",
  reservations: "Reservations",
  issues: "Issues",
  repairs: "Repairs",
  removals: "Removals",
  upgrades: "Client upgrades",
  updaters: "Updaters",
  "client-returns": "Client returns",
  "client-requests": "Client requests",
  "incoming-quotations": "Incoming quotations",
  pending: "Pending actions",
  inventory: "Inventory",
  products: "Products",
  groups: "Product groups",
  "stock-units": "Stock units",
  clients: "Clients",
  suppliers: "Suppliers",
  employees: "Employees",
  orders: "Orders",
  "serial-lookup": "Serial lookup",
  reports: "Reports",
  activity: "Activity log",
  new: "New",
  edit: "Edit",
  merge: "Merge duplicates",
  rollout: "Rollout"
};

export function breadcrumbTrail(path) {
  const parts = path.split("/").filter((part) => part && !/^\d+$/.test(part));
  let href = "/";
  return parts.map((part, index) => {
    href += `${part}/`;
    return { label: LABELS[part] || part, href, current: index === parts.length - 1 };
  });
}
