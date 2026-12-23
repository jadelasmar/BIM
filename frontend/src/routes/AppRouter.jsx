import { LoginPage, PasswordSetupPage } from "../pages/auth/AuthPages";
import { SettingsPage } from "../pages/admin/SettingsPage";
import { CommandCenter } from "../pages/command-center/CommandCenter";
import { AddProductPage } from "../pages/inventory/AddProductPage";
import { InventoryGroupsPage } from "../pages/inventory/InventoryGroupsPage";
import { InventoryPage } from "../pages/inventory/InventoryPage";
import { ProductDetailsPage } from "../pages/inventory/ProductDetailsPage";
import { SerialLookupPage } from "../pages/inventory/SerialLookupPage";
import { EmployeesPage } from "../pages/master-data/EmployeesPage";
import { MasterDataDetailPage } from "../pages/master-data/MasterDataDetailPage";
import { MasterDataListPage } from "../pages/master-data/MasterDataListPage";
import { MergeClientsPage } from "../pages/master-data/MergeClientsPage";
import { OperationsPage } from "../pages/operations/OperationsPage";
import { OrdersBoardPage } from "../pages/orders/OrdersBoardPage";
import { PendingActionsPage } from "../pages/operations/PendingActionsPage";
import { ClientRequestDetailPage } from "../pages/operations/client-requests/ClientRequestDetailPage";
import { ClientRequestsPage } from "../pages/operations/client-requests/ClientRequestsPage";
import { CreateClientRequestPage } from "../pages/operations/client-requests/CreateClientRequestPage";
import { IncomingQuotationsPage } from "../pages/operations/incoming-quotations/IncomingQuotationsPage";
import {
  ClientReturnRecordDetailPage
} from "../pages/operations/client-returns/ClientReturnRecordDetailPage";
import { ClientReturnRecordsPage } from "../pages/operations/client-returns/ClientReturnRecordsPage";
import { CreateClientReturnPage } from "../pages/operations/client-returns/CreateClientReturnPage";
import { CreateDeliveryPage } from "../pages/operations/deliveries/CreateDeliveryPage";
import { DeliveryRecordDetailPage } from "../pages/operations/deliveries/DeliveryRecordDetailPage";
import { DeliveryRecordsPage } from "../pages/operations/deliveries/DeliveryRecordsPage";
import { CreateIssuePage } from "../pages/operations/issues/CreateIssuePage";
import { IssueRecordDetailPage } from "../pages/operations/issues/IssueRecordDetailPage";
import { IssueRecordsPage } from "../pages/operations/issues/IssueRecordsPage";
import { ReceivingRecordDetailPage } from "../pages/operations/receiving/ReceivingRecordDetailPage";
import { ReceivingRecordsPage } from "../pages/operations/receiving/ReceivingRecordsPage";
import { CreateRemovalPage } from "../pages/operations/removals/CreateRemovalPage";
import { RemovalRecordDetailPage } from "../pages/operations/removals/RemovalRecordDetailPage";
import { RemovalRecordsPage } from "../pages/operations/removals/RemovalRecordsPage";
import { CreateRepairPage } from "../pages/operations/repairs/CreateRepairPage";
import { RepairRecordDetailPage } from "../pages/operations/repairs/RepairRecordDetailPage";
import { RepairRecordsPage } from "../pages/operations/repairs/RepairRecordsPage";
import { CreateReservationPage } from "../pages/operations/reservations/CreateReservationPage";
import { ReservationRecordDetailPage } from "../pages/operations/reservations/ReservationRecordDetailPage";
import { ReservationRecordsPage } from "../pages/operations/reservations/ReservationRecordsPage";
import { CreateUpdaterPage } from "../pages/operations/updaters/CreateUpdaterPage";
import { UpdaterDetailPage } from "../pages/operations/updaters/UpdaterDetailPage";
import { UpdaterRecordsPage } from "../pages/operations/updaters/UpdaterRecordsPage";
import { UpdaterRolloutPage } from "../pages/operations/updaters/UpdaterRolloutPage";
import { ClientUpgradeRecordDetailPage } from "../pages/operations/upgrades/ClientUpgradeRecordDetailPage";
import { ClientUpgradeRecordsPage } from "../pages/operations/upgrades/ClientUpgradeRecordsPage";
import { CreateClientUpgradePage } from "../pages/operations/upgrades/CreateClientUpgradePage";
import { StockEntryPage } from "../pages/stock-entry/StockEntryPage";
import { NotFoundPage } from "../pages/system/NotFoundPage";
import { PlaceholderPage } from "../pages/system/PlaceholderPage";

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
  const route = appRoutes.find((candidate) => candidate.match(currentPath));

  if (route) {
    return route.render(initialData);
  }

  if (currentPath && currentPath !== "/") {
    return <NotFoundPage data={initialData} />;
  }

  return <CommandCenter data={initialData} />;
}
