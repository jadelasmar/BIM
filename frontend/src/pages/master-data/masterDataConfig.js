

export const MASTER_DATA_CONFIG = {
  suppliers: {
    title: "Suppliers",
    singular: "Supplier",
    icon: "suppliers",
    apiKey: "suppliers",
    routeKey: "suppliers",
    newRouteKey: "supplierNew",
    createPermission: "canCreateSupplier",
    editPermission: "canEditSupplier",
    path: "/suppliers/",
    searchPlaceholder: "Search suppliers by name, contact, phone, or email...",
    description: "Maintain supplier source details for receiving stock."
  },
  clients: {
    title: "Clients",
    singular: "Client",
    icon: "clients",
    apiKey: "clients",
    routeKey: "clients",
    newRouteKey: "clientNew",
    createPermission: "canCreateClient",
    editPermission: "canEditClient",
    path: "/clients/",
    searchPlaceholder: "Search clients by name, Client ID, group, contact, phone, or email...",
    description: "Maintain client details used by delivery and return records."
  }
};
