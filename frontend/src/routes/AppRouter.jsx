import { LoginPage, PasswordSetupPage } from "../pages/auth/AuthPages";
import { CommandCenter } from "../pages/command-center/CommandCenter";
import { NotFoundPage } from "../pages/system/NotFoundPage";
import { PlaceholderPage } from "../pages/system/PlaceholderPage";

// A page in its own file, so a phone downloads only the pages it opens. main.jsx fetches it before the
// first render (loadPage). React.lazy would instead show a fallback, which React holds for 0.3s.
function lazy(load) {
  let Loaded;
  function Page(props) {
    return <Loaded {...props} />;
  }
  Page.load = async () => {
    Loaded = (await load()).default;
  };
  return Page;
}

const SettingsPage = lazy(() => import("../pages/admin/SettingsPage").then((module) => ({ default: module.SettingsPage })));
const AddProductPage = lazy(() => import("../pages/inventory/AddProductPage").then((module) => ({ default: module.AddProductPage })));
const InventoryGroupsPage = lazy(() => import("../pages/inventory/InventoryGroupsPage").then((module) => ({ default: module.InventoryGroupsPage })));
const InventoryPage = lazy(() => import("../pages/inventory/InventoryPage").then((module) => ({ default: module.InventoryPage })));
const ProductDetailsPage = lazy(() => import("../pages/inventory/ProductDetailsPage").then((module) => ({ default: module.ProductDetailsPage })));
const ActivityLogPage = lazy(() => import("../pages/system/ActivityLogPage").then((module) => ({ default: module.ActivityLogPage })));
const ReportsPage = lazy(() => import("../pages/reports/ReportsPage").then((module) => ({ default: module.ReportsPage })));
const SerialLookupPage = lazy(() => import("../pages/inventory/SerialLookupPage").then((module) => ({ default: module.SerialLookupPage })));
const EmployeesPage = lazy(() => import("../pages/master-data/EmployeesPage").then((module) => ({ default: module.EmployeesPage })));
const MasterDataDetailPage = lazy(() => import("../pages/master-data/MasterDataDetailPage").then((module) => ({ default: module.MasterDataDetailPage })));
const MasterDataListPage = lazy(() => import("../pages/master-data/MasterDataListPage").then((module) => ({ default: module.MasterDataListPage })));
const MergeClientsPage = lazy(() => import("../pages/master-data/MergeClientsPage").then((module) => ({ default: module.MergeClientsPage })));
const OperationsPage = lazy(() => import("../pages/operations/OperationsPage").then((module) => ({ default: module.OperationsPage })));
const OrdersBoardPage = lazy(() => import("../pages/orders/OrdersBoardPage").then((module) => ({ default: module.OrdersBoardPage })));
const PendingActionsPage = lazy(() => import("../pages/operations/PendingActionsPage").then((module) => ({ default: module.PendingActionsPage })));
const ClientRequestDetailPage = lazy(() => import("../pages/operations/client-requests/ClientRequestDetailPage").then((module) => ({ default: module.ClientRequestDetailPage })));
const ClientRequestsPage = lazy(() => import("../pages/operations/client-requests/ClientRequestsPage").then((module) => ({ default: module.ClientRequestsPage })));
const CreateClientRequestPage = lazy(() => import("../pages/operations/client-requests/CreateClientRequestPage").then((module) => ({ default: module.CreateClientRequestPage })));
const IncomingQuotationsPage = lazy(() => import("../pages/operations/incoming-quotations/IncomingQuotationsPage").then((module) => ({ default: module.IncomingQuotationsPage })));
const ClientReturnRecordDetailPage = lazy(() => import("../pages/operations/client-returns/ClientReturnRecordDetailPage").then((module) => ({ default: module.ClientReturnRecordDetailPage })));
const ClientReturnRecordsPage = lazy(() => import("../pages/operations/client-returns/ClientReturnRecordsPage").then((module) => ({ default: module.ClientReturnRecordsPage })));
const CreateClientReturnPage = lazy(() => import("../pages/operations/client-returns/CreateClientReturnPage").then((module) => ({ default: module.CreateClientReturnPage })));
const CreateDeliveryPage = lazy(() => import("../pages/operations/deliveries/CreateDeliveryPage").then((module) => ({ default: module.CreateDeliveryPage })));
const DeliveryRecordDetailPage = lazy(() => import("../pages/operations/deliveries/DeliveryRecordDetailPage").then((module) => ({ default: module.DeliveryRecordDetailPage })));
const DeliveryRecordsPage = lazy(() => import("../pages/operations/deliveries/DeliveryRecordsPage").then((module) => ({ default: module.DeliveryRecordsPage })));
const CreateIssuePage = lazy(() => import("../pages/operations/issues/CreateIssuePage").then((module) => ({ default: module.CreateIssuePage })));
const IssueRecordDetailPage = lazy(() => import("../pages/operations/issues/IssueRecordDetailPage").then((module) => ({ default: module.IssueRecordDetailPage })));
const IssueRecordsPage = lazy(() => import("../pages/operations/issues/IssueRecordsPage").then((module) => ({ default: module.IssueRecordsPage })));
const ReceivingRecordDetailPage = lazy(() => import("../pages/operations/receiving/ReceivingRecordDetailPage").then((module) => ({ default: module.ReceivingRecordDetailPage })));
const ReceivingRecordsPage = lazy(() => import("../pages/operations/receiving/ReceivingRecordsPage").then((module) => ({ default: module.ReceivingRecordsPage })));
const CreateRemovalPage = lazy(() => import("../pages/operations/removals/CreateRemovalPage").then((module) => ({ default: module.CreateRemovalPage })));
const RemovalRecordDetailPage = lazy(() => import("../pages/operations/removals/RemovalRecordDetailPage").then((module) => ({ default: module.RemovalRecordDetailPage })));
const RemovalRecordsPage = lazy(() => import("../pages/operations/removals/RemovalRecordsPage").then((module) => ({ default: module.RemovalRecordsPage })));
const CreateRepairPage = lazy(() => import("../pages/operations/repairs/CreateRepairPage").then((module) => ({ default: module.CreateRepairPage })));
const RepairRecordDetailPage = lazy(() => import("../pages/operations/repairs/RepairRecordDetailPage").then((module) => ({ default: module.RepairRecordDetailPage })));
const RepairRecordsPage = lazy(() => import("../pages/operations/repairs/RepairRecordsPage").then((module) => ({ default: module.RepairRecordsPage })));
const CreateReservationPage = lazy(() => import("../pages/operations/reservations/CreateReservationPage").then((module) => ({ default: module.CreateReservationPage })));
const ReservationRecordDetailPage = lazy(() => import("../pages/operations/reservations/ReservationRecordDetailPage").then((module) => ({ default: module.ReservationRecordDetailPage })));
const ReservationRecordsPage = lazy(() => import("../pages/operations/reservations/ReservationRecordsPage").then((module) => ({ default: module.ReservationRecordsPage })));
const CreateUpdaterPage = lazy(() => import("../pages/operations/updaters/CreateUpdaterPage").then((module) => ({ default: module.CreateUpdaterPage })));
const UpdaterDetailPage = lazy(() => import("../pages/operations/updaters/UpdaterDetailPage").then((module) => ({ default: module.UpdaterDetailPage })));
const UpdaterRecordsPage = lazy(() => import("../pages/operations/updaters/UpdaterRecordsPage").then((module) => ({ default: module.UpdaterRecordsPage })));
const UpdaterRolloutPage = lazy(() => import("../pages/operations/updaters/UpdaterRolloutPage").then((module) => ({ default: module.UpdaterRolloutPage })));
const ClientUpgradeRecordDetailPage = lazy(() => import("../pages/operations/upgrades/ClientUpgradeRecordDetailPage").then((module) => ({ default: module.ClientUpgradeRecordDetailPage })));
const ClientUpgradeRecordsPage = lazy(() => import("../pages/operations/upgrades/ClientUpgradeRecordsPage").then((module) => ({ default: module.ClientUpgradeRecordsPage })));
const CreateClientUpgradePage = lazy(() => import("../pages/operations/upgrades/CreateClientUpgradePage").then((module) => ({ default: module.CreateClientUpgradePage })));
const StockEntryPage = lazy(() => import("../pages/stock-entry/StockEntryPage").then((module) => ({ default: module.StockEntryPage })));

const appRoutes = [
  {
    match: (path) => path.startsWith("/settings"),
    render: (data) => <SettingsPage data={data} />
  },
  {
    match: (path) => /^\/suppliers\/\d+\//.test(path),
    render: (data) => <MasterDataDetailPage data={data} type="suppliers" />
  },
  {
    match: (path) => path.startsWith("/suppliers/new"),
    render: (data) => <MasterDataDetailPage data={data} type="suppliers" isNew />
  },
  {
    match: (path) => path === "/suppliers/",
    render: (data) => <MasterDataListPage data={data} type="suppliers" />
  },
  {
    match: (path) => path === "/clients/merge/",
    render: (data) => <MergeClientsPage data={data} />
  },
  {
    match: (path) => /^\/clients\/\d+\//.test(path),
    render: (data) => <MasterDataDetailPage data={data} type="clients" />
  },
  {
    match: (path) => path.startsWith("/clients/new"),
    render: (data) => <MasterDataDetailPage data={data} type="clients" isNew />
  },
  {
    match: (path) => path === "/clients/",
    render: (data) => <MasterDataListPage data={data} type="clients" />
  },
  {
    match: (path) => path === "/employees/",
    render: (data) => <EmployeesPage data={data} />
  },
  {
    match: (path) => path.startsWith("/assets"),
    render: (data) => <PlaceholderPage data={data} title="Assets" />
  },
  {
    match: (path) => path.startsWith("/knowledge-base"),
    render: (data) => <PlaceholderPage data={data} title="Knowledge Base" />
  },
  {
    match: (path) => path === "/serial-lookup/",
    render: (data) => <SerialLookupPage data={data} />
  },
  {
    match: (path) => path === "/activity/",
    render: (data) => <ActivityLogPage data={data} />
  },
  {
    match: (path) => path === "/reports/",
    render: (data) => <ReportsPage data={data} />
  },
  {
    match: (path) => path === "/orders/",
    render: (data) => <OrdersBoardPage data={data} />
  },
  {
    match: (path) => /^\/operations\/client-requests\/\d+\//.test(path),
    render: (data) => <ClientRequestDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/client-requests/new"),
    render: (data) => <CreateClientRequestPage data={data} />
  },
  {
    match: (path) => path === "/operations/client-requests/",
    render: (data) => <ClientRequestsPage data={data} />
  },
  {
    match: (path) => path === "/operations/incoming-quotations/",
    render: (data) => <IncomingQuotationsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/receiving\/\d+\//.test(path),
    render: (data) => <ReceivingRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/receiving/new"),
    render: (data) => <StockEntryPage data={data} mode="receive" />
  },
  {
    match: (path) => path === "/operations/receiving/",
    render: (data) => <ReceivingRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/deliveries\/\d+\//.test(path),
    render: (data) => <DeliveryRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/deliveries/new"),
    render: (data) => <CreateDeliveryPage data={data} />
  },
  {
    match: (path) => path === "/operations/deliveries/",
    render: (data) => <DeliveryRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/reservations\/\d+\//.test(path),
    render: (data) => <ReservationRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/reservations/new"),
    render: (data) => <CreateReservationPage data={data} />
  },
  {
    match: (path) => path === "/operations/reservations/",
    render: (data) => <ReservationRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/upgrades\/\d+\//.test(path),
    render: (data) => <ClientUpgradeRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/upgrades/new"),
    render: (data) => <CreateClientUpgradePage data={data} />
  },
  {
    match: (path) => path === "/operations/upgrades/",
    render: (data) => <ClientUpgradeRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/updaters\/\d+\/rollout\//.test(path),
    render: (data) => <UpdaterRolloutPage data={data} />
  },
  {
    match: (path) => /^\/operations\/updaters\/\d+\//.test(path),
    render: (data) => <UpdaterDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/updaters/new"),
    render: (data) => <CreateUpdaterPage data={data} />
  },
  {
    match: (path) => path === "/operations/updaters/",
    render: (data) => <UpdaterRecordsPage data={data} />
  },
  {
    match: (path) => path === "/operations/pending/",
    render: (data) => <PendingActionsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/issues\/\d+\//.test(path),
    render: (data) => <IssueRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/issues/new"),
    render: (data) => <CreateIssuePage data={data} />
  },
  {
    match: (path) => path === "/operations/issues/",
    render: (data) => <IssueRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/repairs\/\d+\//.test(path),
    render: (data) => <RepairRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/repairs/new"),
    render: (data) => <CreateRepairPage data={data} />
  },
  {
    match: (path) => path === "/operations/repairs/",
    render: (data) => <RepairRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/removals\/\d+\//.test(path),
    render: (data) => <RemovalRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/removals/new"),
    render: (data) => <CreateRemovalPage data={data} />
  },
  {
    match: (path) => path === "/operations/removals/",
    render: (data) => <RemovalRecordsPage data={data} />
  },
  {
    match: (path) => /^\/operations\/client-returns\/\d+\//.test(path),
    render: (data) => <ClientReturnRecordDetailPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations/client-returns/new"),
    render: (data) => <CreateClientReturnPage data={data} />
  },
  {
    match: (path) => path === "/operations/client-returns/",
    render: (data) => <ClientReturnRecordsPage data={data} />
  },
  {
    match: (path) => path.startsWith("/operations"),
    render: (data) => <OperationsPage data={data} />
  },
  {
    match: (path) => path === "/inventory/groups/",
    render: (data) => <InventoryGroupsPage data={data} />
  },
  {
    match: (path) => path.startsWith("/inventory/products/new"),
    render: (data) => <AddProductPage data={data} />
  },
  {
    match: (path) => /^\/inventory\/products\/\d+\/edit\/?$/.test(path),
    render: (data) => <AddProductPage data={data} isNew={false} />
  },
  {
    match: (path) => /^\/inventory\/products\/\d+\//.test(path),
    render: (data) => <ProductDetailsPage data={data} />
  },
  {
    match: (path) => path.startsWith("/inventory/stock-units/new"),
    render: (data) => <StockEntryPage data={data} mode="add-unit" />
  },
  {
    match: (path) => path.startsWith("/inventory"),
    render: (data) => <InventoryPage data={data} />
  }
];

function findRoute(initialData) {
  const currentPath = initialData.currentPath || window.location.pathname;
  return appRoutes.find((candidate) => candidate.match(currentPath));
}

export async function loadPage(initialData) {
  if (initialData) {
    await findRoute(initialData)?.render(initialData).type.load?.();
  }
}

export default function AppRouter({ initialData }) {
  if (!initialData) {
    return (
      <div className="grid min-h-screen place-items-center bg-nexus-page text-white">
        BIM Nexus could not load dashboard data.
      </div>
    );
  }

  if (initialData.page?.type === "login") {
    return <LoginPage data={initialData.page} />;
  }

  if (initialData.page?.type === "password_setup") {
    return <PasswordSetupPage data={initialData.page} />;
  }

  const currentPath = initialData.currentPath || window.location.pathname;
  const route = findRoute(initialData);

  if (route) {
    return route.render(initialData);
  }

  if (currentPath && currentPath !== "/") {
    return <NotFoundPage data={initialData} />;
  }

  return <CommandCenter data={initialData} />;
}
