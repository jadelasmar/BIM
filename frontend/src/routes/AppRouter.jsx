import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Edit3, Package, Plus, RotateCcw, Save, X } from "../constants/icons";
import Icon from "../components/common/Icon";
import { Button, DateInput, EmptyState, ScanButton, SearchBar, useToast } from "../components/ui";
import { toneClasses, workflowMeta } from "../constants/uiRegistry";
import { LoginPage, PasswordSetupPage } from "../pages/auth/AuthPages";
import { formatCount, formatCurrency, formatDate, todayLocal } from "../utils/formatters";
import { ClientRequestTable } from "../components/client-requests/ClientRequestTable";
import { AvailableCount } from "../components/common/AvailableCount";
import { RecordHistory } from "../components/common/RecordHistory";
import { SearchableCreatableSelect } from "../components/common/SearchableCreatableSelect";
import { TableMessage, DetailRow, Status, PanelHeader, SectionTitle } from "../components/common/display";
import {
  FormSection,
  Field,
  TextInput,
  CompactField,
  SelectInput,
  SavingOverlay
} from "../components/common/forms";
import {
  productHref,
  EntityLink,
  ClientRequestLinksRow,
  RecordNumberLink,
  ClickableRow,
  partyHref,
  PartyLink
} from "../components/common/links";
import { KpiGrid } from "../components/dashboard/KpiGrid";
import { NeedsAttention } from "../components/dashboard/NeedsAttention";
import { Shell } from "../components/layout/Shell";
import {
  REPAIR_SOURCE_OPTIONS,
  usePartyLookups,
  internalPartyLabel,
  internalPartyPayload,
  InternalPartyPicker,
  supplierPayload,
  pendingNamedPartyCreator,
  ReservedForPicker,
  reservedForPayload,
  RepairSourcePicker,
  repairSourcePayload,
  repairVendorParty,
  reservedForSummary
} from "../components/party/partyPickers";
import { PrintNoteButton } from "../components/print/PrintNoteButton";
import { QuickAddProductModal } from "../components/product/QuickAddProductModal";
import { SignatureSection } from "../components/signature/SignatureSection";
import { groupSelectedUnits, groupGenericItems, ItemSerialText } from "../components/stock/genericUnits";
import {
  findUnitBySerial,
  buildUnitPickerRows,
  UnitPickerResults,
  SelectedUnitsTable
} from "../components/stock/unitPickers";
import {
  upgradeStatusLabel,
  upgradeTime,
  AddToCalendarLink,
  UpdaterLink,
  UpgradeTable
} from "../components/upgrades/UpgradeTable";
import { useUpgradeResource } from "../hooks/useUpgradeResource";
import { SettingsPage } from "../pages/admin/SettingsPage";
import { CommandCenter } from "../pages/command-center/CommandCenter";
import { AddProductPage } from "../pages/inventory/AddProductPage";
import { InventoryGroupsPage } from "../pages/inventory/InventoryGroupsPage";
import { InventoryPage } from "../pages/inventory/InventoryPage";
import { ProductDetailsPage } from "../pages/inventory/ProductDetailsPage";
import { MasterDataDetailPage } from "../pages/master-data/MasterDataDetailPage";
import { MasterDataListPage } from "../pages/master-data/MasterDataListPage";
import { StockEntryPage } from "../pages/stock-entry/StockEntryPage";
import { NotFoundPage } from "../pages/system/NotFoundPage";
import { PlaceholderPage } from "../pages/system/PlaceholderPage";
import { firstApiError } from "../utils/apiErrors";
import {
  CLIENT_REQUEST_STAGES,
  CLIENT_REQUEST_ALL_STAGES,
  CLIENT_REQUEST_OPEN_STAGES,
  CLIENT_REQUEST_FILTERS,
  CLIENT_REQUEST_ATTENTION_LABELS,
  CLIENT_REQUEST_NEXT_STEPS,
  clientRequestHref,
  clientRequestMatchesStage,
  sendClientRequest
} from "../utils/clientRequests";
import { navigateAfterDelay } from "../utils/navigation";
import {
  receivingStatus,
  isTemporaryAssignment,
  repairStatusLabel,
  issueStatusLabel,
  reservationStatusLabel,
  reservationStatusClass,
  clientReturnStatusLabel,
  clientReturnStatusClass,
  clientReturnResolutionLabel,
  deliveryStatusLabel,
  deliveryStatusClass
} from "../utils/recordStatus";
import { compareUpdaterNumbers, clientUpgradeClientPayload } from "../utils/upgrades";

// Stock workflows grouped by what they do, each with its live count (from the
// same dashboard providers as the Command Center: apps/stock/dashboard.py stat
// keys), plus the open work that needs attention.
const OPERATION_GROUPS = ["Stock in", "Stock out", "Holds & loans", "Repairs & returns", "Clients"];

function OperationsPage({ data }) {
  const enabled = (label) => data.quickActions.some((action) => action.label === label && action.enabled);
  const stats = Object.fromEntries(
    (data.dashboard?.sections || []).flatMap((section) => section.stats).map((stat) => [stat.key, stat])
  );
  const count = (key, suffix) => (stats[key] ? { value: stats[key].value, suffix, href: stats[key].href } : null);
  const openWork = (data.dashboard?.attention || []).filter((item) => item.module === "operations" || item.module === "clients");
  const openRequests = (data.dashboard?.sections || []).find((section) => section.key === "client_requests")?.headline;

  const workflows = [
    {
      group: "Stock in",
      title: "Receive Stock",
      detail: "Record supplier receipts with delivery or reference details.",
      href: data.routes.receiveStock,
      recordsHref: data.routes.receivingRecords,
      enabled: enabled("Receive Stock"),
      count: count("received_30_days", "received in the last 30 days"),
      ...workflowMeta.receive_stock
    },
    {
      group: "Stock in",
      title: "Add Unit",
      detail: "Create manual stock units from count or correction.",
      href: data.routes.addStockUnit,
      recordsHref: data.routes.inventory,
      enabled: enabled("Add Unit"),
      ...workflowMeta.add_stock_unit
    },
    {
      group: "Stock out",
      title: "Create Delivery",
      detail: "Dispatch available stock units.",
      href: data.routes.createDelivery,
      recordsHref: data.routes.deliveryRecords,
      enabled: enabled("Create Delivery"),
      count: count("deliveries", "deliveries so far"),
      ...workflowMeta.create_delivery
    },
    {
      group: "Stock out",
      title: "Remove Unit",
      detail: "Permanently remove a unit for damage, loss, theft, or write-off.",
      href: data.routes.createRemoval,
      recordsHref: data.routes.removalRecords,
      enabled: enabled("Remove Unit"),
      ...workflowMeta.create_removal
    },
    {
      group: "Holds & loans",
      title: "Create Reservation",
      detail: "Hold available units for a person, client, or job.",
      href: data.routes.createReservation,
      recordsHref: data.routes.reservationRecords,
      enabled: enabled("Create Reservation"),
      count: count("active_reservations", "active"),
      ...workflowMeta.create_reservation
    },
    {
      group: "Holds & loans",
      title: "Create Assignment",
      detail: "Assign available units to an employee, with a return date if they are coming back.",
      href: data.routes.createIssue,
      recordsHref: data.routes.issueRecords,
      enabled: enabled("Create Assignment"),
      count: count("active_assignments", "temporary, out now"),
      ...workflowMeta.create_issue
    },
    {
      group: "Repairs & returns",
      title: "Create Repair",
      detail: "Move available units into repair, testing, or diagnosis.",
      href: data.routes.createRepair,
      recordsHref: data.routes.repairRecords,
      enabled: enabled("Create Repair"),
      count: count("open_repairs", "open"),
      ...workflowMeta.create_repair
    },
    {
      group: "Repairs & returns",
      title: "Create Client Return",
      detail: "Record sold stock that came back from a client.",
      href: data.routes.createClientReturn,
      recordsHref: data.routes.clientReturnRecords,
      enabled: enabled("Create Client Return"),
      ...workflowMeta.create_client_return
    },
    {
      group: "Clients",
      title: "New Client Request",
      detail: "Track what a client asked for, from the email to the delivery.",
      href: data.routes.createClientRequest,
      recordsHref: data.routes.clientRequests,
      enabled: enabled("New Client Request"),
      count: openRequests ? { value: openRequests.value, suffix: openRequests.label, href: openRequests.href } : null,
      ...workflowMeta.create_client_request
    },
    {
      group: "Clients",
      title: "Add Client Upgrade",
      detail: "Track clients that need an upgrade and those already upgraded.",
      href: data.routes.createClientUpgrade,
      recordsHref: data.routes.clientUpgradeRecords,
      enabled: enabled("Add Client Upgrade"),
      count: count("upgrades_needed", "upgrades to do"),
      ...workflowMeta.create_client_upgrade
    },
    {
      group: "Clients",
      title: "Add Updater",
      detail: "Keep the catalogue of updaters and plan their rollout.",
      href: data.routes.createUpdater,
      recordsHref: data.routes.updaters,
      enabled: enabled("Add Updater"),
      count: count("updaters", "active"),
      ...workflowMeta.create_updater
    }
  ];
  const visibleWorkflows = workflows.filter((workflow) => workflow.enabled || !workflow.href);

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Operations</h1>
        <p className="bim-page-description">Open work first, then every stock workflow grouped by what it does.</p>
      </header>

      <NeedsAttention
        items={openWork}
        moreHref={data.routes.operationsPending}
        moreLabel="View all open reservations, temporary assignments and repairs"
      />

      {OPERATION_GROUPS.map((group) => {
        const groupWorkflows = visibleWorkflows.filter((workflow) => workflow.group === group);
        if (!groupWorkflows.length) return null;
        return (
          <section key={group} className="mt-6" aria-label={group}>
            <h2 className="bim-section-title mb-3">{group}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {groupWorkflows.map((workflow) => (
                <article
                  key={workflow.title}
                  className="flex min-w-0 flex-col rounded-lg border border-nexus-line bg-nexus-panel p-4 hover:border-[rgb(var(--bim-orange-focus-rgb)/80%)]"
                >
                  <div className="flex items-start gap-3">
                    <span className={`shrink-0 rounded-lg p-2.5 ${toneClasses[workflow.tone] || toneClasses.neutral}`}>
                      <Icon name={workflow.icon} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold text-white">{workflow.title}</h3>
                      <p className="mt-1 text-sm text-zinc-400">{workflow.detail}</p>
                    </div>
                  </div>
                  {workflow.count ? (
                    <a href={workflow.count.href} className="mt-3 text-sm text-zinc-400 hover:text-zinc-200">
                      <span className="text-lg font-bold text-white">{formatCount(workflow.count.value)}</span> {workflow.count.suffix}
                    </a>
                  ) : null}
                  <div className="mt-auto flex items-center gap-2 pt-4 text-sm font-semibold">
                    <a
                      href={workflow.href}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[rgb(var(--bim-orange-focus-rgb)/60%)] px-3 text-[var(--bim-orange-text)] hover:bg-nexus-panel2"
                    >
                      <Plus className="h-4 w-4" />
                      New
                    </a>
                    {workflow.recordsHref ? (
                      <a
                        href={workflow.recordsHref}
                        className="ml-auto inline-flex h-9 items-center gap-1 rounded-md px-2 text-zinc-400 hover:text-[var(--bim-orange-text)]"
                      >
                        Records
                        <ChevronRight className="h-4 w-4" />
                      </a>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </Shell>
  );
}

function ClientRequestsPage({ data }) {
  const canCreate = Boolean(data.permissions?.canCreateClientRequest);
  // Every filter lives in the URL, so it survives refresh and can be linked.
  const [initial] = useState(() => new URLSearchParams(window.location.search));
  const [query, setQuery] = useState(initial.get("q") || "");
  const [attention, setAttention] = useState(() =>
    CLIENT_REQUEST_ATTENTION_LABELS[initial.get("attention")] ? initial.get("attention") : ""
  );
  const [stage, setStage] = useState(() =>
    CLIENT_REQUEST_FILTERS.some(([key]) => key === initial.get("stage")) ? initial.get("stage") : "open"
  );
  const [handledBy, setHandledBy] = useState(initial.get("handled_by") || "");
  const [clientFilter, setClientFilter] = useState(initial.get("client") || "");
  const [mineOnly, setMineOnly] = useState(initial.get("mine") === "1");
  const endpoint = query.trim()
    ? `${data.api.clientRequests}?${new URLSearchParams({ q: query.trim() })}`
    : data.api.clientRequests;
  const { value, loading, error } = useUpgradeResource(endpoint, "Could not load client requests.");
  const records = value || [];

  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (stage !== "open") params.set("stage", stage);
    if (handledBy) params.set("handled_by", handledBy);
    if (clientFilter) params.set("client", clientFilter);
    if (mineOnly) params.set("mine", "1");
    if (attention) params.set("attention", attention);
    const search = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  }, [query, stage, handledBy, clientFilter, mineOnly, attention]);

  // Chip counts follow the other filters.
  const scope = records.filter(
    (record) =>
      (!mineOnly || record.handled_by_me) &&
      (!handledBy || String(record.handled_by) === handledBy) &&
      (!clientFilter || String(record.client) === clientFilter) &&
      (!attention || record.attention.includes(attention))
  );
  const countFor = Object.fromEntries(
    CLIENT_REQUEST_FILTERS.map(([key]) => [key, scope.filter((record) => clientRequestMatchesStage(record, key)).length])
  );
  const visible = scope.filter((record) => clientRequestMatchesStage(record, stage));
  // "Open" shows its five stages even when empty; other choices show what has rows.
  const groups = CLIENT_REQUEST_ALL_STAGES.map(([key, label]) => ({
    key,
    label,
    rows: visible.filter((record) => record.status === key)
  })).filter((group) => (stage === "open" ? CLIENT_REQUEST_OPEN_STAGES.includes(group.key) : group.rows.length));
  const myOpenCount = records.filter(
    (record) => record.handled_by_me && CLIENT_REQUEST_OPEN_STAGES.includes(record.status)
  ).length;

  // A value taken from the URL stays selectable even while no row carries it.
  const optionsFor = (idKey, nameKey, selected, fallback) => {
    const names = new Map(records.filter((record) => record[idKey]).map((record) => [String(record[idKey]), record[nameKey]]));
    if (selected && !names.has(selected)) names.set(selected, fallback);
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  };
  const hasActiveFilters =
    stage !== "open" || mineOnly || Boolean(handledBy || clientFilter || attention || query.trim());

  function clearFilters() {
    setStage("open");
    setMineOnly(false);
    setHandledBy("");
    setClientFilter("");
    setAttention("");
    setQuery("");
  }

  const chipClass = (active) =>
    `rounded-control border px-3 py-1.5 text-xs font-semibold ${
      active
        ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]"
        : "border-nexus-line text-zinc-400 hover:text-zinc-200"
    }`;

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Client Requests</h1>
          <p className="bim-page-description">What clients have asked for, from the email to the delivery.</p>
        </div>
        {canCreate ? (
          <Button as="a" href={data.routes.createClientRequest} variant="primary">
            <Plus className="h-4 w-4" />
            New Request
          </Button>
        ) : null}
      </header>

      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <SearchBar
              className="md:flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search number, client, reference, supplier, or PO number..."
            />
            <div className="grid gap-3 sm:grid-cols-2 md:w-96">
              <SelectInput value={handledBy} onChange={setHandledBy} options={optionsFor("handled_by", "handled_by_name", handledBy, "Selected user")} placeholder="Handled by anyone" />
              <SelectInput value={clientFilter} onChange={setClientFilter} options={optionsFor("client", "client_name", clientFilter, "Selected client")} placeholder="All clients" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {CLIENT_REQUEST_FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={stage === key} onClick={() => setStage(key)} className={chipClass(stage === key)}>
                {label} ({formatCount(countFor[key])})
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-nexus-line" aria-hidden="true" />
            <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly((current) => !current)} className={chipClass(mineOnly)}>
              Mine ({formatCount(myOpenCount)})
            </button>
            {attention ? (
              <button type="button" aria-pressed="true" onClick={() => setAttention("")} className={`${chipClass(true)} inline-flex items-center gap-1`}>
                {CLIENT_REQUEST_ATTENTION_LABELS[attention]}
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
            {hasActiveFilters ? (
              <button type="button" onClick={clearFilters} className="rounded-control px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:text-zinc-200">
                Clear filters
              </button>
            ) : null}
            <span className="ml-auto text-xs text-zinc-400">{visible.length} shown</span>
          </div>
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
        <ClientRequestTable
          groups={visible.length ? groups : []}
          loading={loading && !value}
          error={error}
          empty={
            hasActiveFilters
              ? { title: "No requests match these filters.", description: "Clear the filters to see the open requests." }
              : { title: "No open client requests.", description: "New Request starts tracking one from the client's email." }
          }
        />
      </section>
    </Shell>
  );
}

// Users a request can be handled by, plus whoever the record already has.
function useClientRequestHandlers(data, record) {
  const allowed = Boolean(data.permissions?.canCreateClientRequest || data.permissions?.canEditClientRequest);
  const users = useUpgradeResource(allowed ? data.api.clientRequestHandlers : "", "Could not load users.").value;
  const options = (users || []).map((user) => [String(user.id), user.name]);
  if (record?.handled_by && !options.some(([id]) => id === String(record.handled_by))) {
    options.push([String(record.handled_by), `${record.handled_by_name}${users ? " (unavailable)" : ""}`]);
  }
  return options;
}

function useProductCatalogue(data) {
  const [products, setProducts] = useState([]);
  const resource = useUpgradeResource(data.api.products, "Could not load products.");
  useEffect(() => {
    if (resource.value) setProducts(resource.value);
  }, [resource.value]);
  return { products, setProducts, loading: resource.loading };
}

function clientRequestLineFor(product) {
  return {
    product: product.id,
    name: product.display_name,
    sku: product.sku,
    available: product.available_units,
    quantity: 1
  };
}

function clientRequestLinePayload(lines) {
  if (!lines.length) throw new Error("Add at least one product.");
  return lines.map((line) => {
    const quantity = Number(line.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error(`Quantity must be at least 1 for ${line.name}.`);
    return { product: line.product, quantity };
  });
}

// The product lines of a request: search the catalogue, set quantities, and see
// what is in stock before anything is ordered.
function ClientRequestLinesEditor({ data, catalogue, lines, onChange }) {
  const [query, setQuery] = useState("");
  const [newProductOpen, setNewProductOpen] = useState(false);
  const { showSuccess } = useToast();
  const canCreateProduct = Boolean(data.permissions?.canCreateProduct);
  const added = new Set(lines.map((line) => line.product));
  const matches = catalogue.products
    .filter((product) => {
      const text = `${product.display_name} ${product.sku} ${product.barcode || ""}`.toLowerCase();
      return query && !added.has(product.id) && text.includes(query.toLowerCase());
    })
    .slice(0, 6);

  function addProduct(product) {
    if (!added.has(product.id)) onChange([...lines, clientRequestLineFor(product)]);
    setQuery("");
  }

  function handleScan(code) {
    const wanted = code.trim().toLowerCase();
    const exact = catalogue.products.filter((product) =>
      [product.barcode, product.sku].some((value) => String(value || "").trim().toLowerCase() === wanted)
    );
    if (exact.length === 1) {
      addProduct(exact[0]);
      showSuccess(`Added ${exact[0].display_name}.`);
    } else {
      setQuery(code);
    }
  }

  return (
    <>
      <div className="relative">
        <div className="flex flex-col gap-3 sm:flex-row">
          <SearchBar
            className="flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={handleScan}
            placeholder="Search product by name, SKU, or barcode..."
          />
          {canCreateProduct ? (
            <Button type="button" variant="outline" onClick={() => setNewProductOpen(true)}>
              <Plus className="h-4 w-4" />
              New Product
            </Button>
          ) : null}
        </div>
        {query && !matches.length && !catalogue.loading ? (
          <div className="absolute z-20 mt-2 w-full rounded-lg border border-nexus-line bg-nexus-panel px-4 py-3 text-sm text-zinc-400 shadow-2xl">
            No other product matches &quot;{query}&quot;.
          </div>
        ) : null}
        {matches.length ? (
          <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel shadow-2xl">
            {matches.map((product) => (
              <button
                key={product.id}
                onClick={() => addProduct(product)}
                type="button"
                className="flex w-full items-center justify-between gap-3 border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-white">{product.display_name}</span>
                  <span className="font-mono text-xs text-[var(--bim-orange-text)]">{product.sku}</span>
                  <AvailableCount available={product.available_units} total={product.total_units} className="ml-2" />
                </span>
                <Plus className="h-4 w-4 shrink-0 text-zinc-500" />
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mt-4 rounded-lg border border-dashed border-nexus-line bg-black/30">
        {lines.length ? (
          lines.map((line) => (
            <div key={line.product} className="flex items-start gap-3 border-b border-nexus-line p-4 last:border-b-0">
              <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">
                <div className="min-w-0 flex-[1_1_12rem]">
                  <p className="font-bold text-white">{line.name}</p>
                  <p className="mt-1 font-mono text-xs text-[var(--bim-orange-text)]">{line.sku}</p>
                  <AvailableCount available={line.available} className="mt-1 block" />
                </div>
                <div className="max-w-[8rem] flex-[1_1_6rem]">
                  <CompactField label="Quantity">
                    <TextInput
                      type="number"
                      value={line.quantity}
                      onChange={(quantity) =>
                        onChange(lines.map((other) => (other.product === line.product ? { ...other, quantity } : other)))
                      }
                    />
                  </CompactField>
                </div>
              </div>
              <button
                onClick={() => onChange(lines.filter((other) => other.product !== line.product))}
                type="button"
                className="shrink-0 text-zinc-500 hover:text-nexus-red"
                aria-label={`Remove ${line.name}`}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))
        ) : (
          <div className="grid min-h-36 place-items-center text-center text-sm text-zinc-400">
            Search above to add what the client asked for.
          </div>
        )}
      </div>

      {newProductOpen ? (
        <QuickAddProductModal
          data={data}
          initialName={query}
          onClose={() => setNewProductOpen(false)}
          onCreated={(product) => {
            catalogue.setProducts((current) => [...current, product]);
            addProduct(product);
            setNewProductOpen(false);
            showSuccess(`Product ${product.display_name} created and added.`);
          }}
        />
      ) : null}
    </>
  );
}

function CreateClientRequestPage({ data }) {
  const [form, setForm] = useState(() => ({
    requestDate: todayLocal(),
    client: new URLSearchParams(window.location.search).get("client") || "",
    reference: "",
    handledBy: "",
    notes: ""
  }));
  const partyLookups = usePartyLookups(data, { clients: true });
  const handlerOptions = useClientRequestHandlers(data, null);
  const catalogue = useProductCatalogue(data);
  const [lines, setLines] = useState([]);
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const clientName = partyLookups.clients.find((client) => String(client.id) === String(form.client))?.name;
  const totalUnits = lines.reduce((total, line) => total + Math.max(Number(line.quantity) || 0, 0), 0);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveRequest() {
    setSaving(true);
    try {
      if (!form.requestDate) throw new Error("Request Date is required.");
      if (!clientName) throw new Error("Choose the client.");
      const created = await sendClientRequest(
        data,
        data.api.clientRequests,
        {
          request_date: form.requestDate,
          ...clientUpgradeClientPayload(form.client, partyLookups.clients),
          reference: form.reference,
          handled_by: form.handledBy ? Number(form.handledBy) : null,
          notes: form.notes,
          line_inputs: clientRequestLinePayload(lines)
        },
        "Could not create the client request."
      );
      showSuccess(`Request ${created.request_number} created.`);
      navigateAfterDelay(clientRequestHref(created.id));
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">New Client Request</h1>
              <p className="bim-page-description">Start tracking what a client asked for. Stock is checked here, reserved on the next screen.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href={data.routes.clientRequests} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <Button type="button" variant="primary" disabled={saving} onClick={saveRequest}>
                <Save className="h-4 w-4" />
                Save Request
              </Button>
            </div>
          </header>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="clipboard" title="Request Information" subtitle="Who asked, when, and who is following it up.">
              <div className="grid gap-5">
                <Field label="Request Date" required>
                  <DateInput value={form.requestDate} onChange={(value) => updateField("requestDate", value)} />
                </Field>
                <SearchableCreatableSelect
                  label="Client"
                  required
                  value={form.client}
                  onChange={(value) => updateField("client", value)}
                  options={partyLookups.clients}
                  onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
                  placeholder="Search or create client..."
                />
                <Field label="Reference">
                  <TextInput value={form.reference} onChange={(value) => updateField("reference", value)} placeholder="For example the email subject" />
                </Field>
                <Field label="Handled By">
                  <SelectInput value={form.handledBy} onChange={(value) => updateField("handledBy", value)} options={handlerOptions} placeholder="Nobody yet" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Anything worth remembering" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Products" subtitle="What was asked for, with what is available now.">
              <ClientRequestLinesEditor data={data} catalogue={catalogue} lines={lines} onChange={setLines} />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Request Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Request Date" value={form.requestDate ? formatDate(form.requestDate) : "-"} />
              <DetailRow label="Client" value={clientName || "-"} strong />
              <DetailRow label="Reference" value={form.reference || "-"} />
              <DetailRow label="Handled By" value={handlerOptions.find(([id]) => id === form.handledBy)?.[1] || "-"} />
              <DetailRow label="Notes" value={form.notes || "-"} />
              <DetailRow label="Products" value={lines.length} strong />
              <DetailRow label="Total Units" value={totalUnits} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

// The request's journey: where it is, and what each stage recorded.
function ClientRequestStageTrack({ record }) {
  const position = CLIENT_REQUEST_STAGES.findIndex(([key]) => key === record.status);
  const date = (value) => (value ? formatDate(value) : "");
  const facts = {
    requested: [date(record.request_date)],
    waiting_po: [record.po_sent_date ? `Sent ${date(record.po_sent_date)}` : ""],
    po_approved: [date(record.po_approved_date), record.po_number ? `PO ${record.po_number}` : ""],
    ordered: [
      date(record.order_date),
      record.supplier ? <EntityLink href={`/suppliers/${record.supplier}/`}>{record.supplier_name}</EntityLink> : "",
      record.expected_date ? `Expected ${date(record.expected_date)}` : ""
    ],
    received: [date(record.received_date), record.received_date && record.filled_from_stock ? "Filled from stock" : ""],
    delivered: [date(record.delivered_date)]
  };
  const reached = {
    requested: true,
    waiting_po: Boolean(record.po_sent_date),
    po_approved: Boolean(record.po_approved_date),
    ordered: Boolean(record.order_date),
    received: Boolean(record.received_date),
    delivered: Boolean(record.delivered_date)
  };

  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4" aria-label="Stages">
      <ol className="grid gap-4 md:grid-cols-6 md:gap-2">
        {CLIENT_REQUEST_STAGES.map(([key, label], index) => {
          const current = record.status === key;
          const done = reached[key] && !current;
          // Stock on the shelf can take a request past the purchase stages.
          const skipped = !reached[key] && position > index;
          const bar = done || (current && key === "delivered") ? "bg-nexus-green" : current ? "bg-nexus-orange" : "bg-[var(--bim-card-border-neutral)] opacity-30";
          return (
            <li key={key} className="flex min-w-0 gap-3 md:block" aria-current={current ? "step" : undefined}>
              <span className={`block w-1 shrink-0 self-stretch rounded-full md:h-1 md:w-full ${bar}`} aria-hidden="true" />
              <div className="min-w-0 md:mt-2">
                <p className={`flex items-center gap-1.5 text-sm font-semibold ${current ? "text-[var(--bim-orange-text)]" : done ? "text-white" : "text-zinc-400"}`}>
                  {done ? <Check className="h-4 w-4 shrink-0 text-nexus-green" aria-hidden="true" /> : null}
                  {label}
                </p>
                {skipped ? <p className="text-xs text-zinc-400">Skipped</p> : null}
                {reached[key]
                  ? facts[key].filter(Boolean).map((fact, factIndex) => (
                      <p key={factIndex} className="break-words text-xs text-zinc-400">{fact}</p>
                    ))
                  : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// The one thing to do next, with only that stage's fields.
function ClientRequestNextStep({ data, record, busy, onAdvance }) {
  const step = CLIENT_REQUEST_NEXT_STEPS[record.status];
  const canEdit = Boolean(data.permissions?.canEditClientRequest);
  const [form, setForm] = useState({ date: todayLocal(), poNumber: "", supplier: "", expectedDate: "" });
  const partyLookups = usePartyLookups(data, { suppliers: true, enabled: canEdit && record.status === "po_approved" });
  const receiveHref = `${data.routes.receiveStock}?request=${record.id}`;
  const activeReservations = (record.reservations || []).filter((reservation) => reservation.status === "active");

  useEffect(() => {
    setForm({ date: todayLocal(), poNumber: "", supplier: "", expectedDate: "" });
  }, [record.status]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function submit() {
    const payload = { to_stage: step.toStage };
    if (step.toStage === "waiting_po") payload.po_sent_date = form.date || null;
    if (step.toStage === "po_approved") {
      payload.po_approved_date = form.date || null;
      payload.po_number = form.poNumber;
    }
    if (step.toStage === "ordered") {
      payload.order_date = form.date || null;
      Object.assign(payload, supplierPayload(form.supplier, partyLookups.suppliers, "supplier", "supplier_name_input"));
      payload.expected_date = form.expectedDate || null;
    }
    onAdvance(payload);
  }

  const receiveLink =
    data.permissions?.canReceiveFromRequest && ["po_approved", "ordered"].includes(record.status) ? (
      <Button as="a" href={receiveHref} variant={record.status === "ordered" ? "primary" : "outline"} className="w-full justify-center">
        <Icon name={workflowMeta.receive_stock.icon} className="h-4 w-4" />
        Receive Stock for This Request
      </Button>
    ) : null;

  if (record.status === "received") {
    return (
      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
        <h2 className="bim-section-title">Deliver to the Client</h2>
        <p className="mt-2 text-sm text-zinc-400">
          Create a delivery from each reservation. The request becomes Delivered when every unit has gone out.
        </p>
        {data.permissions?.canCreateDelivery
          ? activeReservations.map((reservation) => (
              <Button key={reservation.id} as="a" href={`/operations/deliveries/new/?reservation=${reservation.id}`} variant="primary" className="mt-3 w-full justify-center">
                <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                Deliver {reservation.reservation_number} ({formatCount(reservation.units)})
              </Button>
            ))
          : null}
      </section>
    );
  }
  if (record.status === "ordered") {
    return (
      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
        <h2 className="bim-section-title">Waiting for the Items</h2>
        <p className="mt-2 mb-4 text-sm text-zinc-400">
          Receive them in Receive Stock. They are reserved for {record.client_name} automatically.
        </p>
        {receiveLink}
      </section>
    );
  }
  if (!step || !canEdit) return null;

  const dateLabel = { waiting_po: "PO Sent Date", po_approved: "PO Approved Date", ordered: "Order Date" }[step.toStage];
  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
      <h2 className="bim-section-title">{step.title}</h2>
      <div className="mt-4 grid gap-4">
        <Field label={dateLabel} required>
          <DateInput value={form.date} onChange={(value) => updateField("date", value)} />
        </Field>
        {step.toStage === "po_approved" ? (
          <Field label="PO Number" required>
            <TextInput value={form.poNumber} onChange={(value) => updateField("poNumber", value)} placeholder="Accounting's purchase order number" />
          </Field>
        ) : null}
        {step.toStage === "ordered" ? (
          <>
            <SearchableCreatableSelect
              label="Supplier"
              required
              value={form.supplier}
              onChange={(value) => updateField("supplier", value)}
              options={partyLookups.suppliers}
              onCreate={pendingNamedPartyCreator(partyLookups.suppliers, partyLookups.setSuppliers)}
              placeholder="Search or create supplier..."
            />
            <Field label="Expected Date">
              <DateInput value={form.expectedDate} onChange={(value) => updateField("expectedDate", value)} />
            </Field>
          </>
        ) : null}
        <Button type="button" variant="primary" className="w-full justify-center" loading={busy} onClick={submit}>
          {step.action}
        </Button>
        {receiveLink}
      </div>
    </section>
  );
}

// Pick available units of one line's product to reserve for the client.
function ClientRequestReservePanel({ data, line, busy, onCancel, onReserve }) {
  const resource = useUpgradeResource(
    `${data.api.productUnits}?status=available&product=${line.product}`,
    "Could not load available stock units."
  );
  const units = resource.value || [];
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const { showError } = useToast();
  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  // Everything available is listed until a search narrows it.
  const rows = buildUnitPickerRows(units, selectedIds, query, { limit: 50, requireQuery: Boolean(query.trim()) });
  const remaining = line.outstanding - selectedUnits.length;

  function addUnits(newUnits) {
    if (remaining < 1) {
      showError(`${line.product_name} needs only ${line.outstanding}.`);
      return;
    }
    if (newUnits.length > remaining) showError(`Added ${remaining}: ${line.product_name} needs only ${line.outstanding}.`);
    setSelectedUnits((current) => [...current, ...newUnits.slice(0, remaining)]);
    setQuery("");
  }

  return (
    <section className="rounded-lg border border-[var(--bim-orange-focus)] bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="bim-section-title">Reserve from stock: {line.product_name}</h2>
          <p className="bim-page-description">
            Still needed: {formatCount(line.outstanding)}. Selected: {formatCount(selectedUnits.length)}.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>
      <div className="mt-4">
        <SearchBar
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onScan={(code) => {
            const match = findUnitBySerial(units, code);
            if (match && !selectedIds.has(match.id)) addUnits([match]);
            else setQuery(code);
          }}
          placeholder="Search or scan a serial number..."
        />
        {resource.loading ? <p className="mt-3 text-sm text-zinc-400">Loading available units...</p> : null}
        {resource.error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{resource.error}</p> : null}
        <UnitPickerResults
          rows={rows}
          className="mt-2 max-h-80 overflow-y-auto rounded-lg border border-nexus-line bg-nexus-panel"
          onAddGeneric={addUnits}
          renderUnit={(unit) => (
            <button
              key={unit.id}
              onClick={() => addUnits([unit])}
              type="button"
              className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
            >
              <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
              <Plus className="h-4 w-4 text-zinc-500" />
            </button>
          )}
        />
        <SelectedUnitsTable
          units={selectedUnits}
          onRemove={(unitId) => setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId))}
          emptyText="No units selected yet."
        />
        <Button
          type="button"
          variant="primary"
          className="mt-4"
          loading={busy}
          disabled={!selectedUnits.length}
          onClick={() => onReserve({ lines: [{ line: line.id, unit_ids: selectedUnits.map((unit) => unit.id) }] })}
        >
          Reserve {selectedUnits.length ? formatCount(selectedUnits.length) : ""} for the Client
        </Button>
      </div>
    </section>
  );
}

function ClientRequestLinesTable({ lines, canReserve, onReserve }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Products" />
      <div className="overflow-x-auto border-t border-nexus-line">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Requested</th>
              <th className="px-4 py-3 font-medium">Available Now</th>
              <th className="px-4 py-3 font-medium">Progress</th>
              {canReserve ? <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id} className="border-t border-nexus-line">
                <td className="px-4 py-4 font-semibold text-white">
                  <EntityLink href={productHref(line.product)}>{line.product_name}</EntityLink>
                  <p className="mt-1 font-mono text-xs text-zinc-400">{line.product_sku}</p>
                </td>
                <td className="px-4 py-4 text-zinc-200">{formatCount(line.quantity)}</td>
                <td className="px-4 py-4"><AvailableCount available={line.available_units} /></td>
                <td className="px-4 py-4 text-zinc-300">{line.progress}</td>
                {canReserve ? (
                  <td className="px-4 py-4 text-right">
                    {line.outstanding > 0 && line.available_units > 0 ? (
                      <Button type="button" variant="outline" className="whitespace-nowrap" onClick={() => onReserve(line.id)}>
                        <Icon name={workflowMeta.create_reservation.icon} className="h-4 w-4" />
                        Reserve from stock
                      </Button>
                    ) : null}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// One kind of record linked to the request. rows is null without permission.
function ClientRequestLinkedTable({ title, rows, numberKey, path, statusFor, emptyText, action }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title={title} />
      {rows?.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Record</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Units</th>
                <th className="px-4 py-3 font-medium">Status</th>
                {action ? <th className="relative px-4 py-3 font-medium"><span className="sr-only">Actions</span></th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const href = `${path}${row.id}/`;
                return (
                  <ClickableRow key={row.id} href={href} className="border-t border-nexus-line hover:bg-zinc-900/70">
                    <td className="px-4 py-3"><RecordNumberLink href={href}>{row[numberKey]}</RecordNumberLink></td>
                    <td className="whitespace-nowrap px-4 py-3 text-zinc-300">{formatDate(row.date)}</td>
                    <td className="px-4 py-3 text-zinc-300">{formatCount(row.units)}</td>
                    <td className="px-4 py-3">
                      <Status {...statusFor(row)} />
                    </td>
                    {action ? <td className="px-4 py-3 text-right">{action(row)}</td> : null}
                  </ClickableRow>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-4 text-sm text-zinc-400">
          {rows ? emptyText : "Your role cannot view these records."}
        </p>
      )}
    </section>
  );
}

// Every stage change, edit and linked record, oldest first. Rows saved by one
// action (same person, same moment) read as one entry.
function ClientRequestTimeline({ data, id, refreshKey }) {
  const { value, error } = useUpgradeResource(
    `${data.api.recordHistory}?type=client_request&id=${id}`,
    "Could not load the timeline.",
    refreshKey
  );
  const events = [];
  for (const change of [...(value || [])].reverse()) {
    const at = new Date(change.changed_at).getTime();
    const last = events[events.length - 1];
    if (last && last.by === change.changed_by_name && at - last.at < 500) {
      last.changes.push(change);
    } else {
      events.push({ key: change.id, at, by: change.changed_by_name, changes: [change] });
    }
  }
  const text = (raw) => (/^\d{4}-\d{2}-\d{2}$/.test(raw) ? formatDate(raw) : raw);

  return (
    <section className="mt-5 rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Timeline">
      <PanelHeader title="Timeline" />
      <div className="border-t border-nexus-line px-4 py-4">
        {error ? <p className="text-sm text-[var(--tone-red-text)]">{error}</p> : null}
        <ol className="space-y-4">
          {events.map((event) => (
            <li key={event.key} className="border-l-2 border-nexus-line pl-4">
              <p className="text-xs text-zinc-400">
                {new Date(event.changes[0].changed_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                {event.by ? ` by ${event.by}` : ""}
              </p>
              {event.changes.map((change) => (
                <p key={change.id} className="mt-1 break-words text-sm text-zinc-300">
                  <span className="font-semibold text-white">{change.field_label}:</span>{" "}
                  {!change.new_value ? (
                    <span className="text-zinc-400">removed (was {text(change.old_value)})</span>
                  ) : change.old_value ? (
                    <>
                      <span className="text-zinc-400">{text(change.old_value)}</span>
                      {" to "}
                      {text(change.new_value)}
                    </>
                  ) : (
                    text(change.new_value)
                  )}
                </p>
              ))}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// Edit the header, the products and the fields of stages already reached. Only
// what changed is sent.
function ClientRequestEditPanel({ data, record, busy, onSave, onCancel }) {
  const original = {
    requestDate: record.request_date || "",
    client: String(record.client),
    reference: record.reference || "",
    handledBy: record.handled_by ? String(record.handled_by) : "",
    poSentDate: record.po_sent_date || "",
    poApprovedDate: record.po_approved_date || "",
    poNumber: record.po_number || "",
    orderDate: record.order_date || "",
    supplier: record.supplier ? String(record.supplier) : "",
    expectedDate: record.expected_date || "",
    notes: record.notes || ""
  };
  const originalLines = record.lines.map((line) => ({
    product: line.product,
    name: line.product_name,
    sku: line.product_sku,
    available: line.available_units,
    quantity: line.quantity
  }));
  const [form, setForm] = useState(original);
  const [lines, setLines] = useState(originalLines);
  const partyLookups = usePartyLookups(data, { clients: true, suppliers: true });
  const handlerOptions = useClientRequestHandlers(data, record);
  const catalogue = useProductCatalogue(data);
  const { showError } = useToast();
  const isDelivered = record.status === "delivered";
  // The record's own client and supplier stay selectable while the lists load.
  const withCurrent = (list, id, name) =>
    id && !list.some((item) => item.id === id) ? [...list, { id, name }] : list;
  const clients = withCurrent(partyLookups.clients, record.client, record.client_name);
  const suppliers = withCurrent(partyLookups.suppliers, record.supplier, record.supplier_name);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function save() {
    try {
      const payload = {};
      const changed = (key) => form[key] !== original[key];
      const send = (key, field, required) => {
        if (!changed(key)) return;
        if (required && !form[key]) throw new Error(`${required} is required.`);
        payload[field] = form[key];
      };
      send("requestDate", "request_date", "Request Date");
      if (changed("client")) Object.assign(payload, clientUpgradeClientPayload(form.client, clients));
      send("reference", "reference");
      if (changed("handledBy")) payload.handled_by = form.handledBy ? Number(form.handledBy) : null;
      send("poSentDate", "po_sent_date", "PO Sent Date");
      send("poApprovedDate", "po_approved_date", "PO Approved Date");
      send("poNumber", "po_number", "PO Number");
      send("orderDate", "order_date", "Order Date");
      if (changed("supplier")) {
        if (!form.supplier) throw new Error("Supplier is required.");
        Object.assign(payload, supplierPayload(form.supplier, suppliers, "supplier", "supplier_name_input"));
      }
      if (changed("expectedDate")) {
        if (!form.expectedDate) throw new Error("A saved Expected Date cannot be cleared here. Step back to remove it.");
        payload.expected_date = form.expectedDate;
      }
      send("notes", "notes");
      const signature = (rows) => JSON.stringify(rows.map((line) => [line.product, Number(line.quantity)]));
      if (!isDelivered && signature(lines) !== signature(originalLines)) {
        payload.line_inputs = clientRequestLinePayload(lines);
      }
      onSave(payload);
    } catch (validationError) {
      showError(validationError.message);
    }
  }

  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="bim-section-title">Edit request</h2>
          <p className="bim-page-description">
            {isDelivered
              ? "A delivered request keeps its client and products."
              : "Stage fields appear once the request has reached that stage. Every change is logged."}
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Field label="Request Date" required>
          <DateInput value={form.requestDate} onChange={(value) => updateField("requestDate", value)} />
        </Field>
        <SearchableCreatableSelect
          label="Client"
          required
          disabled={isDelivered}
          value={form.client}
          onChange={(value) => updateField("client", value)}
          options={clients}
          onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
          placeholder="Search or create client..."
        />
        <Field label="Reference">
          <TextInput value={form.reference} onChange={(value) => updateField("reference", value)} />
        </Field>
        <Field label="Handled By">
          <SelectInput value={form.handledBy} onChange={(value) => updateField("handledBy", value)} options={handlerOptions} placeholder="Nobody" />
        </Field>
        {record.po_sent_date ? (
          <Field label="PO Sent Date" required>
            <DateInput value={form.poSentDate} onChange={(value) => updateField("poSentDate", value)} />
          </Field>
        ) : null}
        {record.po_approved_date ? (
          <>
            <Field label="PO Approved Date" required>
              <DateInput value={form.poApprovedDate} onChange={(value) => updateField("poApprovedDate", value)} />
            </Field>
            <Field label="PO Number" required>
              <TextInput value={form.poNumber} onChange={(value) => updateField("poNumber", value)} />
            </Field>
          </>
        ) : null}
        {record.order_date ? (
          <>
            <Field label="Order Date" required>
              <DateInput value={form.orderDate} onChange={(value) => updateField("orderDate", value)} />
            </Field>
            <SearchableCreatableSelect
              label="Supplier"
              required
              value={form.supplier}
              onChange={(value) => updateField("supplier", value)}
              options={suppliers}
              onCreate={pendingNamedPartyCreator(partyLookups.suppliers, partyLookups.setSuppliers)}
              placeholder="Search or create supplier..."
            />
            <Field label="Expected Date">
              <DateInput value={form.expectedDate} onChange={(value) => updateField("expectedDate", value)} />
            </Field>
          </>
        ) : null}
      </div>
      <div className="mt-5">
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} />
        </Field>
      </div>
      {isDelivered ? null : (
        <div className="mt-5">
          <h3 className="mb-3 text-sm font-semibold text-white">Products</h3>
          <ClientRequestLinesEditor data={data} catalogue={catalogue} lines={lines} onChange={setLines} />
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={busy} onClick={save}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

// Step back and Cancel: a reason, then a confirmation.
function ClientRequestReasonPanel({ title, description, label, confirmLabel, busy, onConfirm, onClose }) {
  const [reason, setReason] = useState("");
  const { showError } = useToast();
  return (
    <section className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
      <h2 className="text-sm font-bold text-[var(--tone-red-text)]">{title}</h2>
      <p className="mt-1 text-sm text-zinc-300">{description}</p>
      <div className="mt-4">
        <Field label={label} required>
          <TextInput value={reason} onChange={setReason} />
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button
          type="button"
          variant="danger"
          loading={busy}
          onClick={() => (reason.trim() ? onConfirm(reason) : showError(`Enter a ${label.toLowerCase()}.`))}
        >
          <RotateCcw className="h-4 w-4" />
          {confirmLabel}
        </Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </section>
  );
}

function ClientRequestDetailPage({ data }) {
  const requestId = (data.currentPath || window.location.pathname).match(/\/operations\/client-requests\/(\d+)\//)?.[1];
  const detailUrl = data.api.clientRequestDetail.replace("{id}", requestId);
  const [reloadKey, setReloadKey] = useState(0);
  const resource = useUpgradeResource(detailUrl, "Client request was not found.", reloadKey);
  // What is open under the header: "edit", "stepBack", "cancel" or a line id.
  const [panel, setPanel] = useState(null);
  const [busy, setBusy] = useState(false);
  const { showSuccess, showError } = useToast();
  const record = resource.value;

  async function act(action, body, successMessage, method = "POST") {
    setBusy(true);
    try {
      await sendClientRequest(
        data,
        action ? `${detailUrl}${action}/` : detailUrl,
        body,
        "Could not update the client request.",
        method
      );
      setPanel(null);
      showSuccess(successMessage);
      setReloadKey((current) => current + 1);
    } catch (actionError) {
      showError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  if (!record) {
    return (
      <Shell data={data}>
        <div className={`rounded-lg border p-6 ${resource.error ? "border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 text-[var(--tone-red-text)]" : "border-nexus-line bg-nexus-panel text-zinc-400"}`}>
          {resource.error || "Loading client request..."}
        </div>
      </Shell>
    );
  }

  const canEdit = Boolean(data.permissions?.canEditClientRequest);
  const isCancelled = record.status === "cancelled";
  const isOpen = CLIENT_REQUEST_OPEN_STAGES.includes(record.status);
  const canStepBack =
    Boolean(data.permissions?.canStepBackClientRequest) && ["waiting_po", "po_approved", "ordered"].includes(record.status);
  const canReserve = Boolean(data.permissions?.canReserveForClientRequest) && isOpen;
  const reserveLine = record.lines.find((line) => line.id === panel);
  const activeReservations = (record.reservations || []).filter((reservation) => reservation.status === "active");
  const toggle = (name) => setPanel((current) => (current === name ? null : name));

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <a href={data.routes.clientRequests} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to client requests
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.request_number}</h1>
            <Status status={record.status_label} statusClass={record.status} />
            {record.attention.map((name) => (
              <Status key={name} status={CLIENT_REQUEST_ATTENTION_LABELS[name]} statusClass="overdue" />
            ))}
          </div>
          <p className="bim-page-description">
            {record.client_name}
            {record.reference ? `: ${record.reference}` : ""}
          </p>
        </div>
        {!isCancelled && (canEdit || canStepBack) ? (
          <div className="flex flex-wrap items-center gap-3">
            {canEdit ? (
              <Button type="button" variant="outline" onClick={() => toggle("edit")}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
            {canStepBack ? (
              <Button type="button" variant="outline" onClick={() => toggle("stepBack")}>
                <RotateCcw className="h-4 w-4" />
                Step Back
              </Button>
            ) : null}
            {canEdit && isOpen ? (
              <Button type="button" variant="secondary" onClick={() => toggle("cancel")}>
                <X className="h-4 w-4" />
                Cancel Request
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      <div className="space-y-5">
        {panel === "edit" ? (
          <ClientRequestEditPanel
            data={data}
            record={record}
            busy={busy}
            onCancel={() => setPanel(null)}
            onSave={(payload) => act("", payload, "Request updated.", "PATCH")}
          />
        ) : null}
        {panel === "stepBack" && canStepBack ? (
          <ClientRequestReasonPanel
            title="Step back one stage"
            description="The current stage is undone and what it recorded is cleared. The reason is logged."
            label="Reason"
            confirmLabel="Step Back"
            busy={busy}
            onClose={() => setPanel(null)}
            onConfirm={(reason) => act("step-back", { reason }, "Request stepped back.")}
          />
        ) : null}
        {panel === "cancel" && isOpen ? (
          <ClientRequestReasonPanel
            title="Cancel this request"
            description={
              activeReservations.length
                ? `This releases ${activeReservations.map((reservation) => reservation.reservation_number).join(", ")}: the units go back to available stock.`
                : "The request is kept, marked as cancelled."
            }
            label="Cancellation reason"
            confirmLabel="Confirm Cancel"
            busy={busy}
            onClose={() => setPanel(null)}
            onConfirm={(cancel_reason) => act("cancel", { cancel_reason }, "Request cancelled.")}
          />
        ) : null}

        <ClientRequestStageTrack record={record} />

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-5">
            <ClientRequestLinesTable lines={record.lines} canReserve={canReserve} onReserve={setPanel} />
            {reserveLine && canReserve ? (
              <ClientRequestReservePanel
                key={reserveLine.id}
                data={data}
                line={reserveLine}
                busy={busy}
                onCancel={() => setPanel(null)}
                onReserve={(payload) => act("reserve", payload, "Units reserved for the client.")}
              />
            ) : null}

            <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
              <SectionTitle title="Request Details" />
              <dl className="mt-4 divide-y divide-nexus-line">
                <DetailRow label="Request Date" value={formatDate(record.request_date)} />
                <DetailRow label="Client" strong value={<EntityLink href={`/clients/${record.client}/`}>{record.client_name}</EntityLink>} />
                <DetailRow label="Reference" value={record.reference || "-"} />
                <DetailRow label="Handled By" value={record.handled_by_name || "-"} />
                <DetailRow label="Notes" value={record.notes || "-"} />
                {isCancelled ? <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} /> : null}
                {isCancelled ? <DetailRow label="Cancel Reason" value={record.cancel_reason || "-"} /> : null}
              </dl>
            </section>

            <ClientRequestLinkedTable
              title="Reservations"
              rows={record.reservations}
              numberKey="reservation_number"
              path="/operations/reservations/"
              statusFor={(row) => ({ status: reservationStatusLabel(row), statusClass: reservationStatusClass(row) })}
              emptyText="Nothing reserved for this request yet."
              action={
                data.permissions?.canCreateDelivery
                  ? (row) =>
                      row.status === "active" ? (
                        <Button as="a" href={`/operations/deliveries/new/?reservation=${row.id}`} variant="outline" className="whitespace-nowrap">
                          <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                          Create Delivery
                        </Button>
                      ) : null
                  : null
              }
            />
            <ClientRequestLinkedTable
              title="Receivings"
              rows={record.receivings}
              numberKey="receiving_number"
              path="/operations/receiving/"
              statusFor={(row) => receivingStatus({ status: row.status, isactive: true })}
              emptyText="Nothing received for this request."
            />
            <ClientRequestLinkedTable
              title="Deliveries"
              rows={record.deliveries}
              numberKey="delivery_number"
              path="/operations/deliveries/"
              statusFor={(row) => ({ status: deliveryStatusLabel(row), statusClass: deliveryStatusClass(row) })}
              emptyText="Nothing delivered yet."
            />
          </div>

          {/* The next step comes first when the columns stack on narrow screens. */}
          <aside className="order-first space-y-4 xl:order-none">
            <ClientRequestNextStep
              data={data}
              record={record}
              busy={busy}
              onAdvance={(payload) => act("advance", payload, "Request moved to the next stage.")}
            />
            <section className="rounded-lg border border-nexus-line bg-nexus-panel">
              <PanelHeader title="Request Summary" />
              <dl className="divide-y divide-nexus-line p-4">
                <DetailRow label="Reference" value={record.request_number} />
                <DetailRow label="Units Requested" value={formatCount(record.total_quantity)} strong />
                <DetailRow label="Added By" value={record.created_by_name || "-"} />
                <DetailRow label="Added On" value={formatDate(record.crdate)} />
              </dl>
            </section>
          </aside>
        </div>
      </div>
      <ClientRequestTimeline data={data} id={requestId} refreshKey={reloadKey} />
    </Shell>
  );
}

function ReceivingRecordsPage({ data }) {
  const canReceiveStock = Boolean(data.permissions?.canReceiveStock);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());

    async function loadReceivingRecords() {
      setLoading(true);
      setError("");
      try {
        const endpoint = params.toString()
          ? `${data.api.receivingRecords}?${params.toString()}`
          : data.api.receivingRecords;
        const response = await fetch(endpoint, { signal: controller.signal });

        if (!response.ok) {
          throw new Error("Could not load receiving records.");
        }

        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadReceivingRecords();
    return () => controller.abort();
  }, [data.api.receivingRecords, query]);

  const totalQuantity = records.reduce((sum, record) => sum + Number(record.total_quantity || 0), 0);
  const manualCount = records.filter((record) => !record.supplier_name).length;
  const recentRecord = records[0];
  const receivingKpis = [
    {
      label: "Receiving Records",
      value: formatCount(records.length),
      detail: "stock entry records",
      icon: "download",
      tone: "green"
    },
    {
      label: "Received Quantity",
      value: formatCount(totalQuantity),
      detail: "items recorded",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Supplier Sources",
      value: formatCount(records.length - manualCount),
      detail: `${formatCount(manualCount)} manual entries`,
      icon: "suppliers",
      tone: "purple"
    },
    {
      label: "Latest Receipt",
      value: recentRecord ? formatDate(recentRecord.received_date) : "-",
      detail: recentRecord?.receiving_number || "no receiving yet",
      icon: "clock",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Receiving Records</h1>
          <p className="bim-page-description">Review operational stock-entry records.</p>
        </div>
        {canReceiveStock ? (
          <Button as="a" href={data.routes.receiveStock} variant="primary">
            <Plus className="h-4 w-4" />
            Receive Stock
          </Button>
        ) : null}
      </header>

      <KpiGrid items={receivingKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search receiving number, supplier, purchase order, invoice, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <ReceivingRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function ReceivingRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Receiving</th>
              <th className="px-4 py-3 font-medium">Source</th>
              <th className="px-4 py-3 font-medium">Received Date</th>
              <th className="px-4 py-3 font-medium">Purchase Order # / Supplier Invoice #</th>
              <th className="px-4 py-3 font-medium">Items</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading receiving records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/receiving/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/receiving/${record.id}/`}>{record.receiving_number}</RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Created by {record.created_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-semibold text-white">
                      {record.supplier_name ? <EntityLink href={record.supplier ? `/suppliers/${record.supplier}/` : null}>{record.supplier_name}</EntityLink> : "Manual source"}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {record.supplier_name ? "Supplier receiving" : "Direct stock entry"}
                    </p>
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.received_date)}</td>
                  <td className="px-4 py-4 font-mono text-xs text-zinc-400">
                    {record.po_number ? <p>Purchase Order #: {record.po_number}</p> : null}
                    {record.supplier_invoice_number ? <p className="mt-1 text-zinc-500">Supplier Invoice #: {record.supplier_invoice_number}</p> : null}
                    {!record.po_number && !record.supplier_invoice_number ? <p>-</p> : null}
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_quantity || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <Status {...receivingStatus(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No receiving records yet."
                    description="Use Receive Stock to create the first operational receiving record."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReceivingRecordDetailPage({ data }) {
  const receivingId = (data.currentPath || window.location.pathname).match(/\/operations\/receiving\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionMessage, setCorrectionMessage] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    supplier: "",
    receivedDate: "",
    poNumber: "",
    supplierInvoiceNumber: "",
    notes: "",
    items: []
  });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();

  const isCancelled = record?.status === "cancelled" || record?.isactive === false;
  const canEditReceiving = Boolean(data.permissions?.canEditReceiving);
  const canCancelReceiving = Boolean(data.permissions?.canCancelReceiving);

  useEffect(() => {
    const controller = new AbortController();

    async function loadReceivingRecord() {
      setLoading(true);
      setError("");
      setNotFound(false);
      try {
        const endpoint = data.api.receivingRecordDetail.replace("{id}", receivingId);
        const [response, suppliersResponse] = await Promise.all([
          fetch(endpoint, { signal: controller.signal }),
          fetch(data.api.suppliers, { signal: controller.signal })
        ]);

        if (response.status === 404) {
          setNotFound(true);
          setRecord(null);
          return;
        }
        if (!response.ok) {
          throw new Error("Could not load receiving record.");
        }

        setRecord(await response.json());
        setSuppliers(suppliersResponse.ok ? await suppliersResponse.json() : []);
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadReceivingRecord();
    return () => controller.abort();
  }, [data.api.receivingRecordDetail, data.api.suppliers, receivingId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      supplier: record.supplier ? String(record.supplier) : "",
      receivedDate: record.received_date || "",
      poNumber: record.po_number || "",
      supplierInvoiceNumber: record.supplier_invoice_number || "",
      notes: record.notes || "",
      items: (record.items || []).map((item) => ({
        id: item.id,
        cost: item.cost || "0.00",
        notes: item.notes || ""
      }))
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  function updateCorrectionItem(itemId, field, value) {
    setCorrectionForm((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.id === itemId ? { ...item, [field]: value } : item
      )
    }));
  }

  async function saveCorrection() {
    if (!canEditReceiving) return;
    setSavingCorrection(true);
    setCorrectionError("");
    setCorrectionMessage("");
    try {
      const endpoint = data.api.receivingRecordDetail.replace("{id}", receivingId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          supplier: correctionForm.supplier || null,
          received_date: correctionForm.receivedDate,
          po_number: correctionForm.poNumber,
          supplier_invoice_number: correctionForm.supplierInvoiceNumber,
          notes: correctionForm.notes,
          items: correctionForm.items.map((item) => ({
            id: item.id,
            cost: item.cost || "0.00",
            notes: item.notes || ""
          }))
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update receiving record.");
      }
      setEditing(false);
      setCorrectionMessage("Receiving details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function cancelReceivingRecord() {
    if (!canCancelReceiving) return;
    setCancelling(true);
    setCorrectionMessage("");
    try {
      if (!cancelReason.trim()) {
        throw new Error("Enter a cancellation reason.");
      }
      const endpoint = data.api.receivingRecordDetail.replace("{id}", receivingId).replace(/\/$/, "/cancel/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ cancel_reason: cancelReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not cancel receiving record.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setCorrectionMessage("Receiving record cancelled. Linked available stock units were made inactive.");
      setReloadKey((current) => current + 1);
    } catch (cancelSaveError) {
      showError(cancelSaveError.message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.receivingRecords} className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            <ChevronRight className="h-4 w-4 rotate-180" />
            Back to Receiving Records
          </a>
          <h1 className="mt-3 bim-page-title">Receiving Record</h1>
          <p className="bim-page-description">Operational stock-entry detail.</p>
        </div>
        {record ? (
          <div className="flex flex-wrap items-center gap-3">
            <Status status={isCancelled ? "Cancelled" : "Recorded"} statusClass={isCancelled ? "inactive" : "received"} />
            <PrintNoteButton data={data} type="receiving" id={receivingId} record={record} />
            {!isCancelled && (canEditReceiving || canCancelReceiving) ? (
              <>
                {canEditReceiving ? (
                  <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                    <Edit3 className="h-4 w-4" />
                    Edit Details
                  </Button>
                ) : null}
                {canCancelReceiving ? (
                  <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                    <RotateCcw className="h-4 w-4" />
                    Cancel Record
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
      </header>

      {correctionMessage ? (
        <section className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/50%)] bg-green-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {correctionMessage}
        </section>
      ) : null}

      {loading ? (
        <section className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-sm text-zinc-500">
          Loading receiving record...
        </section>
      ) : error ? (
        <section className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-sm font-semibold text-[var(--tone-red-text)]">
          {error}
        </section>
      ) : notFound ? (
        <EmptyState
          className="rounded-lg border border-nexus-line bg-nexus-panel"
          title="Receiving record not found."
          description="The record may have been removed or you may not have access."
        />
      ) : record ? (
        <>
        {editing && canEditReceiving ? (
          <ReceivingCorrectionPanel
            form={correctionForm}
            suppliers={suppliers}
            items={record.items || []}
            saving={savingCorrection}
            error={correctionError}
            onFieldChange={updateCorrectionField}
            onItemChange={updateCorrectionItem}
            onCancel={() => {
              setEditing(false);
              setCorrectionError("");
            }}
            onSave={saveCorrection}
          />
        ) : null}

        {cancelOpen && canCancelReceiving ? (
          <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div>
                <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel receiving record</h2>
                <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
                  Cancellation is only allowed while linked stock units are still available and unused. Wrong product, quantity, or serial entries should be cancelled and recreated when safe.
                </p>
              </div>
              <Button type="button" variant="ghost" onClick={() => setCancelOpen(false)}>
                <X className="h-4 w-4" />
                Close
              </Button>
            </div>
            <div className="mt-4">
              <Field label="Cancellation reason" required>
                <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Explain the receiving mistake" />
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button type="button" variant="danger" loading={cancelling} onClick={cancelReceivingRecord}>
                <RotateCcw className="h-4 w-4" />
                Confirm Cancel
              </Button>
              <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
                Keep Record
              </Button>
            </div>
          </section>
        ) : null}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-5">
            <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <p className="bim-section-title">Receiving Number</p>
                  <h2 className="mt-2 font-mono text-2xl font-bold text-[var(--bim-orange-text)]">{record.receiving_number}</h2>
                </div>
                <div className="grid gap-3 text-sm md:min-w-48 md:text-right">
                  <div>
                    <p className="bim-helper-text">Received Date</p>
                    <p className="mt-1 text-zinc-300">{formatDate(record.received_date)}</p>
                  </div>
                  <div>
                    <p className="bim-helper-text">Purchase Order #</p>
                    <p className="mt-1 font-mono text-xs text-zinc-300">{record.po_number || "No purchase order"}</p>
                  </div>
                </div>
              </div>

              <dl className="mt-5 grid gap-4 md:grid-cols-2">
                <DetailRow label="Source" value={record.supplier_name ? <EntityLink href={record.supplier ? `/suppliers/${record.supplier}/` : null}>{record.supplier_name}</EntityLink> : "Manual source"} strong />
                <DetailRow label="Received Date" value={formatDate(record.received_date)} />
                <DetailRow label="Purchase Order #" value={record.po_number || "-"} />
                <DetailRow label="Supplier Invoice #" value={record.supplier_invoice_number || "-"} />
                <ClientRequestLinksRow requests={record.client_requests} />
                <DetailRow label="Created By" value={record.created_by_name || "-"} />
                <DetailRow label="Total Quantity" value={formatCount(record.total_quantity || 0)} highlight />
                <DetailRow label="Status" value={isCancelled ? "Cancelled" : "Recorded"} />
              </dl>

              {record.notes ? (
                <div className="mt-5 rounded-lg border border-nexus-line bg-nexus-panel2 p-4">
                  <p className="bim-helper-text">Notes</p>
                  <p className="mt-2 text-sm text-zinc-300">{record.notes}</p>
                </div>
              ) : null}
            </section>

            <ReceivingItemsTable items={record.items || []} />
          </div>

          <aside className="rounded-lg border border-nexus-line bg-nexus-panel p-4 xl:sticky xl:top-5 xl:self-start">
            <h2 className="bim-section-title">Activity</h2>
            <div className="mt-4 space-y-3 text-sm">
              <DetailRow label="Record Status" value={isCancelled ? "Cancelled" : "Recorded"} highlight />
              <DetailRow label="Created" value={formatDate(record.crdate)} />
              <DetailRow label="Item Lines" value={formatCount(record.items?.length || 0)} />
              <DetailRow
                label="Reference Cost"
                value={formatCurrency(
                  (record.items || []).reduce(
                    (total, item) => total + (Number(item.quantity) || 0) * (Number(item.cost) || 0),
                    0
                  )
                )}
              />
              {isCancelled ? (
                <>
                  <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} />
                  <DetailRow label="Reason" value={record.cancel_reason || "-"} />
                </>
              ) : null}
            </div>
          </aside>
        </div>
        </>
      ) : null}
      <SignatureSection data={data} type="receiving" id={receivingId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="receiving" id={receivingId} refreshKey={reloadKey} />
    </Shell>
  );
}

function ReceivingCorrectionPanel({
  form,
  suppliers,
  items,
  saving,
  error,
  onFieldChange,
  onItemChange,
  onCancel,
  onSave
}) {
  return (
    <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit receiving details</h2>
          <p className="bim-page-description">
            Safe edits are limited to supplier, purchase order #, supplier invoice #, date, notes, line cost, and line notes. For wrong product, quantity, or serial, cancel and recreate the record when the linked units are still unused.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Field label="Supplier">
          <SelectInput
            value={form.supplier}
            onChange={(value) => onFieldChange("supplier", value)}
            options={suppliers.map((supplier) => [supplier.id, supplier.name])}
            placeholder="Manual source"
          />
        </Field>
        <Field label="Received Date">
          <DateInput value={form.receivedDate} onChange={(value) => onFieldChange("receivedDate", value)} />
        </Field>
        <Field label="Purchase Order #">
          <TextInput value={form.poNumber} onChange={(value) => onFieldChange("poNumber", value)} placeholder="Purchase order #" />
        </Field>
        <Field label="Supplier Invoice #">
          <TextInput value={form.supplierInvoiceNumber} onChange={(value) => onFieldChange("supplierInvoiceNumber", value)} placeholder="Supplier invoice #" />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} placeholder="Receiving notes" />
        </Field>
      </div>

      {items.length ? (
        <div className="mt-5 overflow-hidden rounded-lg border border-nexus-line">
          <div className="grid gap-3 bg-zinc-800/80 px-4 py-3 bim-label md:grid-cols-[minmax(0,1fr)_130px_minmax(0,1fr)]">
            <span>Line</span>
            <span>Cost</span>
            <span>Notes</span>
          </div>
          {groupGenericItems(items).map((group) => {
            const item = group.item;
            const formItem = form.items.find((entry) => entry.id === item.id) || {};
            const editAll = (field, value) => group.items.forEach((member) => onItemChange(member.id, field, value));
            return (
              <div key={group.key} className="grid gap-3 border-t border-nexus-line p-4 md:grid-cols-[minmax(0,1fr)_130px_minmax(0,1fr)]">
                <div>
                  <p className="font-semibold text-white">{item.product_name}</p>
                  <p className="mt-1 font-mono text-xs text-zinc-500"><ItemSerialText entry={group} fallback="No serial" /></p>
                </div>
                <TextInput value={formItem.cost || "0.00"} onChange={(value) => editAll("cost", value)} />
                <TextInput value={formItem.notes || ""} onChange={(value) => editAll("notes", value)} placeholder="Line notes" />
              </div>
            );
          })}
        </div>
      ) : null}

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function ReceivingItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Received Items" badge={formatCount(items.length)} />
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Quantity</th>
              <th className="px-4 py-3 font-medium">Serial / Unit</th>
              <th className="px-4 py-3 font-medium">Reference Cost</th>
              <th className="px-4 py-3 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody>
            {items.length ? (
              groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line">
                  <td className="px-4 py-4">
                    <p className="font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></p>
                    <p className="mt-1 font-mono text-xs text-zinc-500">{item.product_sku || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-bold text-white">
                    {formatCount(entry.items.reduce((total, member) => total + (member.quantity || 0), 0))}
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {entry.generic
                        ? `${formatCount(entry.count)} units linked`
                        : item.product_unit ? `Unit #${item.product_unit}` : "No unit link"}
                    </p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="text-xs text-zinc-300">{formatCurrency(item.cost)}</p>
                    <p className="mt-1 text-xs text-zinc-500">Reference cost only</p>
                  </td>
                  <td className="px-4 py-4 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="5">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No item lines on this record."
                    description="This receiving record has no active item rows."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReservationRecordsPage({ data }) {
  const canCreateReservation = Boolean(data.permissions?.canCreateReservation);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadReservations() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.reservations}?${params.toString()}`
          : data.api.reservations;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load reservation records.");
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadReservations();
    return () => controller.abort();
  }, [data.api.reservations, query]);

  const activeCount = records.filter((record) => record.status === "active").length;
  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const latestRecord = records[0];
  const reservationKpis = [
    {
      label: "Reservations",
      value: formatCount(records.length),
      detail: "operational hold records",
      icon: "clock-3",
      tone: "warning"
    },
    {
      label: "Active Holds",
      value: formatCount(activeCount),
      detail: "not yet released",
      icon: "box",
      tone: "orange"
    },
    {
      label: "Reserved Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Latest Reservation",
      value: latestRecord ? formatDate(latestRecord.reserved_at) : "-",
      detail: latestRecord?.reservation_number || "no reservations yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Reservation Records</h1>
          <p className="bim-page-description">Hold available stock for upcoming work without delivering it.</p>
        </div>
        {canCreateReservation ? (
          <Button as="a" href={data.routes.createReservation} variant="primary">
            <Plus className="h-4 w-4" />
            Create Reservation
          </Button>
        ) : null}
      </header>

      <KpiGrid items={reservationKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search reservation number, reserved for, reason, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <ReservationRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

// Everything on the Command Center "Pending Actions" card, in one place: the
// active reservations, temporary assignments and repairs, newest work that needs
// attention first (overdue assignments, repairs with no supplier).
function PendingActionsPage({ data }) {
  const [sections, setSections] = useState({
    reservations: { records: [], loading: true, error: "" },
    issues: { records: [], loading: true, error: "" },
    repairs: { records: [], loading: true, error: "" }
  });

  useEffect(() => {
    const controller = new AbortController();
    const sources = [
      ["reservations", data.api.reservations, "reservation records"],
      ["issues", data.api.issues, "assignment records", isTemporaryAssignment],
      ["repairs", data.api.repairs, "repair records"]
    ];

    sources.forEach(async ([key, url, label, isPending = (record) => record.status === "active"]) => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (response.status === 403) {
          setSections((current) => ({ ...current, [key]: { records: [], loading: false, error: "", hidden: true } }));
          return;
        }
        if (!response.ok) throw new Error(`Could not load ${label}.`);
        const records = (await response.json()).filter(isPending);
        setSections((current) => ({ ...current, [key]: { records, loading: false, error: "" } }));
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setSections((current) => ({ ...current, [key]: { records: [], loading: false, error: loadError.message } }));
        }
      }
    });

    return () => controller.abort();
  }, [data.api.reservations, data.api.issues, data.api.repairs]);

  const issueRecords = [...sections.issues.records].sort((a, b) => Number(Boolean(b.is_overdue)) - Number(Boolean(a.is_overdue)));
  const repairRecords = [...sections.repairs.records].sort((a, b) => Number(!b.vendor) - Number(!a.vendor));
  const overdueCount = issueRecords.filter((record) => record.is_overdue).length;
  const noVendorCount = repairRecords.filter((record) => !record.vendor).length;
  const blocks = [
    {
      key: "reservations",
      title: "Active Reservations",
      detail: "Held stock that has not been delivered or released yet.",
      href: "/operations/reservations/",
      section: sections.reservations,
      table: <ReservationRecordsTable records={sections.reservations.records} loading={sections.reservations.loading} error={sections.reservations.error} />
    },
    {
      key: "issues",
      title: "Temporary Assignments",
      detail: overdueCount ? `${formatCount(overdueCount)} overdue, shown first.` : "Units lent to staff with a return date, not returned yet.",
      href: "/operations/issues/",
      section: sections.issues,
      table: (
        <IssueRecordsTable
          records={issueRecords}
          loading={sections.issues.loading}
          error={sections.issues.error}
          emptyTitle="No temporary assignments are open."
          emptyDescription="Assignments with no expected return date are not pending work."
        />
      )
    },
    {
      key: "repairs",
      title: "Active Repairs",
      detail: noVendorCount ? `${formatCount(noVendorCount)} without a supplier, shown first.` : "Units still at repair that have not been resolved.",
      href: "/operations/repairs/",
      section: sections.repairs,
      table: <RepairRecordsTable records={repairRecords} loading={sections.repairs.loading} error={sections.repairs.error} />
    }
  ].filter((block) => !block.section.hidden);

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <a href={data.routes.operations || "/operations/"} className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
          <ChevronRight className="h-4 w-4 rotate-180" />
          Back to Operations
        </a>
        <h1 className="mt-3 bim-page-title">Pending Actions</h1>
        <p className="bim-page-description">Open jobs that still need to be delivered, returned, or resolved.</p>
      </header>

      {blocks.map((block) => (
        <section key={block.key} className="mb-8">
          <div className="flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 className="bim-section-title">
                {block.title} ({block.section.loading ? "-" : formatCount(block.section.records.length)})
              </h2>
              <p className="bim-helper-text mt-1">{block.detail}</p>
            </div>
            <a href={block.href} className="text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
              View all records
            </a>
          </div>
          {block.table}
        </section>
      ))}
    </Shell>
  );
}

function ReservationRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Reservation</th>
              <th className="px-4 py-3 font-medium">Reserved For</th>
              <th className="px-4 py-3 font-medium">Reserved Date</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading reservation records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/reservations/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/reservations/${record.id}/`}>
                      {record.reservation_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Reserved by {record.reserved_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-white">
                    <PartyLink party={record.reserved_for_party} />
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.reserved_at)}</td>
                  <td className="px-4 py-4 text-zinc-300">{record.reason || "-"}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <Status status={reservationStatusLabel(record)} statusClass={reservationStatusClass(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No reservation records yet."
                    description="Create Reservation will hold available stock without delivering it."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReservationRecordDetailPage({ data }) {
  const reservationId = (data.currentPath || window.location.pathname).match(/\/operations\/reservations\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [releaseReason, setReleaseReason] = useState("");
  const [releasing, setReleasing] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    reservedForType: "client",
    reservedForValue: "",
    reason: "",
    notes: ""
  });
  const { showError } = useToast();
  const canReleaseReservation = Boolean(data.permissions?.canReleaseReservation);
  const canEditReservation = Boolean(data.permissions?.canEditReservation);
  const canCreateDelivery = Boolean(data.permissions?.canCreateDelivery);
  const partyLookups = usePartyLookups(data, {
    clients: true,
    suppliers: true,
    internalParties: true,
    enabled: editing
  });

  useEffect(() => {
    const controller = new AbortController();

    async function loadReservation() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.reservationDetail.replace("{id}", reservationId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Reservation record was not found." : "Could not load reservation record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadReservation();
    return () => controller.abort();
  }, [data.api.reservationDetail, reservationId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      reservedForType: record.reserved_for_type || "client",
      reservedForValue: String(
        record.reserved_for_client || record.reserved_for_supplier || record.reserved_for_internal || ""
      ),
      reason: record.reason || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveReservationCorrection() {
    if (!canEditReservation) return;
    setSavingCorrection(true);
    setCorrectionError("");
    try {
      const endpoint = data.api.reservationDetail.replace("{id}", reservationId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...reservedForPayload(
            correctionForm.reservedForType,
            correctionForm.reservedForValue,
            partyLookups
          ),
          reason: correctionForm.reason,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update reservation record.");
      }
      setEditing(false);
      setMessage("Reservation details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function releaseReservation() {
    if (!canReleaseReservation) return;
    setReleasing(true);
    setMessage("");
    try {
      if (!releaseReason.trim()) {
        throw new Error("Enter a release reason.");
      }
      const endpoint = data.api.reservationDetail.replace("{id}", reservationId).replace(/\/$/, "/release/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ release_reason: releaseReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not release reservation.");
      }
      setReleaseReason("");
      setMessage("Reservation released. Linked reserved units were moved back to available stock.");
      setReloadKey((current) => current + 1);
    } catch (releaseSaveError) {
      showError(releaseSaveError.message);
    } finally {
      setReleasing(false);
    }
  }

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading reservation record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Reservation record was not found."}
        </div>
      </Shell>
    );
  }

  const isActive = record.status === "active";
  const canDeliverReservation = canCreateDelivery && isActive && record.reserved_for_type === "client";
  // Staff items are assigned, never delivered. Assigning also releases the hold,
  // so it needs both sets of permissions.
  const canAssignReservation =
    Boolean(data.permissions?.canCreateIssue) && canReleaseReservation && isActive && record.reserved_for_type === "internal";
  const nextStep = {
    client: {
      description: "Deliver reserved stock to the client directly, or release it back to available stock.",
      releaseHint: " To sell them to the client, use Create Delivery instead."
    },
    internal: {
      description: "Assign reserved stock to the employee, or release it back to available stock.",
      releaseHint: " To hand them to the employee, use Assign instead."
    }
  }[record.reserved_for_type] || {
    description: "Release reserved stock back to available stock when the hold is no longer needed.",
    releaseHint: ""
  };

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/reservations/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to reservations
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.reservation_number}</h1>
            <Status status={reservationStatusLabel(record)} statusClass={reservationStatusClass(record)} />
          </div>
          <p className="bim-page-description">{nextStep.description}</p>
        </div>
        {isActive && (canEditReservation || canDeliverReservation || canAssignReservation) ? (
          <div className="flex flex-wrap items-center gap-3">
            {canDeliverReservation ? (
              <Button as="a" href={`/operations/deliveries/new/?reservation=${record.id}`} variant="outline">
                <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                Create Delivery
              </Button>
            ) : null}
            {canAssignReservation ? (
              <Button as="a" href={`/operations/issues/new/?reservation=${record.id}`} variant="outline">
                <Icon name={workflowMeta.create_issue.icon} className="h-4 w-4" />
                Assign
              </Button>
            ) : null}
            {canEditReservation ? (
              <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {editing && canEditReservation ? (
            <ReservationCorrectionPanel
              form={correctionForm}
              lookups={partyLookups}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveReservationCorrection}
            />
          ) : null}

          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Reservation Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Reserved Date" value={formatDate(record.reserved_at)} />
              <DetailRow label="Reserved For" value={<PartyLink party={record.reserved_for_party} />} />
              <DetailRow label="Reason" value={record.reason || "-"} />
              <ClientRequestLinksRow requests={record.client_requests} />
              <DetailRow label="Reserved By" value={record.reserved_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
              {record.released_at ? <DetailRow label="Released Date" value={formatDate(record.released_at)} /> : null}
              {record.release_reason ? <DetailRow label="Release Reason" value={record.release_reason} /> : null}
              {record.delivery ? (
                <DetailRow
                  label="Delivery"
                  value={
                    <a href={`/operations/deliveries/${record.delivery.id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                      {record.delivery.delivery_number}
                    </a>
                  }
                />
              ) : null}
              {record.assignment ? (
                <DetailRow
                  label="Assignment"
                  value={
                    <a href={`/operations/issues/${record.assignment.id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                      {record.assignment.issue_number}
                    </a>
                  }
                />
              ) : null}
            </dl>
          </section>

          <ReservationItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Reservation Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.reservation_number} />
              <DetailRow label="Status" value={reservationStatusLabel(record)} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>

          {canReleaseReservation ? (
          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
            <h2 className="bim-section-title">Release Reservation</h2>
            <p className="mt-3 text-sm text-zinc-500">
              Release only when this hold is no longer needed. Units return to available stock.{nextStep.releaseHint}
            </p>
            <div className="mt-4">
              <Field label="Release Reason" required>
                <TextInput
                  value={releaseReason}
                  onChange={setReleaseReason}
                  placeholder="Why is this reservation being released?"
                  disabled={!isActive}
                />
              </Field>
            </div>
            <Button type="button" onClick={releaseReservation} disabled={!isActive || releasing} className="mt-4 w-full" variant="primary">
              <RotateCcw className="h-4 w-4" />
              {releasing ? "Releasing..." : "Release Reservation"}
            </Button>
          </section>
          ) : null}
        </aside>
      </div>
      <RecordHistory data={data} type="reservation" id={reservationId} refreshKey={reloadKey} />
    </Shell>
  );
}

function ReservationCorrectionPanel({ form, lookups, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit reservation details</h2>
          <p className="bim-page-description">
            Safe edits are limited to who it is reserved for, reason, and notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <ReservedForPicker
          type={form.reservedForType}
          onTypeChange={(value) => onFieldChange("reservedForType", value)}
          value={form.reservedForValue}
          onValueChange={(value) => onFieldChange("reservedForValue", value)}
          clients={lookups.clients}
          suppliers={lookups.suppliers}
          internalParties={lookups.internalParties}
          setInternalParties={lookups.setInternalParties}
          setClients={lookups.setClients}
          setSuppliers={lookups.setSuppliers}
        />
        <Field label="Reason">
          <TextInput value={form.reason} onChange={(value) => onFieldChange("reason", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function ReservationItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Reserved Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Unit ID</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No reserved units are linked to this record.
        </p>
      )}
    </section>
  );
}

function CreateReservationPage({ data }) {
  const [form, setForm] = useState({
    reservedForType: "client",
    reservedForValue: "",
    reason: "",
    notes: ""
  });
  const partyLookups = usePartyLookups(data, { clients: true, suppliers: true, internalParties: true });
  const [units, setUnits] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const response = await fetch(`${data.api.productUnits}?status=available`, {
        signal: controller.signal
      });
      setUnits(response.ok ? await response.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load available stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.productUnits]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveReservation() {
    setSaving(true);
    try {
      if (!form.reservedForValue || !selectedUnits.length) {
        throw new Error("Who the stock is reserved for and at least one available stock unit are required.");
      }

      const response = await fetch(data.api.reservations, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...reservedForPayload(form.reservedForType, form.reservedForValue, partyLookups),
          reason: form.reason,
          notes: form.notes,
          unit_ids: selectedUnits.map((unit) => unit.id)
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create reservation.");
      }

      const created = await response.json();
      showSuccess("Reservation created.");
      navigateAfterDelay(created.id ? `/operations/reservations/${created.id}/` : data.routes.reservationRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Create Reservation</h1>
              <p className="bim-page-description">Hold available stock without delivering it.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/reservations/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveReservation} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="clock-3" className="h-4 w-4" />
                Save Reservation
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="clock-3" title="Reservation Information" subtitle="Operational hold details for selected stock units.">
              <div className="grid gap-5">
                <ReservedForPicker
                  type={form.reservedForType}
                  onTypeChange={(value) => updateField("reservedForType", value)}
                  value={form.reservedForValue}
                  onValueChange={(value) => updateField("reservedForValue", value)}
                  clients={partyLookups.clients}
                  suppliers={partyLookups.suppliers}
                  internalParties={partyLookups.internalParties}
                  setInternalParties={partyLookups.setInternalParties}
                  setClients={partyLookups.setClients}
                  setSuppliers={partyLookups.setSuppliers}
                />
                <Field label="Reason">
                  <TextInput value={form.reason} onChange={(value) => updateField("reason", value)} placeholder="Why this stock is being held" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Available Units" subtitle="Only active available units can be reserved.">
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search product, SKU, barcode, or serial..."
              />
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit, available) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">
                          {unit.product_name}
                          <AvailableCount available={available} className="ml-2" />
                        </span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No units selected for reservation yet." />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Reservation Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow
                label="Reserved For"
                value={reservedForSummary(form.reservedForType, form.reservedForValue, partyLookups) || "-"}
              />
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function IssueRecordsPage({ data }) {
  const canCreateIssue = Boolean(data.permissions?.canCreateIssue);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadIssues() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.issues}?${params.toString()}`
          : data.api.issues;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load assignment records.");
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadIssues();
    return () => controller.abort();
  }, [data.api.issues, query]);

  const temporaryCount = records.filter(isTemporaryAssignment).length;
  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const latestRecord = records[0];
  const issueKpis = [
    {
      label: "Assignments",
      value: formatCount(records.length),
      detail: "assignment records",
      icon: "user-check",
      tone: "indigo"
    },
    {
      label: "Temporary Assignments",
      value: formatCount(temporaryCount),
      detail: "dated, not yet returned",
      icon: "box",
      tone: "warning"
    },
    {
      label: "Assigned Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Latest Assignment",
      value: latestRecord ? formatDate(latestRecord.issue_date) : "-",
      detail: latestRecord?.issue_number || "no assignments yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Assignments</h1>
          <p className="bim-page-description">Stock assigned to employees. Assignments with an expected return date are temporary.</p>
        </div>
        {canCreateIssue ? (
          <Button as="a" href={data.routes.createIssue} variant="primary">
            <Plus className="h-4 w-4" />
            Create Assignment
          </Button>
        ) : null}
      </header>

      <KpiGrid items={issueKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search assignment number, assigned to, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <IssueRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function IssueRecordsTable({
  records,
  loading,
  error,
  emptyTitle = "No assignment records yet.",
  emptyDescription = "Create Assignment will assign available stock to an employee without delivering it."
}) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Assignment</th>
              <th className="px-4 py-3 font-medium">Assigned To</th>
              <th className="px-4 py-3 font-medium">Assignment Date</th>
              <th className="px-4 py-3 font-medium">Expected Return</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading assignment records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/issues/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/issues/${record.id}/`}>
                      {record.issue_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Assigned by {record.issued_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-white">
                    <PartyLink party={record.assigned_to_party} />
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.issue_date)}</td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.expected_return_date)}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Status status={issueStatusLabel(record)} statusClass={record.status} />
                      {record.is_overdue ? <Status status="Overdue" statusClass="overdue" /> : null}
                    </div>
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title={emptyTitle}
                    description={emptyDescription}
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function IssueRecordDetailPage({ data }) {
  const issueId = (data.currentPath || window.location.pathname).match(/\/operations\/issues\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [returnReason, setReturnReason] = useState("");
  const [returning, setReturning] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    assignedToValue: "",
    reason: "",
    issueDate: "",
    expectedReturnDate: "",
    notes: ""
  });
  const { showError } = useToast();
  const canReturnIssue = Boolean(data.permissions?.canReturnIssue);
  const canEditIssue = Boolean(data.permissions?.canEditIssue);
  const partyLookups = usePartyLookups(data, { internalParties: true, enabled: editing });

  useEffect(() => {
    const controller = new AbortController();

    async function loadIssue() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.issueDetail.replace("{id}", issueId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Assignment record was not found." : "Could not load assignment record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadIssue();
    return () => controller.abort();
  }, [data.api.issueDetail, issueId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      assignedToValue: String(record.assigned_to || ""),
      reason: record.reason || "",
      issueDate: record.issue_date || "",
      expectedReturnDate: record.expected_return_date || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveIssueCorrection() {
    if (!canEditIssue) return;
    setSavingCorrection(true);
    setCorrectionError("");
    try {
      const endpoint = data.api.issueDetail.replace("{id}", issueId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...internalPartyPayload(correctionForm.assignedToValue, partyLookups.internalParties, {
            idKey: "assigned_to",
            nameKey: "assigned_to_name_input",
            kindKey: "assigned_to_kind_input"
          }),
          reason: correctionForm.reason,
          issue_date: correctionForm.issueDate,
          expected_return_date: correctionForm.expectedReturnDate || null,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update assignment record.");
      }
      setEditing(false);
      setMessage("Assignment details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function returnIssue() {
    if (!canReturnIssue) return;
    setReturning(true);
    setMessage("");
    try {
      if (!returnReason.trim()) {
        throw new Error("Enter a return reason.");
      }
      const endpoint = data.api.issueDetail.replace("{id}", issueId).replace(/\/$/, "/return/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ return_reason: returnReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not return assignment.");
      }
      setReturnReason("");
      setMessage("Assignment returned. Linked units were moved back to available stock.");
      setReloadKey((current) => current + 1);
    } catch (returnSaveError) {
      showError(returnSaveError.message);
    } finally {
      setReturning(false);
    }
  }

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading assignment record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Assignment record was not found."}
        </div>
      </Shell>
    );
  }

  const isActive = record.status === "active";

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/issues/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to assignments
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.issue_number}</h1>
            <Status status={issueStatusLabel(record)} statusClass={record.status} />
            {record.is_overdue ? <Status status="Overdue" statusClass="overdue" /> : null}
          </div>
          <p className="bim-page-description">Assigned units must be returned before delivery.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PrintNoteButton data={data} type="issue" id={issueId} record={record} />
          {isActive && canEditIssue ? (
            <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
              <Edit3 className="h-4 w-4" />
              Edit Details
            </Button>
          ) : null}
        </div>
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {editing && canEditIssue ? (
            <IssueCorrectionPanel
              form={correctionForm}
              lookups={partyLookups}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveIssueCorrection}
            />
          ) : null}

          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Assignment Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Assignment Date" value={formatDate(record.issue_date)} />
              <DetailRow label="Expected Return Date" value={formatDate(record.expected_return_date)} />
              <DetailRow label="Assigned To" value={<PartyLink party={record.assigned_to_party} />} />
              {record.from_reservation ? (
                <DetailRow
                  label="From Reservation"
                  value={
                    <a href={`/operations/reservations/${record.from_reservation}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                      {record.from_reservation_number}
                    </a>
                  }
                />
              ) : null}
              <DetailRow label="Reason" value={record.reason || "-"} />
              <DetailRow label="Assigned By" value={record.issued_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
              {record.returned_date ? <DetailRow label="Returned Date" value={formatDate(record.returned_date)} /> : null}
              {record.return_reason ? <DetailRow label="Return Reason" value={record.return_reason} /> : null}
            </dl>
          </section>

          <IssueItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Assignment Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.issue_number} />
              <DetailRow label="Status" value={issueStatusLabel(record)} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>

          {canReturnIssue ? (
          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
            <h2 className="bim-section-title">Return Assignment</h2>
            <p className="mt-3 text-sm text-zinc-500">
              Return only when all linked units are back and still untouched assigned units.
            </p>
            <div className="mt-4">
              <Field label="Return Reason" required>
                <TextInput
                  value={returnReason}
                  onChange={setReturnReason}
                  placeholder="Why is this assignment being returned?"
                  disabled={!isActive}
                />
              </Field>
            </div>
            <Button type="button" onClick={returnIssue} disabled={!isActive || returning} className="mt-4 w-full" variant="primary">
              <RotateCcw className="h-4 w-4" />
              {returning ? "Returning..." : "Return Assignment"}
            </Button>
          </section>
          ) : null}
        </aside>
      </div>
      <SignatureSection data={data} type="issue" id={issueId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="issue" id={issueId} refreshKey={reloadKey} />
    </Shell>
  );
}

function IssueCorrectionPanel({ form, lookups, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit assignment details</h2>
          <p className="bim-page-description">
            Safe edits are limited to assigned to, reason, dates, and notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Assignment Date" required>
          <DateInput value={form.issueDate} onChange={(value) => onFieldChange("issueDate", value)} />
        </Field>
        <Field label="Expected Return Date">
          <DateInput
            value={form.expectedReturnDate}
            min={form.issueDate}
            onChange={(value) => onFieldChange("expectedReturnDate", value)}
          />
        </Field>
        <InternalPartyPicker
          label="Assigned To"
          required
          value={form.assignedToValue}
          onChange={(value) => onFieldChange("assignedToValue", value)}
          parties={lookups.internalParties}
          setParties={lookups.setInternalParties}
        />
        <Field label="Reason">
          <TextInput value={form.reason} onChange={(value) => onFieldChange("reason", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function IssueItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Assigned Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Unit ID</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No assigned units are linked to this record.
        </p>
      )}
    </section>
  );
}

function CreateIssuePage({ data }) {
  const today = todayLocal();
  const reservationId = new URLSearchParams(window.location.search).get("reservation") || "";
  const [reservation, setReservation] = useState(null);
  const [form, setForm] = useState({
    assignedToValue: "",
    reason: "",
    issueDate: today,
    expectedReturnDate: "",
    notes: ""
  });
  const partyLookups = usePartyLookups(data, { internalParties: true });
  const [units, setUnits] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const response = await fetch(`${data.api.productUnits}?status=available`, {
        signal: controller.signal
      });
      setUnits(response.ok ? await response.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load available stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.productUnits]);

  // Assigning a reservation: pre-fill its employee and reserved units. The unit
  // list is fixed to the reservation lines (the whole reservation is assigned).
  useEffect(() => {
    if (!reservationId) return undefined;
    const controller = new AbortController();

    async function loadReservation() {
      const response = await fetch(data.api.reservationDetail.replace("{id}", reservationId), {
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Could not load the reservation.");
      const record = await response.json();
      if (record.status !== "active" || record.reserved_for_type !== "internal") {
        throw new Error("Only active reservations for an employee can be assigned.");
      }
      setReservation(record);
      setForm((current) => ({
        ...current,
        assignedToValue: record.reserved_for_internal ? String(record.reserved_for_internal) : current.assignedToValue
      }));
      setSelectedUnits(
        (record.items || [])
          .filter((item) => item.isactive)
          .map((item) => ({
            id: item.product_unit,
            product: item.product,
            product_name: item.product_name,
            product_sku: item.product_sku,
            serial_number: item.serial_number,
            serial_is_generated: item.serial_is_generated,
            status: item.product_unit_status,
            status_label: item.product_unit_status_label
          }))
      );
    }

    loadReservation().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError(loadFailure.message);
      }
    });

    return () => controller.abort();
  }, [data.api.reservationDetail, reservationId]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveIssue() {
    setSaving(true);
    try {
      if (!form.assignedToValue || !selectedUnits.length) {
        throw new Error("Assigned to and at least one available stock unit are required.");
      }

      const response = await fetch(data.api.issues, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...internalPartyPayload(form.assignedToValue, partyLookups.internalParties, {
            idKey: "assigned_to",
            nameKey: "assigned_to_name_input",
            kindKey: "assigned_to_kind_input"
          }),
          reason: form.reason,
          issue_date: form.issueDate || null,
          expected_return_date: form.expectedReturnDate || null,
          notes: form.notes,
          ...(reservation ? { from_reservation: reservation.id } : {}),
          unit_ids: selectedUnits.map((unit) => unit.id)
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create assignment.");
      }

      const created = await response.json();
      showSuccess("Assignment created.");
      navigateAfterDelay(created.id ? `/operations/issues/${created.id}/` : data.routes.issueRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Create Assignment</h1>
              <p className="bim-page-description">
                {reservation
                  ? `Assigning reservation ${reservation.reservation_number}. Its reserved units are assigned to the employee and the reservation is closed.`
                  : "Assign available stock to an employee. Add an expected return date only if it is coming back."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3 text-sm">
              <a href={reservation ? `/operations/reservations/${reservation.id}/` : "/operations/issues/"} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveIssue} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="user-check" className="h-4 w-4" />
                Save Assignment
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="user-check" title="Assignment Information" subtitle="Operational handoff details for selected stock units.">
              <div className="grid gap-5">
                <Field label="Assignment Date">
                  <DateInput value={form.issueDate} onChange={(value) => updateField("issueDate", value)} />
                </Field>
                <Field label="Expected Return Date">
                  <DateInput
                    value={form.expectedReturnDate}
                    min={form.issueDate}
                    onChange={(value) => updateField("expectedReturnDate", value)}
                  />
                </Field>
                <InternalPartyPicker
                  label="Assigned To"
                  required
                  value={form.assignedToValue}
                  onChange={(value) => updateField("assignedToValue", value)}
                  parties={partyLookups.internalParties}
                  setParties={partyLookups.setInternalParties}
                />
                <Field label="Reason">
                  <TextInput value={form.reason} onChange={(value) => updateField("reason", value)} placeholder="Why this stock is being assigned" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection
              icon="box"
              title={reservationId ? "Reserved Units" : "Available Units"}
              subtitle={reservationId ? "Reserved units from this reservation." : "Only active available units can be assigned."}
            >
              <div hidden={Boolean(reservationId)}>
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search product, SKU, barcode, or serial..."
              />
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit, available) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">
                          {unit.product_name}
                          <AvailableCount available={available} className="ml-2" />
                        </span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />
              </div>

              <SelectedUnitsTable
                units={selectedUnits}
                onRemove={reservationId ? undefined : removeUnit}
                emptyText="No units selected for assignment yet."
              />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Assignment Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Assignment Date" value={formatDate(form.issueDate)} />
              <DetailRow label="Expected Return Date" value={formatDate(form.expectedReturnDate)} />
              <DetailRow
                label="Assigned To"
                value={
                  (() => {
                    const selected = partyLookups.internalParties.find(
                      (party) => String(party.id) === String(form.assignedToValue)
                    );
                    return selected ? internalPartyLabel(selected) : "-";
                  })()
                }
              />
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function RepairRecordsPage({ data }) {
  const canCreateRepair = Boolean(data.permissions?.canCreateRepair);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRepairs() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.repairs}?${params.toString()}`
          : data.api.repairs;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load repair records.");
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRepairs();
    return () => controller.abort();
  }, [data.api.repairs, query]);

  const activeCount = records.filter((record) => record.status === "active").length;
  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const latestRecord = records[0];
  const repairKpis = [
    {
      label: "Repair Records",
      value: formatCount(records.length),
      detail: "repair or testing records",
      icon: "wrench",
      tone: records.length > 0 ? "warning" : "neutral"
    },
    {
      label: "Active Repairs",
      value: formatCount(activeCount),
      detail: "not yet resolved",
      icon: "box",
      tone: activeCount > 0 ? "warning" : "neutral"
    },
    {
      label: "Repair Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Latest Repair",
      value: latestRecord ? formatDate(latestRecord.repair_date) : "-",
      detail: latestRecord?.repair_number || "no repairs yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Repair Records</h1>
          <p className="bim-page-description">Track available stock moved into repair, testing, or diagnosis.</p>
        </div>
        {canCreateRepair ? (
          <Button as="a" href={data.routes.createRepair} variant="primary">
            <Plus className="h-4 w-4" />
            Create Repair
          </Button>
        ) : null}
      </header>

      <KpiGrid items={repairKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search repair number, reason, supplier, client, employee, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <RepairRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function RepairRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Repair</th>
              <th className="px-4 py-3 font-medium">Supplier</th>
              <th className="px-4 py-3 font-medium">Repair Date</th>
              <th className="px-4 py-3 font-medium">Source</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading repair records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/repairs/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/repairs/${record.id}/`}>
                      {record.repair_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Sent by {record.sent_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-white">
                    {record.vendor ? (
                      <a href={`/suppliers/${record.vendor}/`} className="text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                        {record.vendor_name}
                      </a>
                    ) : record.status === "active" ? (
                      <Status status="No supplier assigned" statusClass="no_vendor" />
                    ) : (
                      "-"
                    )}
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.repair_date)}</td>
                  <td className="px-4 py-4 text-zinc-300">
                    <p>{record.source_label || "-"}</p>
                    {record.source_party ? <p className="mt-1 text-xs text-zinc-500"><EntityLink href={partyHref(record.source_party)} className="font-normal">{record.source_party.name}</EntityLink></p> : null}
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{record.repair_reason || "-"}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <Status status={repairStatusLabel(record)} statusClass={record.status === "resolved" ? record.resolution || "available" : "repair"} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="7">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No repair records yet."
                    description="Create Repair moves active available units into repair without changing delivery, assignment, or reservation records."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RepairRecordDetailPage({ data }) {
  const repairId = (data.currentPath || window.location.pathname).match(/\/operations\/repairs\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [resolution, setResolution] = useState("available");
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [resolving, setResolving] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    repairDate: "",
    vendorValue: "",
    repairReason: "",
    notes: ""
  });
  const { showError } = useToast();
  const canResolveRepair = Boolean(data.permissions?.canResolveRepair);
  const canEditRepair = Boolean(data.permissions?.canEditRepair);
  const partyLookups = usePartyLookups(data, { suppliers: true, enabled: editing });
  // A client's own item can only be closed by handing it back to the client.
  const hasClientOwnedItems = (record?.items || []).some((item) => item.is_client_owned);
  useEffect(() => {
    if (hasClientOwnedItems) setResolution("sold");
  }, [hasClientOwnedItems]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadRepair() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.repairDetail.replace("{id}", repairId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Repair record was not found." : "Could not load repair record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRepair();
    return () => controller.abort();
  }, [data.api.repairDetail, repairId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      repairDate: record.repair_date || "",
      vendorValue: String(record.vendor || ""),
      repairReason: record.repair_reason || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveRepairCorrection() {
    if (!canEditRepair) return;
    setSavingCorrection(true);
    setCorrectionError("");
    try {
      const endpoint = data.api.repairDetail.replace("{id}", repairId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          repair_date: correctionForm.repairDate,
          ...supplierPayload(correctionForm.vendorValue, partyLookups.suppliers, "vendor", "vendor_name_input"),
          repair_reason: correctionForm.repairReason,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update repair record.");
      }
      setEditing(false);
      setMessage("Repair details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function resolveRepair() {
    if (!canResolveRepair) return;
    setResolving(true);
    setMessage("");
    try {
      if (!resolutionNotes.trim()) {
        throw new Error("Enter resolution notes.");
      }
      const endpoint = data.api.repairDetail.replace("{id}", repairId).replace(/\/$/, "/resolve/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          resolution,
          resolution_notes: resolutionNotes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not resolve repair.");
      }
      setResolutionNotes("");
      setMessage(
        resolution === "available"
          ? "Repair resolved. Linked repair units were moved back to available stock."
          : resolution === "sold"
          ? "Repair resolved. Linked units were returned to the original client and a warranty return delivery was recorded."
          : "Repair resolved. Linked repair units were made inactive."
      );
      setReloadKey((current) => current + 1);
    } catch (resolveSaveError) {
      showError(resolveSaveError.message);
    } finally {
      setResolving(false);
    }
  }

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading repair record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Repair record was not found."}
        </div>
      </Shell>
    );
  }

  const isActive = record.status === "active";

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/repairs/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to repairs
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.repair_number}</h1>
            <Status status={repairStatusLabel(record)} statusClass={record.status === "resolved" ? record.resolution || "available" : "repair"} />
            {isActive && !record.vendor ? <Status status="No supplier assigned" statusClass="no_vendor" /> : null}
          </div>
          <p className="bim-page-description">Reserved, issued, and sold units must use their own workflows before repair.</p>
        </div>
        {isActive && canEditRepair ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
              <Edit3 className="h-4 w-4" />
              Edit Details
            </Button>
          </div>
        ) : null}
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      {record.client_return && record.source_party ? (
        <div className="mb-4 rounded-lg border border-nexus-line bg-nexus-panel px-4 py-3 text-sm text-zinc-300">
          Warranty repair for{" "}
          <a href={`/clients/${record.source_party.id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            {record.source_party.name}
          </a>
          , returned under{" "}
          <a href={`/operations/client-returns/${record.client_return}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            {record.client_return_number}
          </a>
          .
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {editing && canEditRepair ? (
            <RepairCorrectionPanel
              form={correctionForm}
              lookups={partyLookups}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveRepairCorrection}
            />
          ) : null}

          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Repair Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Repair Date" value={formatDate(record.repair_date)} />
              <DetailRow
                label="Supplier"
                value={<PartyLink party={repairVendorParty(record)} fallback="Not assigned" />}
              />
              <DetailRow label="Source" value={record.source_label || "-"} />
              {record.source_party ? (
                <DetailRow label="Came From" value={<PartyLink party={record.source_party} />} />
              ) : null}
              {record.return_delivery_number ? (
                <DetailRow
                  label="Returned To Client Under"
                  value={
                    <a
                      href={`/operations/deliveries/${record.return_delivery_id}/`}
                      className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
                    >
                      {record.return_delivery_number}
                    </a>
                  }
                />
              ) : null}
              <DetailRow label="Reason" value={record.repair_reason || "-"} />
              <DetailRow label="Sent By" value={record.sent_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
              {record.client_return_number ? (
                <DetailRow
                  label="Originated From"
                  value={
                    <a
                      href={`/operations/client-returns/${record.client_return}/`}
                      className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
                    >
                      {record.client_return_number}
                    </a>
                  }
                />
              ) : null}
              {record.resolved_date ? <DetailRow label="Resolved Date" value={formatDate(record.resolved_date)} /> : null}
              {record.resolution ? <DetailRow label="Resolution" value={record.resolution} /> : null}
              {record.resolution_notes ? <DetailRow label="Resolution Notes" value={record.resolution_notes} /> : null}
            </dl>
          </section>

          <RepairItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Repair Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.repair_number} />
              <DetailRow label="Status" value={repairStatusLabel(record)} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>

          {canResolveRepair ? (
          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-4">
            <h2 className="bim-section-title">Resolve Repair</h2>
            <p className="mt-3 text-sm text-zinc-500">
              Resolve only when all linked units are still untouched repair units.
            </p>
            <div className="mt-4 space-y-4">
              <Field label="Resolution" required>
                <SelectInput
                  value={resolution}
                  onChange={setResolution}
                  options={
                    hasClientOwnedItems
                      ? [["sold", "Return to client"]]
                      : [
                          ["available", record.client_return_number ? "Return to stock" : "Return to available"],
                          ["inactive", "Deactivate unit"],
                          ...(record.client_return_number ? [["sold", "Return to original client"]] : [])
                        ]
                  }
                  disabled={!isActive}
                />
              </Field>
              <Field label="Resolution Notes" required>
                <TextInput
                  value={resolutionNotes}
                  onChange={setResolutionNotes}
                  placeholder="How was this repair resolved?"
                  disabled={!isActive}
                />
              </Field>
            </div>
            <Button type="button" onClick={resolveRepair} disabled={!isActive || resolving} className="mt-4 w-full" variant="primary">
              <RotateCcw className="h-4 w-4" />
              {resolving ? "Resolving..." : "Resolve Repair"}
            </Button>
          </section>
          ) : null}
        </aside>
      </div>
      <RecordHistory data={data} type="repair" id={repairId} refreshKey={reloadKey} />
    </Shell>
  );
}

function RepairCorrectionPanel({ form, lookups, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit repair details</h2>
          <p className="bim-page-description">
            Safe edits are limited to repair date, supplier, reason, and notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Repair Date" required>
          <DateInput value={form.repairDate} onChange={(value) => onFieldChange("repairDate", value)} />
        </Field>
        <SearchableCreatableSelect
          label="Supplier"
          required
          value={form.vendorValue}
          onChange={(value) => onFieldChange("vendorValue", value)}
          options={lookups.suppliers}
          onCreate={pendingNamedPartyCreator(lookups.suppliers, lookups.setSuppliers)}
          placeholder="Search or create supplier..."
        />
        <Field label="Reason" required>
          <TextInput value={form.repairReason} onChange={(value) => onFieldChange("repairReason", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function RepairItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Repair Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Unit ID</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white">
                    <EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink>
                    {item.is_client_owned ? (
                      <span className="ml-2 rounded border border-nexus-line px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                        Client item
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || item.resolution_notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No repair units are linked to this record.
        </p>
      )}
    </section>
  );
}

function CreateRepairPage({ data }) {
  const today = todayLocal();
  const [form, setForm] = useState({
    repairReason: "",
    vendorValue: "",
    source: "internal_stock",
    sourceClientValue: "",
    sourceInternalValue: "",
    repairDate: today,
    notes: ""
  });
  const partyLookups = usePartyLookups(data, { clients: true, suppliers: true, internalParties: true });
  // Items a client brought in that are not in the system yet (source "client_item").
  const [clientItems, setClientItems] = useState([{ product: "", serial: "" }]);
  const [productOptions, setProductOptions] = useState([]);
  const isClientItem = form.source === "client_item";

  useEffect(() => {
    const controller = new AbortController();
    fetch(data.api.products, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : []))
      .then((products) =>
        setProductOptions(
          products.map((product) => ({
            id: product.id,
            name: `${product.display_name || product.descript || product.name || "Product"} (${product.sku})`,
            available: product.available_units,
            total: product.total_units
          }))
        )
      )
      .catch(() => {});
    return () => controller.abort();
  }, [data.api.products]);

  function updateClientItem(index, field, value) {
    setClientItems((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, [field]: value } : item)));
  }

  const [units, setUnits] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const response = await fetch(`${data.api.productUnits}?status=available`, {
        signal: controller.signal
      });
      setUnits(response.ok ? await response.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load available stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.productUnits]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveRepair() {
    setSaving(true);
    try {
      if (isClientItem) {
        if (!form.vendorValue || !form.repairReason.trim()) {
          throw new Error("Supplier and repair reason are required.");
        }
        if (!form.sourceClientValue) {
          throw new Error("Choose the client this item belongs to.");
        }
        if (clientItems.some((item) => !item.product || !item.serial.trim())) {
          throw new Error("Choose the product and enter the serial number for every item.");
        }
      } else if (!form.vendorValue || !form.repairReason.trim() || !selectedUnits.length) {
        throw new Error("Supplier, repair reason, and at least one available stock unit are required.");
      }
      if (form.source === "client_return" && !form.sourceClientValue) {
        throw new Error("Choose the client this repair came from.");
      }
      if (form.source === "internal_party" && !form.sourceInternalValue) {
        throw new Error("Choose the employee this repair came from.");
      }

      const response = await fetch(data.api.repairs, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          repair_reason: form.repairReason,
          ...supplierPayload(form.vendorValue, partyLookups.suppliers, "vendor", "vendor_name_input"),
          ...repairSourcePayload(
            form.source,
            form.sourceClientValue,
            form.sourceInternalValue,
            partyLookups.internalParties,
            partyLookups.clients
          ),
          repair_date: form.repairDate || null,
          notes: form.notes,
          ...(isClientItem
            ? {
                client_items: clientItems.map((item) => ({
                  product: Number(item.product),
                  serial_number: item.serial.trim()
                })),
                unit_ids: []
              }
            : { unit_ids: selectedUnits.map((unit) => unit.id) })
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create repair.");
      }

      const created = await response.json();
      showSuccess("Repair created.");
      navigateAfterDelay(created.id ? `/operations/repairs/${created.id}/` : data.routes.repairRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Create Repair</h1>
              <p className="bim-page-description">
                {isClientItem
                  ? "Take in an item that belongs to a client and send it for repair. It counts in your stock while it is in Repair."
                  : "Move active available stock into repair, testing, or diagnosis."}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/repairs/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveRepair} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="wrench" className="h-4 w-4" />
                Save Repair
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="wrench" title="Repair Information" subtitle="Operational repair or testing details for selected stock units.">
              <div className="grid gap-5">
                <Field label="Repair Date">
                  <DateInput value={form.repairDate} onChange={(value) => updateField("repairDate", value)} />
                </Field>
                <SearchableCreatableSelect
                  label="Supplier"
                  required
                  value={form.vendorValue}
                  onChange={(value) => updateField("vendorValue", value)}
                  options={partyLookups.suppliers}
                  onCreate={pendingNamedPartyCreator(partyLookups.suppliers, partyLookups.setSuppliers)}
                  placeholder="Search or create supplier..."
                />
                <RepairSourcePicker
                  source={form.source}
                  onSourceChange={(value) => updateField("source", value)}
                  clientValue={form.sourceClientValue}
                  onClientChange={(value) => updateField("sourceClientValue", value)}
                  internalValue={form.sourceInternalValue}
                  onInternalChange={(value) => updateField("sourceInternalValue", value)}
                  lookups={partyLookups}
                />
                <Field label="Repair Reason" required>
                  <TextInput value={form.repairReason} onChange={(value) => updateField("repairReason", value)} placeholder="Why this stock is going to repair" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            {isClientItem ? (
            <FormSection icon="box" title="Client's Items" subtitle="Each item the client brought in: choose its product and enter its serial number.">
              <div className="space-y-4">
                {clientItems.map((item, index) => (
                  <div key={index} className="flex items-end gap-3 rounded-lg border border-nexus-line bg-black/30 p-4">
                    <div className="flex min-w-0 flex-1 flex-wrap items-end gap-3">
                      <div className="min-w-0 flex-[1_1_14rem]">
                        <SearchableCreatableSelect
                          label="Product"
                          required
                          value={item.product}
                          onChange={(value) => updateClientItem(index, "product", value)}
                          options={productOptions}
                          renderOptionMeta={(option) => <AvailableCount available={option.available} total={option.total} />}
                          placeholder="Search product..."
                        />
                      </div>
                      <div className="min-w-0 flex-[1_1_14rem]">
                        <Field label="Serial Number" required>
                          <div className="flex items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <TextInput value={item.serial} onChange={(value) => updateClientItem(index, "serial", value)} placeholder="Serial number on the item" />
                            </div>
                            <ScanButton
                              title="Scan Serial Number"
                              label="Scan serial number"
                              onScan={(code) => updateClientItem(index, "serial", code)}
                              className="h-10 w-10 rounded-md border border-nexus-line"
                            />
                          </div>
                        </Field>
                      </div>
                    </div>
                    {clientItems.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setClientItems((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                        className="mb-2 text-zinc-500 hover:text-nexus-red"
                        aria-label="Remove item"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                ))}
                <Button type="button" variant="secondary" onClick={() => setClientItems((current) => [...current, { product: "", serial: "" }])}>
                  <Plus className="h-4 w-4" />
                  Add another item
                </Button>
                <p className="text-xs text-zinc-500">
                  If the serial number is already in the system, use that unit instead: Create Client Return for a sold unit.
                  The product must already exist in the catalogue (Add Product first if it does not).
                </p>
              </div>
            </FormSection>
            ) : (
            <FormSection icon="box" title="Available Units" subtitle="Only active available units can be sent to repair. Reserved, issued, and sold units must use their own workflows before repair.">
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search product, SKU, barcode, or serial..."
              />
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit, available) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">
                          {unit.product_name}
                          <AvailableCount available={available} className="ml-2" />
                        </span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No units selected for repair yet." />
            </FormSection>
            )}
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Repair Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Repair Date" value={formatDate(form.repairDate)} />
              <DetailRow
                label="Supplier"
                value={partyLookups.suppliers.find((supplier) => String(supplier.id) === String(form.vendorValue))?.name || "-"}
              />
              <DetailRow
                label="Source"
                value={REPAIR_SOURCE_OPTIONS.find(([source]) => source === form.source)?.[1] || "-"}
              />
              <DetailRow label="Reason" value={form.repairReason || "-"} />
              <DetailRow label={isClientItem ? "Items" : "Selected Units"} value={isClientItem ? clientItems.length : selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

const REMOVAL_REASON_OPTIONS = [
  ["damaged", "Damaged"],
  ["lost", "Lost"],
  ["stolen", "Stolen"],
  ["written_off", "Written Off"],
  ["other", "Other"]
];

// Client version and upgrade tracking: which clients still need an upgrade (with
// an optional planned date, time and assigned user) and which have been
// upgraded, against the updaters catalogue (740, 741, ...). Not a stock
// workflow -- no units move.
const UPGRADE_STATUS_OPTIONS = [
  ["needs_upgrade", "Needs Upgrade"],
  ["upgraded", "Upgraded"]
];

// The server puts each record in a due_group by its own date, the same rule the
// Command Center counts with (selectors.upgrade_due_group).
const UPGRADE_LIST_GROUPS = [
  ["overdue", "Overdue"],
  ["today", "Today"],
  ["week", "This week"],
  ["later", "Later"],
  ["upgraded", "Upgraded"],
  ["cancelled", "Cancelled"]
];

const UPDATER_CLIENT_GROUPS = [
  ["overdue", "Overdue", ["overdue"]],
  ["planned", "Planned", ["today", "week", "later"]],
  ["upgraded", "Upgraded", ["upgraded"]],
  ["cancelled", "Cancelled", ["cancelled"]]
];

const UPGRADE_FILTERS = [
  ["all", "All", (record) => record.status !== "cancelled"],
  ["needs_upgrade", "Needs Upgrade", (record) => record.status === "needs_upgrade"],
  ["scheduled", "Scheduled", (record) => record.status === "needs_upgrade" && Boolean(record.upgrade_date)],
  ["overdue", "Overdue", (record) => record.due_group === "overdue"],
  ["today", "Today", (record) => record.due_group === "today"],
  ["week", "This week", (record) => record.due_group === "week"],
  ["later", "Later", (record) => record.due_group === "later"],
  ["upgraded", "Upgraded", (record) => record.status === "upgraded"],
  ["cancelled", "Cancelled", (record) => record.status === "cancelled"]
];

function ClientUpgradeRecordsPage({ data }) {
  const canCreateUpgrade = Boolean(data.permissions?.canCreateClientUpgrade);
  // Every filter lives in the URL, so it survives refresh and can be linked.
  const [initial] = useState(() => new URLSearchParams(window.location.search));
  const [query, setQuery] = useState(initial.get("q") || "");
  const [filter, setFilter] = useState(() =>
    UPGRADE_FILTERS.some(([value]) => value === initial.get("filter")) ? initial.get("filter") : "all"
  );
  const [clientFilter, setClientFilter] = useState(initial.get("client") || "");
  const [updaterFilter, setUpdaterFilter] = useState(initial.get("updater") || "");
  const [mineOnly, setMineOnly] = useState(initial.get("mine") === "1");
  const endpoint = query.trim()
    ? `${data.api.clientUpgrades}?${new URLSearchParams({ q: query.trim() })}`
    : data.api.clientUpgrades;
  const { value, loading, error } = useUpgradeResource(endpoint, "Could not load client upgrade records.");
  const records = value || [];

  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (filter !== "all") params.set("filter", filter);
    if (clientFilter) params.set("client", clientFilter);
    if (updaterFilter) params.set("updater", updaterFilter);
    if (mineOnly) params.set("mine", "1");
    const search = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  }, [query, filter, clientFilter, updaterFilter, mineOnly]);

  // Counts follow the client, updater and My upgrades choices.
  const scope = records.filter(
    (record) =>
      (!mineOnly || record.assigned_to_me) &&
      (!clientFilter || record.client_name === clientFilter) &&
      (!updaterFilter || record.updater_number === updaterFilter)
  );
  const countFor = Object.fromEntries(UPGRADE_FILTERS.map(([key, , matches]) => [key, scope.filter(matches).length]));
  const myOpenCount = records.filter((record) => record.assigned_to_me && record.status === "needs_upgrade").length;
  const matchesFilter = UPGRADE_FILTERS.find(([key]) => key === filter)[2];
  const visibleRecords = scope.filter(matchesFilter);
  // "All" shows the five working groups, even empty ones; a filter shows its own rows.
  const groups = UPGRADE_LIST_GROUPS.map(([key, label]) => ({
    key,
    label,
    rows: visibleRecords.filter((record) => record.due_group === key)
  })).filter((group) => (filter === "all" ? group.key !== "cancelled" : group.rows.length));

  // Clicking the active card again clears it.
  function toggleFilter(next) {
    setFilter((current) => (current === next ? "all" : next));
  }

  const upgradeKpis = [
    {
      label: "Needs Upgrade",
      value: formatCount(countFor.needs_upgrade),
      detail: "upgrades still to do",
      icon: "clock-3",
      tone: countFor.needs_upgrade > 0 ? "warning" : "neutral",
      onClick: () => toggleFilter("needs_upgrade"),
      active: filter === "needs_upgrade"
    },
    {
      label: "Upgraded",
      value: formatCount(countFor.upgraded),
      detail: "completed upgrades",
      icon: "check-circle-2",
      tone: "green",
      onClick: () => toggleFilter("upgraded"),
      active: filter === "upgraded"
    },
    {
      label: "Scheduled",
      value: formatCount(countFor.scheduled),
      detail: "open upgrades with a planned date",
      icon: "refresh-cw",
      tone: "cyan",
      onClick: () => toggleFilter("scheduled"),
      active: filter === "scheduled"
    },
    {
      label: "Overdue",
      value: formatCount(countFor.overdue),
      detail: "planned date has passed",
      icon: "triangle-alert",
      tone: countFor.overdue > 0 ? "danger" : "neutral",
      onClick: () => toggleFilter("overdue"),
      active: filter === "overdue"
    }
  ];

  // A value taken from the URL stays selectable even while no row carries it.
  const optionsFor = (values, selected) =>
    [...new Set([...values, selected].filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((name) => [name, name]);
  const clientOptions = optionsFor(records.map((record) => record.client_name), clientFilter);
  const updaterOptions = optionsFor(records.map((record) => record.updater_number), updaterFilter).reverse();
  const hasActiveFilters =
    filter !== "all" || mineOnly || Boolean(clientFilter) || Boolean(updaterFilter) || Boolean(query.trim());

  function clearFilters() {
    setFilter("all");
    setMineOnly(false);
    setClientFilter("");
    setUpdaterFilter("");
    setQuery("");
  }

  const chipClass = (active) =>
    `rounded-control border px-3 py-1.5 text-xs font-semibold ${
      active
        ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]"
        : "border-nexus-line text-zinc-400 hover:text-zinc-200"
    }`;

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Client Upgrades</h1>
          <p className="bim-page-description">Which clients still need an upgrade and which have been upgraded, with the updater, date and who is assigned.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {data.permissions?.canViewUpdater ? (
            <Button as="a" href={data.routes.updaters} variant="outline">
              <Icon name="layers" className="h-4 w-4" />
              Updaters
            </Button>
          ) : null}
          {canCreateUpgrade ? (
            <Button as="a" href={data.routes.createClientUpgrade} variant="primary">
              <Plus className="h-4 w-4" />
              Add Client Upgrade
            </Button>
          ) : null}
        </div>
      </header>

      <KpiGrid items={upgradeKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <SearchBar
              className="md:flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search client, updater number, upgrade number, or notes..."
            />
            <div className="grid gap-3 sm:grid-cols-2 md:w-96">
              <SelectInput value={clientFilter} onChange={setClientFilter} options={clientOptions} placeholder="All clients" />
              <SelectInput value={updaterFilter} onChange={setUpdaterFilter} options={updaterOptions} placeholder="All updaters" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {UPGRADE_FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={chipClass(filter === key)}>
                {label} ({formatCount(countFor[key])})
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-nexus-line" aria-hidden="true" />
            <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly((current) => !current)} className={chipClass(mineOnly)}>
              My upgrades ({formatCount(myOpenCount)})
            </button>
            {hasActiveFilters ? (
              <button type="button" onClick={clearFilters} className="rounded-control px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:text-zinc-200">
                Clear filters
              </button>
            ) : null}
            <span className="ml-auto text-xs text-zinc-400">{visibleRecords.length} shown</span>
          </div>
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
        <UpgradeTable
          data={data}
          groups={visibleRecords.length ? groups : []}
          loading={loading && !value}
          error={error}
          empty={
            hasActiveFilters
              ? { title: "No upgrades match these filters.", description: "Clear the filters to see every upgrade." }
              : {
                  title: "No client upgrades here yet.",
                  description: "Add Client Upgrade records a client that needs an upgrade, or one that has already been upgraded."
                }
          }
        />
      </section>
    </Shell>
  );
}

function clientUpgradePayload(form, clients) {
  return {
    ...clientUpgradeClientPayload(form.client, clients),
    upgrade_date: form.upgradeDate || null,
    upgrade_time: form.status === "upgraded" ? null : form.upgradeTime || null,
    status: form.status,
    updater: form.updater ? Number(form.updater) : null,
    assigned_to: form.assignedTo ? Number(form.assignedTo) : null,
    notes: form.notes
  };
}

function clientUpgradeValidation(form) {
  if (!form.client) return "Choose the client.";
  if (form.status === "upgraded") {
    if (!form.upgradeDate) return "Choose the date the upgrade was done.";
    if (!form.updater) return "Choose the updater that was used.";
  } else if (form.upgradeTime && !form.upgradeDate) {
    return "Choose a planned date for the planned time.";
  }
  return "";
}

// Choices for the upgrade form: active updaters (newest number first) and the
// users who can be assigned, plus whatever the record already has even if it can
// no longer be chosen.
function useUpgradeChoices(data, record) {
  const updaters = useUpgradeResource(
    data.permissions?.canViewUpdater ? data.api.updaters : "",
    "Could not load updaters."
  ).value;
  const canAssign = Boolean(data.permissions?.canCreateClientUpgrade || data.permissions?.canEditClientUpgrade);
  const users = useUpgradeResource(canAssign ? data.api.clientUpgradeAssignees : "", "Could not load users.").value;

  const updaterOptions = [...(updaters || [])]
    .filter((updater) => updater.isactive)
    .sort(compareUpdaterNumbers)
    .map((updater) => [String(updater.id), updater.number]);
  // "(inactive)" is only claimed once the list has loaded and shows it.
  if (record?.updater && !updaterOptions.some(([id]) => id === String(record.updater))) {
    const inactive = updaters?.some((updater) => updater.id === record.updater && !updater.isactive);
    updaterOptions.push([String(record.updater), `${record.updater_number}${inactive ? " (inactive)" : ""}`]);
  }
  const assigneeOptions = (users || []).map((user) => [String(user.id), user.name]);
  if (record?.assigned_to && !assigneeOptions.some(([id]) => id === String(record.assigned_to))) {
    assigneeOptions.push([String(record.assigned_to), `${record.assigned_to_name}${users ? " (unavailable)" : ""}`]);
  }
  return { updaterOptions, assigneeOptions };
}

// Field order (convention 7): date and time, client, status, updater, assigned
// user, notes. The summary and detail rows follow the same order.
function UpgradeFormFields({ data, form, onField, onStatus, partyLookups, choices }) {
  const isUpgraded = form.status === "upgraded";
  return (
    <>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label={isUpgraded ? "Upgrade Date" : "Planned Date (optional)"} required={isUpgraded}>
          <DateInput value={form.upgradeDate} onChange={(value) => onField("upgradeDate", value)} />
        </Field>
        {isUpgraded ? null : (
          <Field label="Planned Time (optional)">
            <TextInput type="time" value={form.upgradeTime} onChange={(value) => onField("upgradeTime", value)} />
          </Field>
        )}
        <SearchableCreatableSelect
          label="Client"
          required
          value={form.client}
          onChange={(value) => onField("client", value)}
          options={partyLookups.clients}
          onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
          placeholder="Search or create client..."
        />
        <Field label="Status" required>
          <SelectInput value={form.status} onChange={onStatus} options={UPGRADE_STATUS_OPTIONS} placeholder="Select status" />
        </Field>
        <div>
          <Field label={isUpgraded ? "Updater" : "Updater (optional)"} required={isUpgraded}>
            <SelectInput value={form.updater} onChange={(value) => onField("updater", value)} options={choices.updaterOptions} placeholder="No updater" />
          </Field>
          {data.permissions?.canViewUpdater ? (
            <a href={data.routes.updaters} className="mt-2 inline-flex text-xs font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
              Manage updaters
            </a>
          ) : null}
        </div>
        <Field label="Assigned To (optional)">
          <SelectInput value={form.assignedTo} onChange={(value) => onField("assignedTo", value)} options={choices.assigneeOptions} placeholder="Nobody" />
        </Field>
      </div>
      <div className="mt-5">
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onField("notes", value)} placeholder="Anything worth remembering" />
        </Field>
      </div>
    </>
  );
}

const EMPTY_UPGRADE_FORM = {
  status: "needs_upgrade",
  upgradeDate: "",
  upgradeTime: "",
  client: "",
  updater: "",
  assignedTo: "",
  notes: ""
};

function CreateClientUpgradePage({ data }) {
  const [form, setForm] = useState(EMPTY_UPGRADE_FORM);
  const partyLookups = usePartyLookups(data, { clients: true });
  const choices = useUpgradeChoices(data, null);
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const isUpgraded = form.status === "upgraded";

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function changeStatus(status) {
    // Done upgrades need a date: default to today. A waiting client's planned
    // date is optional, so leave it empty unless one was typed.
    setForm((current) => ({
      ...current,
      status,
      upgradeDate: status === "upgraded" && !current.upgradeDate ? todayLocal() : current.upgradeDate
    }));
  }

  async function saveUpgrade() {
    setSaving(true);
    try {
      const problem = clientUpgradeValidation(form);
      if (problem) throw new Error(problem);

      const response = await fetch(data.api.clientUpgrades, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(clientUpgradePayload(form, partyLookups.clients))
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save client upgrade.");
      }

      showSuccess(isUpgraded ? "Upgrade recorded." : "Client added to the upgrade list.");
      navigateAfterDelay(data.routes.clientUpgradeRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  const optionLabel = (options, value) => options.find(([id]) => id === value)?.[1];
  const clientName = partyLookups.clients.find((client) => String(client.id) === String(form.client))?.name;

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Add Client Upgrade</h1>
              <p className="bim-page-description">Add a client that needs an upgrade, or one that has already been upgraded.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/upgrades/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveUpgrade} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="refresh-cw" className="h-4 w-4" />
                Save
              </button>
            </div>
          </header>

          <FormSection icon="refresh-cw" title="Upgrade Information" subtitle="Needs an upgrade (date, time and assigned user are optional) or already upgraded (date and updater are required).">
            <UpgradeFormFields data={data} form={form} onField={updateField} onStatus={changeStatus} partyLookups={partyLookups} choices={choices} />
          </FormSection>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Upgrade Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label={isUpgraded ? "Upgrade Date" : "Planned Date"} value={form.upgradeDate ? formatDate(form.upgradeDate) : "-"} />
              {isUpgraded ? null : <DetailRow label="Planned Time" value={form.upgradeTime || "-"} />}
              <DetailRow label="Client" value={clientName || "-"} strong />
              <DetailRow label="Status" value={isUpgraded ? "Upgraded" : "Needs Upgrade"} highlight />
              <DetailRow label="Updater" value={optionLabel(choices.updaterOptions, form.updater) || "-"} />
              <DetailRow label="Assigned To" value={optionLabel(choices.assigneeOptions, form.assignedTo) || "-"} />
              <DetailRow label="Notes" value={form.notes || "-"} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function ClientUpgradeRecordDetailPage({ data }) {
  const upgradeId = (data.currentPath || window.location.pathname).match(/\/operations\/upgrades\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [form, setForm] = useState(EMPTY_UPGRADE_FORM);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();
  const canEdit = Boolean(data.permissions?.canEditClientUpgrade);
  const canCancel = Boolean(data.permissions?.canCancelClientUpgrade);
  const partyLookups = usePartyLookups(data, { clients: true, enabled: editing });
  const choices = useUpgradeChoices(data, record);
  const wantsMarkUpgraded = new URLSearchParams(window.location.search).get("upgraded") === "1";

  useEffect(() => {
    const controller = new AbortController();

    async function loadUpgrade() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(data.api.clientUpgradeDetail.replace("{id}", upgradeId), {
          signal: controller.signal
        });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Client upgrade record was not found." : "Could not load client upgrade record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadUpgrade();
    return () => controller.abort();
  }, [data.api.clientUpgradeDetail, upgradeId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setForm({
      status: record.status === "cancelled" ? "needs_upgrade" : record.status,
      upgradeDate: record.upgrade_date || "",
      upgradeTime: upgradeTime(record),
      client: record.client ? String(record.client) : "",
      updater: record.updater ? String(record.updater) : "",
      assignedTo: record.assigned_to ? String(record.assigned_to) : "",
      notes: record.notes || ""
    });
  }, [record]);

  // "Mark Upgraded" in the list lands here with the edit panel already open and
  // set to Upgraded, dated today (the day it is clicked), replacing any planned
  // date -- that date was only the plan.
  useEffect(() => {
    if (record && wantsMarkUpgraded && canEdit && record.status === "needs_upgrade") {
      setEditing(true);
      setForm((current) => ({
        ...current,
        status: "upgraded",
        upgradeDate: todayLocal()
      }));
    }
  }, [record, wantsMarkUpgraded, canEdit]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function changeStatus(status) {
    // Moving a record that is not upgraded yet to Upgraded dates it today, replacing
    // the planned date. A record that was already upgraded keeps its date.
    setForm((current) => ({
      ...current,
      status,
      upgradeDate:
        status === "upgraded" && record?.status !== "upgraded" ? todayLocal() : current.upgradeDate
    }));
  }

  async function saveEdit() {
    if (!canEdit) return;
    setSaving(true);
    setEditError("");
    try {
      const problem = clientUpgradeValidation(form);
      if (problem) throw new Error(problem);
      const response = await fetch(data.api.clientUpgradeDetail.replace("{id}", upgradeId), {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(clientUpgradePayload(form, partyLookups.clients))
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update client upgrade.");
      }
      setEditing(false);
      setMessage("Client upgrade updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setEditError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  async function cancelUpgrade() {
    if (!canCancel) return;
    setCancelling(true);
    setMessage("");
    try {
      if (!cancelReason.trim()) throw new Error("Enter a cancellation reason.");
      const endpoint = data.api.clientUpgradeDetail.replace("{id}", upgradeId).replace(/\/$/, "/cancel/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ cancel_reason: cancelReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not cancel client upgrade.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setMessage("Client upgrade record cancelled.");
      setReloadKey((current) => current + 1);
    } catch (cancelError) {
      showError(cancelError.message);
    } finally {
      setCancelling(false);
    }
  }

  // Reloading after a save keeps the page on screen.
  if (loading && !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading client upgrade record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Client upgrade record was not found."}
        </div>
      </Shell>
    );
  }

  const isOpen = record.status !== "cancelled";
  const isUpgraded = record.status === "upgraded";

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/upgrades/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to client upgrades
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.client_name}</h1>
            <Status status={upgradeStatusLabel(record)} statusClass={record.status} />
            {record.due_group === "overdue" ? <Status status="Overdue" statusClass="overdue" /> : null}
          </div>
          <p className="bim-page-description">{record.upgrade_number}</p>
          {record.status === "needs_upgrade" && !record.upgrade_date ? (
            <p className="mt-1 text-xs text-zinc-400">Set a planned date to add this upgrade to your calendar.</p>
          ) : null}
        </div>
        {isOpen ? (
          <div className="flex flex-wrap items-center gap-3">
            <AddToCalendarLink data={data} record={record} />
            {canEdit && !isUpgraded ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditing(true);
                  changeStatus("upgraded");
                }}
              >
                <Icon name="check-circle-2" className="h-4 w-4" />
                Mark as Upgraded
              </Button>
            ) : null}
            {canEdit ? (
              <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
            {canCancel ? (
              <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                <RotateCcw className="h-4 w-4" />
                Cancel Record
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      {editing && canEdit && isOpen ? (
        <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="bim-section-title">Edit upgrade details</h2>
              <p className="bim-page-description">Every field on this record can be corrected.</p>
            </div>
            <Button type="button" variant="ghost" onClick={() => { setEditing(false); setEditError(""); }}>
              <X className="h-4 w-4" />
              Close
            </Button>
          </div>
          <div className="mt-5">
            <UpgradeFormFields data={data} form={form} onField={updateField} onStatus={changeStatus} partyLookups={partyLookups} choices={choices} />
          </div>
          {editError ? <p className="mt-4 text-sm font-semibold text-[var(--tone-red-text)]">{editError}</p> : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <Button type="button" variant="primary" loading={saving} onClick={saveEdit}>
              <Save className="h-4 w-4" />
              Save Details
            </Button>
            <Button type="button" variant="secondary" onClick={() => { setEditing(false); setEditError(""); }}>
              Cancel
            </Button>
          </div>
        </section>
      ) : null}

      {cancelOpen && canCancel && isOpen ? (
        <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
          <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel upgrade record</h2>
          <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
            Cancel only if this entry was added by mistake. The record is kept, marked as cancelled.
          </p>
          <div className="mt-4">
            <Field label="Cancellation reason" required>
              <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Why is this record being cancelled?" />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button type="button" variant="danger" loading={cancelling} onClick={cancelUpgrade}>
              <RotateCcw className="h-4 w-4" />
              Confirm Cancel
            </Button>
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              Keep Record
            </Button>
          </div>
        </section>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
          <SectionTitle title="Upgrade Details" />
          <dl className="mt-4 divide-y divide-nexus-line">
            <DetailRow label={isUpgraded ? "Upgrade Date" : "Planned Date"} value={record.upgrade_date ? formatDate(record.upgrade_date) : "-"} />
            {isUpgraded ? null : <DetailRow label="Planned Time" value={upgradeTime(record) || "-"} />}
            <DetailRow
              label="Client"
              strong
              value={<EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name}</EntityLink>}
            />
            <DetailRow label="Status" value={upgradeStatusLabel(record)} highlight />
            <DetailRow label="Updater" value={<UpdaterLink data={data} id={record.updater} number={record.updater_number} />} />
            <DetailRow label="Assigned To" value={record.assigned_to_name || "-"} />
            <DetailRow label="Notes" value={record.notes || "-"} />
            {!isOpen ? <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} /> : null}
            {!isOpen ? <DetailRow label="Cancel Reason" value={record.cancel_reason || "-"} /> : null}
          </dl>
        </section>

        <aside className="rounded-lg border border-nexus-line bg-nexus-panel p-4 xl:self-start">
          <h2 className="bim-section-title">Activity</h2>
          <dl className="divide-y divide-nexus-line pt-2">
            <DetailRow label="Reference" value={record.upgrade_number} />
            <DetailRow label="Added By" value={record.created_by_name || "-"} />
            <DetailRow label="Added On" value={formatDate(record.crdate)} />
          </dl>
        </aside>
      </div>
      <RecordHistory data={data} type="client_upgrade" id={upgradeId} refreshKey={reloadKey} />
    </Shell>
  );
}

function updaterActiveStatus(updater) {
  return <Status status={updater.isactive ? "Active" : "Inactive"} statusClass={updater.isactive ? "available" : "inactive"} />;
}

function UpdaterRecordsPage({ data }) {
  const canCreate = Boolean(data.permissions?.canCreateUpdater);
  const [query, setQuery] = useState("");
  const endpoint = query.trim() ? `${data.api.updaters}?${new URLSearchParams({ q: query.trim() })}` : data.api.updaters;
  const { value, loading, error } = useUpgradeResource(endpoint, "Could not load updaters.");
  const updaters = [...(value || [])].sort(compareUpdaterNumbers);
  const countCell = (count, tone = "text-zinc-200") => (
    <td className={`px-4 py-4 font-semibold ${count ? tone : "text-zinc-400"}`}>{count === null ? "-" : formatCount(count)}</td>
  );

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Updaters</h1>
          <p className="bim-page-description">The software updaters clients are upgraded to, and how far each rollout has got.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {data.permissions?.canViewClientUpgrade ? (
            <Button as="a" href={data.routes.clientUpgradeRecords} variant="outline">
              <Icon name="refresh-cw" className="h-4 w-4" />
              Client Upgrades
            </Button>
          ) : null}
          {canCreate ? (
            <Button as="a" href={data.routes.createUpdater} variant="primary">
              <Plus className="h-4 w-4" />
              Add Updater
            </Button>
          ) : null}
        </div>
      </header>

      <section className="rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="md:flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search updater number or notes..."
          />
          <span className="text-xs text-zinc-400">{updaters.length} shown</span>
        </div>
      </section>

      <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Updater</th>
                <th className="px-4 py-3 font-medium">Release Date</th>
                <th className="px-4 py-3 font-medium">Overdue</th>
                <th className="px-4 py-3 font-medium">Planned</th>
                <th className="px-4 py-3 font-medium">Upgraded</th>
                <th className="px-4 py-3 font-medium">Notes</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading && !value ? (
                <TableMessage message="Loading updaters..." />
              ) : error ? (
                <TableMessage message={error} />
              ) : updaters.length ? (
                updaters.map((updater) => {
                  const href = `/operations/updaters/${updater.id}/`;
                  return (
                    <ClickableRow key={updater.id} href={href} className="border-t border-nexus-line hover:bg-zinc-900/70">
                      <td className="px-4 py-4">
                        <RecordNumberLink href={href}>{updater.number}</RecordNumberLink>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-zinc-300">{formatDate(updater.release_date)}</td>
                      {countCell(updater.overdue_count, "text-[var(--tone-red-text)]")}
                      {countCell(updater.planned_count)}
                      {countCell(updater.upgraded_count, "text-[var(--tone-green-text)]")}
                      <td className="px-4 py-4 text-zinc-300">{updater.notes || "-"}</td>
                      <td className="px-4 py-4">{updaterActiveStatus(updater)}</td>
                    </ClickableRow>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="7">
                    <EmptyState
                      className="border-t border-nexus-line"
                      title={query.trim() ? "No updaters match this search." : "No updaters yet."}
                      description="Add Updater records a version that clients can be upgraded to."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </Shell>
  );
}

function updaterPayload(form) {
  return {
    release_date: form.releaseDate || null,
    number: form.number.trim(),
    notes: form.notes
  };
}

// Release date, updater number, (active), notes -- the form, the edit panel and
// the summary share this order (convention 7).
function UpdaterFormFields({ form, onField, showActive = false }) {
  return (
    <>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Release Date (optional)">
          <DateInput value={form.releaseDate} onChange={(value) => onField("releaseDate", value)} />
        </Field>
        <Field label="Updater Number" required>
          <TextInput value={form.number} onChange={(value) => onField("number", value)} placeholder="e.g. 742" />
        </Field>
      </div>
      {showActive ? (
        <label className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-zinc-300">
          <input
            type="checkbox"
            checked={form.isactive}
            onChange={(event) => onField("isactive", event.target.checked)}
            className="h-4 w-4 rounded border-nexus-line bg-black"
          />
          Active (can be chosen and rolled out)
        </label>
      ) : null}
      <div className="mt-5">
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onField("notes", value)} placeholder="What this updater changes" />
        </Field>
      </div>
    </>
  );
}

function CreateUpdaterPage({ data }) {
  const [form, setForm] = useState({ releaseDate: "", number: "", notes: "" });
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveUpdater() {
    setSaving(true);
    try {
      if (!form.number.trim()) throw new Error("Enter the updater number.");
      const response = await fetch(data.api.updaters, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify(updaterPayload(form))
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save the updater.");
      }
      const saved = await response.json();
      showSuccess("Updater saved.");
      navigateAfterDelay(`/operations/updaters/${saved.id}/`);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Add Updater</h1>
              <p className="bim-page-description">Add a version that clients can be upgraded to.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button as="a" href={data.routes.updaters} variant="secondary">
                <X className="h-4 w-4" />
                Cancel
              </Button>
              <Button type="button" variant="primary" disabled={saving} onClick={saveUpdater}>
                <Save className="h-4 w-4" />
                Save Updater
              </Button>
            </div>
          </header>

          <FormSection icon="layers" title="Updater Information" subtitle="The number must be new to the catalogue.">
            <UpdaterFormFields form={form} onField={updateField} />
          </FormSection>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Updater Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Release Date" value={form.releaseDate ? formatDate(form.releaseDate) : "-"} />
              <DetailRow label="Updater Number" value={form.number || "-"} strong />
              <DetailRow label="Notes" value={form.notes || "-"} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function updaterIdFromPath(data) {
  return (data.currentPath || window.location.pathname).match(/\/operations\/updaters\/(\d+)\//)?.[1];
}

function UpdaterDetailPage({ data }) {
  const updaterId = updaterIdFromPath(data);
  const canEdit = Boolean(data.permissions?.canEditUpdater);
  const canViewUpgrades = Boolean(data.permissions?.canViewClientUpgrade);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ releaseDate: "", number: "", notes: "", isactive: true });
  const detail = useUpgradeResource(
    data.api.updaterDetail.replace("{id}", updaterId),
    "Updater was not found.",
    reloadKey
  );
  const upgrades = useUpgradeResource(
    canViewUpgrades ? `${data.api.clientUpgrades}?updater=${updaterId}` : "",
    "Could not load the clients for this updater."
  );
  const updater = detail.value;

  useEffect(() => {
    if (!updater) return;
    setForm({
      releaseDate: updater.release_date || "",
      number: updater.number,
      notes: updater.notes || "",
      isactive: updater.isactive
    });
  }, [updater]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveEdit() {
    setSaving(true);
    setEditError("");
    try {
      if (!form.number.trim()) throw new Error("Enter the updater number.");
      const response = await fetch(data.api.updaterDetail.replace("{id}", updaterId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify({ ...updaterPayload(form), isactive: form.isactive })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update the updater.");
      }
      setEditing(false);
      setMessage("Updater saved.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setEditError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  if (!updater) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          {detail.error || "Loading updater..."}
        </div>
      </Shell>
    );
  }

  const records = upgrades.value || [];
  const groups = UPDATER_CLIENT_GROUPS.map(([key, label, dueGroups]) => ({
    key,
    label,
    rows: records.filter((record) => dueGroups.includes(record.due_group))
  }));

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.updaters} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to updaters
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">Updater {updater.number}</h1>
            {updaterActiveStatus(updater)}
          </div>
          <p className="bim-page-description">Every client with this updater and where it stands.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canEdit ? (
            <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
              <Edit3 className="h-4 w-4" />
              Edit Details
            </Button>
          ) : null}
          {data.permissions?.canPlanRollout && updater.isactive ? (
            <Button as="a" href={`/operations/updaters/${updater.id}/rollout/`} variant="primary">
              <Plus className="h-4 w-4" />
              Plan Rollout
            </Button>
          ) : null}
        </div>
      </header>

      {message ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/60%)] bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {message}
        </div>
      ) : null}

      {editing && canEdit ? (
        <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
          <h2 className="bim-section-title">Edit updater details</h2>
          <div className="mt-5">
            <UpdaterFormFields form={form} onField={updateField} showActive />
          </div>
          {editError ? <p className="mt-4 text-sm font-semibold text-[var(--tone-red-text)]">{editError}</p> : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <Button type="button" variant="primary" loading={saving} onClick={saveEdit}>
              <Save className="h-4 w-4" />
              Save Details
            </Button>
            <Button type="button" variant="secondary" onClick={() => { setEditing(false); setEditError(""); }}>
              Cancel
            </Button>
          </div>
        </section>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
          <SectionTitle title="Updater Details" />
          <dl className="mt-4 divide-y divide-nexus-line">
            <DetailRow label="Release Date" value={formatDate(updater.release_date)} />
            <DetailRow label="Updater Number" value={updater.number} strong />
            <DetailRow label="Active" value={updater.isactive ? "Yes" : "No"} />
            <DetailRow label="Notes" value={updater.notes || "-"} />
          </dl>
        </section>
        <aside className="rounded-lg border border-nexus-line bg-nexus-panel p-4 xl:self-start">
          <h2 className="bim-section-title">Activity</h2>
          <dl className="divide-y divide-nexus-line pt-2">
            <DetailRow label="Added By" value={updater.created_by_name || "-"} />
            <DetailRow label="Added On" value={formatDate(updater.crdate)} />
          </dl>
        </aside>
      </div>

      {canViewUpgrades ? (
        <section className="mt-5 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel" aria-label="Clients">
          <PanelHeader title="Clients" badge={records.length ? formatCount(records.length) : null} />
          <div className="border-t border-nexus-line">
            <UpgradeTable
              data={data}
              groups={records.length ? groups : []}
              showUpdater={false}
              loading={upgrades.loading}
              error={upgrades.error}
              empty={{ title: "No clients have this updater yet.", description: "Plan Rollout adds the clients that need it." }}
            />
          </div>
        </section>
      ) : null}
      <RecordHistory data={data} type="updater" id={updaterId} refreshKey={reloadKey} />
    </Shell>
  );
}

const ROLLOUT_EXISTING_LABELS = { needs_upgrade: "Already planned", upgraded: "Already upgraded" };

// What a saved rollout did: the records created and the clients skipped.
function RolloutResult({ data, updater, result }) {
  const sections = [
    {
      key: "created",
      title: "Planned",
      rows: result.created.map((record) => ({
        id: record.id,
        number: record.upgrade_number,
        client: record.client,
        clientName: record.client_name,
        detail: record.upgrade_date ? formatDate(record.upgrade_date) : "No date"
      }))
    },
    {
      key: "skipped",
      title: "Skipped",
      rows: result.skipped.map((row) => ({
        id: row.upgrade_id,
        number: row.upgrade_number,
        client: row.client,
        clientName: row.client_name,
        detail: ROLLOUT_EXISTING_LABELS[row.status]
      }))
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Rollout saved</h1>
          <p className="bim-page-description" role="status">
            Updater {updater.number}: {formatCount(result.created.length)} planned, {formatCount(result.skipped.length)} skipped.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button as="a" href={`/operations/updaters/${updater.id}/rollout/`} variant="outline">
            Plan more clients
          </Button>
          <Button as="a" href={`/operations/updaters/${updater.id}/`} variant="primary">
            Back to updater {updater.number}
          </Button>
        </div>
      </header>

      {sections.map((section) =>
        section.rows.length ? (
          <section key={section.key} className="mb-5 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title={section.title} badge={formatCount(section.rows.length)} />
            <div className="overflow-x-auto border-t border-nexus-line">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-zinc-800/80 text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Client</th>
                    <th className="px-4 py-3 font-medium">{section.key === "created" ? "Planned Date" : "Reason"}</th>
                    <th className="px-4 py-3 font-medium">Record</th>
                  </tr>
                </thead>
                <tbody>
                  {section.rows.map((row) => {
                    const href = `/operations/upgrades/${row.id}/`;
                    return (
                      <ClickableRow key={row.id} href={href} className="border-t border-nexus-line hover:bg-zinc-900/70">
                        <td className="px-4 py-4 font-semibold text-white">
                          <EntityLink href={`/clients/${row.client}/`}>{row.clientName}</EntityLink>
                        </td>
                        <td className="px-4 py-4 text-zinc-300">{row.detail}</td>
                        <td className="px-4 py-4">
                          <RecordNumberLink href={href}>{row.number}</RecordNumberLink>
                        </td>
                      </ClickableRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null
      )}
    </Shell>
  );
}

function UpdaterRolloutPage({ data }) {
  const updaterId = updaterIdFromPath(data);
  const detail = useUpgradeResource(data.api.updaterDetail.replace("{id}", updaterId), "Updater was not found.");
  const candidates = useUpgradeResource(data.api.updaterRollout.replace("{id}", updaterId), "Could not load clients.");
  const [sharedDate, setSharedDate] = useState("");
  const [perClient, setPerClient] = useState(false);
  const [clientDates, setClientDates] = useState({});
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState([]);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const { showError } = useToast();
  const updater = detail.value;

  if (!updater) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          {detail.error || "Loading updater..."}
        </div>
      </Shell>
    );
  }

  if (result) return <RolloutResult data={data} updater={updater} result={result} />;

  const clients = candidates.value || [];
  const byId = new Map(clients.map((client) => [client.id, client]));
  const term = search.trim().toLowerCase();
  const matches = term ? clients.filter((client) => client.name.toLowerCase().includes(term)) : clients;
  const notYet = clients.filter((client) => !client.existing);
  const chosen = selected.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const skipCount = chosen.filter((client) => client.existing).length;
  // A client's own date starts from the shared one until it is changed.
  const dateFor = (id) => clientDates[id] ?? sharedDate;

  function toggleClient(id) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function saveRollout() {
    setSaving(true);
    try {
      if (!chosen.length) throw new Error("Choose at least one client.");
      const response = await fetch(data.api.updaterRollout.replace("{id}", updaterId), {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify({
          entries: chosen.map((client) => ({
            client: client.id,
            upgrade_date: (perClient ? dateFor(client.id) : sharedDate) || null
          }))
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not plan the rollout. Nothing was saved.");
      }
      setResult(await response.json());
    } catch (saveError) {
      showError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Plan Rollout</h1>
              <p className="bim-page-description">Add Needs Upgrade records for updater {updater.number}. Clients who already have it are skipped.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button as="a" href={`/operations/updaters/${updater.id}/`} variant="secondary">
                <X className="h-4 w-4" />
                Cancel
              </Button>
              <Button type="button" variant="primary" disabled={saving || !chosen.length || !updater.isactive} onClick={saveRollout}>
                <Save className="h-4 w-4" />
                Save Rollout
              </Button>
            </div>
          </header>

          {updater.isactive ? null : (
            <p className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel2 px-4 py-3 text-sm font-semibold text-zinc-300">
              Updater {updater.number} is inactive, so it cannot be rolled out.
            </p>
          )}

          <FormSection icon="refresh-cw" title="Rollout Information" subtitle="The planned date is optional.">
            {perClient ? (
              <p className="text-sm text-zinc-400">Set each client's date under Planned Dates below.</p>
            ) : (
              <div className="max-w-sm">
                <Field label="Planned Date (optional)">
                  <DateInput value={sharedDate} onChange={setSharedDate} />
                </Field>
              </div>
            )}
            <label className="mt-4 flex items-center gap-2 text-sm font-semibold text-zinc-300">
              <input
                type="checkbox"
                checked={perClient}
                onChange={(event) => setPerClient(event.target.checked)}
                className="h-4 w-4 rounded border-nexus-line bg-black"
              />
              Set a date per client
            </label>
          </FormSection>

          <FormSection icon="clients" title="Clients" subtitle="Search and tick the clients to plan.">
            <div className="flex flex-col gap-3 md:flex-row md:items-center">
              <SearchBar className="md:flex-1" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search clients..." />
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={!notYet.length} onClick={() => setSelected(notYet.map((client) => client.id))}>
                  All clients not yet on this updater ({formatCount(notYet.length)})
                </Button>
                <Button type="button" variant="secondary" disabled={!selected.length} onClick={() => setSelected([])}>
                  Clear
                </Button>
              </div>
            </div>
            <ul className="mt-4 max-h-96 divide-y divide-nexus-line overflow-auto rounded-md border border-nexus-line">
              {matches.map((client) => (
                <li key={client.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 hover:bg-nexus-panel2">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={selected.includes(client.id)}
                      onChange={() => toggleClient(client.id)}
                      className="h-4 w-4 rounded border-nexus-line bg-black"
                    />
                    <span className="min-w-0 break-words font-semibold text-zinc-200">{client.name}</span>
                    <span className="whitespace-nowrap text-xs text-zinc-400">
                      {client.current_version ? `on ${client.current_version}` : "no version recorded"}
                    </span>
                  </label>
                  {client.existing ? (
                    <a href={`/operations/upgrades/${client.existing.id}/`} className="inline-flex items-center gap-2 text-xs">
                      <Status status={ROLLOUT_EXISTING_LABELS[client.existing.status]} statusClass={client.existing.status} />
                      <span className="font-mono font-bold text-[var(--bim-orange-text)]">{client.existing.upgrade_number}</span>
                    </a>
                  ) : null}
                </li>
              ))}
              {matches.length ? null : (
                <li className="px-3 py-4 text-sm text-zinc-400">
                  {candidates.loading ? "Loading clients..." : candidates.error || "No clients match."}
                </li>
              )}
            </ul>
          </FormSection>

          {perClient && chosen.length ? (
            <FormSection icon="clock-3" title="Planned Dates" subtitle="One date per selected client; leave empty for no date.">
              <div className="grid gap-4 md:grid-cols-2">
                {chosen.map((client) => (
                  <Field key={client.id} label={client.existing ? `${client.name} (will be skipped)` : client.name}>
                    <DateInput
                      value={dateFor(client.id)}
                      disabled={Boolean(client.existing)}
                      onChange={(value) => setClientDates((current) => ({ ...current, [client.id]: value }))}
                    />
                  </Field>
                ))}
              </div>
            </FormSection>
          ) : null}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-5 xl:h-fit">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Rollout Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Planned Date" value={perClient ? "Per client" : sharedDate ? formatDate(sharedDate) : "No date"} />
              <DetailRow label="Clients Selected" value={formatCount(chosen.length)} strong />
              <DetailRow label="Updater" value={updater.number} />
              <DetailRow label="To Be Planned" value={formatCount(chosen.length - skipCount)} highlight />
              <DetailRow label="Will Be Skipped" value={formatCount(skipCount)} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function RemovalRecordsPage({ data }) {
  const canCreateRemoval = Boolean(data.permissions?.canCreateRemoval);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRemovals() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.removals}?${params.toString()}`
          : data.api.removals;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load removal records.");
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRemovals();
    return () => controller.abort();
  }, [data.api.removals, query]);

  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const currentMonth = todayLocal().slice(0, 7);
  const thisMonthCount = records.filter(
    (record) => (record.removal_date || "").slice(0, 7) === currentMonth
  ).length;
  const latestRecord = records[0];
  const removalKpis = [
    {
      label: "Removal Records",
      value: formatCount(records.length),
      detail: "permanent removals",
      icon: "package-x",
      tone: records.length > 0 ? "danger" : "neutral"
    },
    {
      label: "Removed Units",
      value: formatCount(totalUnits),
      detail: "units in these records",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "This Month",
      value: formatCount(thisMonthCount),
      detail: "removed so far this month",
      icon: "clock-3",
      tone: thisMonthCount > 0 ? "warning" : "neutral"
    },
    {
      label: "Latest Removal",
      value: latestRecord ? formatDate(latestRecord.removal_date) : "-",
      detail: latestRecord?.removal_number || "no removals yet",
      icon: "shield-alert",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Removal Records</h1>
          <p className="bim-page-description">Track units permanently removed from inventory for damage, loss, theft, or write-off.</p>
        </div>
        {canCreateRemoval ? (
          <Button as="a" href={data.routes.createRemoval} variant="primary">
            <Plus className="h-4 w-4" />
            Remove Unit
          </Button>
        ) : null}
      </header>

      <KpiGrid items={removalKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search removal number, reason, notes, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <RemovalRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function RemovalRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Removal</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Removal Date</th>
              <th className="px-4 py-3 font-medium">Units</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading removal records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/removals/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/removals/${record.id}/`}>
                      {record.removal_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Removed by {record.removed_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-white">{record.reason_label || "-"}</td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.removal_date)}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="4">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No removal records yet."
                    description="Remove Unit permanently takes a unit out of inventory for damage, loss, theft, or write-off."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RemovalRecordDetailPage({ data }) {
  const removalId = (data.currentPath || window.location.pathname).match(/\/operations\/removals\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRemoval() {
      setLoading(true);
      setError("");
      try {
        const endpoint = data.api.removalDetail.replace("{id}", removalId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(response.status === 404 ? "Removal record was not found." : "Could not load removal record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRemoval();
    return () => controller.abort();
  }, [data.api.removalDetail, removalId]);

  if (loading) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading removal record...
        </div>
      </Shell>
    );
  }

  if (error || !record) {
    return (
      <Shell data={data}>
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error || "Removal record was not found."}
        </div>
      </Shell>
    );
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href="/operations/removals/" className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to removals
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.removal_number}</h1>
            <Status status="Removed" statusClass="removed" />
          </div>
          <p className="bim-page-description">This removal is permanent. Units do not return to active stock.</p>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
            <SectionTitle title="Removal Details" />
            <dl className="mt-4 divide-y divide-nexus-line">
              <DetailRow label="Removal Date" value={formatDate(record.removal_date)} />
              <DetailRow label="Reason" value={record.reason_label || "-"} />
              <DetailRow label="Removed By" value={record.removed_by_name || "-"} />
              <DetailRow label="Notes" value={record.notes || "-"} />
            </dl>
          </section>

          <RemovalItemsTable items={record.items || []} />
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Removal Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Reference" value={record.removal_number} />
              <DetailRow label="Units" value={record.total_units || 0} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function RemovalItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Removed Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Unit ID</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">{entry.generic ? `${formatCount(entry.count)} units` : `#${item.product_unit}`}</td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No removed units are linked to this record.
        </p>
      )}
    </section>
  );
}

function CreateRemovalPage({ data }) {
  const today = todayLocal();
  const [form, setForm] = useState({
    removalDate: today,
    reason: "",
    notes: ""
  });
  const [units, setUnits] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const response = await fetch(`${data.api.productUnits}?exclude_status=sold,removed&with_location=1`, {
        signal: controller.signal
      });
      setUnits(response.ok ? await response.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.productUnits]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveRemoval() {
    setSaving(true);
    try {
      if (!form.reason || !selectedUnits.length) {
        throw new Error("Reason and at least one stock unit are required.");
      }

      const response = await fetch(data.api.removals, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          reason: form.reason,
          removal_date: form.removalDate || null,
          notes: form.notes,
          unit_ids: selectedUnits.map((unit) => unit.id)
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create removal record.");
      }

      const created = await response.json();
      showSuccess("Unit removed from inventory.");
      navigateAfterDelay(created.id ? `/operations/removals/${created.id}/` : data.routes.removalRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Remove Unit</h1>
              <p className="bim-page-description">Permanently remove a unit from inventory for damage, loss, theft, or write-off.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/removals/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveRemoval} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="package-x" className="h-4 w-4" />
                Save Removal
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="package-x" title="Removal Information" subtitle="Permanent removal details for selected stock units.">
              <div className="grid gap-5">
                <Field label="Removal Date">
                  <DateInput value={form.removalDate} onChange={(value) => updateField("removalDate", value)} />
                </Field>
                <Field label="Reason" required>
                  <SelectInput
                    value={form.reason}
                    onChange={(value) => updateField("reason", value)}
                    options={REMOVAL_REASON_OPTIONS}
                    placeholder="Select a reason..."
                  />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Eligible Units" subtitle="Any unit not already sold or removed can be selected -- available, reserved, issued, or in repair.">
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search product, SKU, barcode, or serial..."
              />
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit, available) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">
                          {unit.product_name}
                          <AvailableCount available={available} className="ml-2" />
                        </span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                        {unit.location && unit.status !== "available" ? (
                          <span className="mt-1 block text-xs text-zinc-400">{unit.location.text}</span>
                        ) : null}
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No units selected for removal yet." />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Removal Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Removal Date" value={formatDate(form.removalDate)} />
              <DetailRow
                label="Reason"
                value={REMOVAL_REASON_OPTIONS.find(([value]) => value === form.reason)?.[1] || "-"}
              />
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function ClientReturnRecordsPage({ data }) {
  const canCreateClientReturn = Boolean(data.permissions?.canCreateClientReturn);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadClientReturns() {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        const endpoint = params.toString()
          ? `${data.api.clientReturns}?${params.toString()}`
          : data.api.clientReturns;
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Could not load client return records.");
        }
        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadClientReturns();
    return () => controller.abort();
  }, [data.api.clientReturns, query]);

  const totalUnits = records.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const repairCount = records.filter((record) => record.resolution === "repair").length;
  const latestRecord = records[0];
  const returnKpis = [
    {
      label: "Client Returns",
      value: formatCount(records.length),
      detail: "operational return records",
      icon: "reset",
      tone: "green"
    },
    {
      label: "Returned Units",
      value: formatCount(totalUnits),
      detail: "sold units brought back",
      icon: "layers",
      tone: "blue"
    },
    {
      label: "Sent To Repair",
      value: formatCount(repairCount),
      detail: "records resolved to repair",
      icon: "wrench",
      tone: repairCount > 0 ? "warning" : "neutral"
    },
    {
      label: "Latest Return",
      value: latestRecord ? formatDate(latestRecord.return_date) : "-",
      detail: latestRecord?.return_number || "no returns yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Client Returns</h1>
          <p className="bim-page-description">Record sold units that came back from a client.</p>
        </div>
        {canCreateClientReturn ? (
          <Button as="a" href={data.routes.createClientReturn} variant="primary">
            <Plus className="h-4 w-4" />
            Create Client Return
          </Button>
        ) : null}
      </header>

      <KpiGrid items={returnKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search return number, delivery, client, received from, reason, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <ClientReturnRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function ClientReturnRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Return</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Received From</th>
              <th className="px-4 py-3 font-medium">Return Date</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Resolution</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading client return records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/client-returns/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/client-returns/${record.id}/`}>
                      {record.return_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">
                      {record.delivery_number ? <EntityLink href={record.delivery ? `/operations/deliveries/${record.delivery}/` : null} className="font-normal">{record.delivery_number}</EntityLink> : "delivery linked by item"}
                    </p>
                  </td>
                  <td className="px-4 py-4 font-semibold text-white">
                    <EntityLink href={record.client_id ? `/clients/${record.client_id}/` : null}>{record.client_name || record.customer_name || "-"}</EntityLink>
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{record.received_from || "-"}</td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.return_date)}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <Status status={clientReturnResolutionLabel(record.resolution)} statusClass={record.resolution} />
                  </td>
                  <td className="px-4 py-4">
                    <Status status={clientReturnStatusLabel(record)} statusClass={clientReturnStatusClass(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="7">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No client returns yet."
                    description="Create Client Return records sold stock that came back without changing the original delivery."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ClientReturnRecordDetailPage({ data }) {
  const returnId = (data.currentPath || window.location.pathname).match(/\/operations\/client-returns\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionMessage, setCorrectionMessage] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    returnDate: "",
    receivedFrom: "",
    reason: "",
    notes: ""
  });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();

  const isCancelled = record?.status === "cancelled" || record?.isactive === false;
  const canEditClientReturn = Boolean(data.permissions?.canEditClientReturn);
  const canCancelClientReturn = Boolean(data.permissions?.canCancelClientReturn);

  useEffect(() => {
    const controller = new AbortController();

    async function loadClientReturn() {
      setLoading(true);
      setError("");
      setNotFound(false);
      try {
        const endpoint = data.api.clientReturnDetail.replace("{id}", returnId);
        const response = await fetch(endpoint, { signal: controller.signal });
        if (response.status === 404) {
          setNotFound(true);
          setRecord(null);
          return;
        }
        if (!response.ok) {
          throw new Error("Could not load client return record.");
        }
        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadClientReturn();
    return () => controller.abort();
  }, [data.api.clientReturnDetail, returnId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      returnDate: record.return_date || "",
      receivedFrom: record.received_from || "",
      reason: record.reason || "",
      notes: record.notes || ""
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  async function saveClientReturnCorrection() {
    if (!canEditClientReturn) return;
    setSavingCorrection(true);
    setCorrectionError("");
    setCorrectionMessage("");
    try {
      const endpoint = data.api.clientReturnDetail.replace("{id}", returnId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          return_date: correctionForm.returnDate,
          received_from: correctionForm.receivedFrom,
          reason: correctionForm.reason,
          notes: correctionForm.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update client return record.");
      }
      setEditing(false);
      setCorrectionMessage("Client return details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function cancelClientReturnRecord() {
    if (!canCancelClientReturn) return;
    setCancelling(true);
    setCorrectionMessage("");
    try {
      if (!cancelReason.trim()) {
        throw new Error("Enter a cancellation reason.");
      }
      const endpoint = data.api.clientReturnDetail.replace("{id}", returnId).replace(/\/$/, "/cancel/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ cancel_reason: cancelReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not cancel client return record.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setCorrectionMessage("Client return cancelled. Linked units were moved back to sold, and any linked repair record was cancelled too.");
      setReloadKey((current) => current + 1);
    } catch (cancelSaveError) {
      showError(cancelSaveError.message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.clientReturnRecords} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to client returns
          </a>
          {record ? (
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="bim-page-title">{record.return_number}</h1>
              <Status status={clientReturnStatusLabel(record)} statusClass={clientReturnStatusClass(record)} />
              <Status status={clientReturnResolutionLabel(record.resolution)} statusClass={record.resolution} />
            </div>
          ) : (
            <h1 className="bim-page-title">Client Return Record</h1>
          )}
          <p className="bim-page-description">
            Client return is not a delivery cancellation and not a financial refund or credit.
          </p>
        </div>
        {record ? (
          <div className="flex flex-wrap items-center gap-3">
            <PrintNoteButton data={data} type="client_return" id={returnId} record={record} />
            {!isCancelled && canEditClientReturn ? (
              <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
            {!isCancelled && canCancelClientReturn ? (
              <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                <RotateCcw className="h-4 w-4" />
                Cancel Record
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      {correctionMessage ? (
        <section className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/50%)] bg-green-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {correctionMessage}
        </section>
      ) : null}

      {loading ? (
        <div className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-zinc-400">
          Loading client return record...
        </div>
      ) : error ? (
        <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-[var(--tone-red-text)]">
          {error}
        </div>
      ) : notFound ? (
        <EmptyState
          className="rounded-lg border border-nexus-line bg-nexus-panel"
          title="Client return record not found."
          description="The record may have been removed or you may not have access."
        />
      ) : record ? (
        <>
          {editing && canEditClientReturn ? (
            <ClientReturnCorrectionPanel
              form={correctionForm}
              saving={savingCorrection}
              error={correctionError}
              onFieldChange={updateCorrectionField}
              onCancel={() => {
                setEditing(false);
                setCorrectionError("");
              }}
              onSave={saveClientReturnCorrection}
            />
          ) : null}

          {cancelOpen && canCancelClientReturn ? (
            <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel client return record</h2>
                  <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
                    Cancellation is only allowed while the returned units are still untouched. If the return sent a unit to repair, the linked repair record is cancelled too.
                  </p>
                </div>
                <Button type="button" variant="ghost" onClick={() => setCancelOpen(false)}>
                  <X className="h-4 w-4" />
                  Close
                </Button>
              </div>
              <div className="mt-4">
                <Field label="Cancellation reason" required>
                  <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Explain the client return mistake" />
                </Field>
              </div>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button type="button" variant="danger" loading={cancelling} onClick={cancelClientReturnRecord}>
                  <RotateCcw className="h-4 w-4" />
                  Confirm Cancel
                </Button>
                <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
                  Keep Record
                </Button>
              </div>
            </section>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0 space-y-5">
              <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
                <SectionTitle title="Return Details" />
                <dl className="mt-4 divide-y divide-nexus-line">
                  <DetailRow label="Return Date" value={formatDate(record.return_date)} />
                  <DetailRow label="Original Delivery" value={record.delivery_number ? <EntityLink href={record.delivery ? `/operations/deliveries/${record.delivery}/` : null}>{record.delivery_number}</EntityLink> : "-"} />
                  <DetailRow
                    label="Client"
                    value={
                      record.client_id ? (
                        <a href={`/clients/${record.client_id}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                          {record.client_name}
                        </a>
                      ) : (
                        record.client_name || record.customer_name || "-"
                      )
                    }
                  />
                  <DetailRow label="Received From" value={record.received_from || "-"} />
                  <DetailRow label="Reason" value={record.reason || "-"} />
                  <DetailRow label="Resolution" value={clientReturnResolutionLabel(record.resolution)} />
                  <DetailRow label="Received By" value={record.received_by_name || "-"} />
                  <DetailRow label="Notes" value={record.notes || "-"} />
                  {record.resolution === "repair" && record.repair_record_number ? (
                    <DetailRow
                      label="Repair Record"
                      value={
                        <a
                          href={`/operations/repairs/${record.repair_record_id}/`}
                          className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
                        >
                          {record.repair_record_number}
                        </a>
                      }
                    />
                  ) : null}
                  {record.resolution === "repair" && record.repair_record_number ? (
                    <DetailRow
                      label="Supplier"
                      value={record.repair_vendor_name || <Status status="No supplier assigned" statusClass="no_vendor" />}
                    />
                  ) : null}
                  {isCancelled ? (
                    <>
                      <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} />
                      <DetailRow label="Cancel Reason" value={record.cancel_reason || "-"} />
                    </>
                  ) : null}
                </dl>
              </section>

              <ClientReturnItemsTable items={record.items || []} />
            </div>

            <aside className="space-y-4">
              <section className="rounded-lg border border-nexus-line bg-nexus-panel">
                <PanelHeader title="Return Summary" />
                <dl className="divide-y divide-nexus-line p-4">
                  <DetailRow label="Return Date" value={formatDate(record.return_date)} />
                  <DetailRow label="Reference" value={record.return_number} />
                  <DetailRow label="Resolution" value={clientReturnResolutionLabel(record.resolution)} />
                  <DetailRow label="Status" value={clientReturnStatusLabel(record)} />
                  <DetailRow label="Units" value={record.total_units || 0} strong />
                </dl>
              </section>
            </aside>
          </div>
        </>
      ) : null}
      <SignatureSection data={data} type="client_return" id={returnId} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="client_return" id={returnId} refreshKey={reloadKey} />
    </Shell>
  );
}

function ClientReturnCorrectionPanel({ form, saving, error, onFieldChange, onCancel, onSave }) {
  return (
    <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit client return details</h2>
          <p className="bim-page-description">
            Safe edits are limited to return date, received from, reason, and notes. The client comes from the unit's delivery and cannot be changed here.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Return Date" required>
          <DateInput value={form.returnDate} onChange={(value) => onFieldChange("returnDate", value)} />
        </Field>
        <Field label="Received From">
          <TextInput value={form.receivedFrom} onChange={(value) => onFieldChange("receivedFrom", value)} />
        </Field>
        <Field label="Reason">
          <TextInput value={form.reason} onChange={(value) => onFieldChange("reason", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function ClientReturnItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Returned Units" badge={`${formatCount(items.length)} units`} />
      {items.length ? (
        <div className="overflow-x-auto border-t border-nexus-line">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-800/80 text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Original Delivery</th>
                <th className="px-4 py-3 font-medium">Serial</th>
                <th className="px-4 py-3 font-medium">Current Status</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line hover:bg-nexus-panel2/60">
                  <td className="px-4 py-3 font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--bim-orange-text)]">{item.product_sku || "-"}</td>
                  <td className="px-4 py-3 text-zinc-400">
                    {item.delivery_number ? <EntityLink href={item.delivery ? `/operations/deliveries/${item.delivery}/` : null} className="font-normal">{item.delivery_number}</EntityLink> : "-"}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-3">
                    <Status status={item.product_unit_status_label || item.product_unit_status} statusClass={item.product_unit_status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-nexus-line px-4 py-5 text-sm text-zinc-500">
          No returned units are linked to this record.
        </p>
      )}
    </section>
  );
}

function CreateClientReturnPage({ data }) {
  const today = todayLocal();
  const deliveryId = new URLSearchParams(window.location.search).get("delivery") || "";
  const [form, setForm] = useState({
    receivedFrom: "",
    returnDate: today,
    reason: "",
    resolution: "available",
    repairVendor: "",
    notes: ""
  });
  const [units, setUnits] = useState([]);
  // Generic (no-serial) sold units, one group per product and client; each
  // group lists its unit ids oldest delivery first.
  const [genericGroups, setGenericGroups] = useState([]);
  const [query, setQuery] = useState("");
  const partyLookups = usePartyLookups(data, { suppliers: true });
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        if (deliveryId) params.set("delivery", deliveryId);
        const [response, groupsResponse] = await Promise.all([
          fetch(`${data.api.clientReturns}returnable-units/?${params.toString()}`, { signal: controller.signal }),
          fetch(`${data.api.clientReturns}returnable-generic-groups/?${params.toString()}`, { signal: controller.signal })
        ]);
        setUnits(response.ok ? await response.json() : []);
        setGenericGroups(groupsResponse.ok ? await groupsResponse.json() : []);
        setLoadError("");
      } catch (loadFailure) {
        if (loadFailure.name !== "AbortError") {
          setLoadError("Could not load sold stock units.");
        }
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [data.api.clientReturns, query, deliveryId]);

  // The client is never chosen: it is the client of the selected units' latest
  // delivery. Once the first unit is picked, only that client's units are offered.
  const returnClient = selectedUnits[0]?.client || null;
  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const realRows = buildUnitPickerRows(
    units.filter((unit) => !returnClient || unit.blocked_reason || unit.client?.id === returnClient.id),
    selectedIds,
    "",
    { requireQuery: false, groupGeneric: false }
  );
  // A group's units are already filtered to what a return accepts; the quantity
  // picked takes the oldest deliveries first (rank = server order).
  const genericRows = buildUnitPickerRows(
    genericGroups
      .filter((group) => !returnClient || group.client.id === returnClient.id)
      .flatMap((group) =>
        group.unit_ids.map((id, rank) => ({
          id,
          rank,
          product: group.product,
          product_name: group.product_name,
          product_sku: group.product_sku,
          serial_number: "",
          serial_is_generated: true,
          status: "sold",
          status_label: "Sold",
          client: group.client,
          countLabel: "returnable"
        }))
      ),
    selectedIds,
    "",
    { requireQuery: false }
  );
  const pickerRows = [...realRows, ...genericRows];

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
    setQuery("");
  }

  // Sold units are not preloaded: a scanned serial is searched on the server, and
  // once its results arrive an exact serial match is added straight away.
  const pendingScan = useRef("");
  useEffect(() => {
    const code = pendingScan.current;
    if (!code || query !== code) return;
    pendingScan.current = "";
    const match = findUnitBySerial(
      units.filter((unit) => !returnClient || unit.client?.id === returnClient.id),
      code
    );
    if (!match) return;
    if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }, [units]);

  function handleScan(code) {
    pendingScan.current = code;
    setQuery(code);
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveClientReturn() {
    setSaving(true);
    try {
      if (!selectedUnits.length) {
        throw new Error("Select at least one sold stock unit.");
      }
      if (form.resolution === "repair" && !form.repairVendor) {
        throw new Error("Choose the supplier for units going to repair.");
      }

      const payload = {
        received_from: form.receivedFrom,
        return_date: form.returnDate || null,
        reason: form.reason,
        resolution: form.resolution,
        ...(form.resolution === "repair"
          ? supplierPayload(form.repairVendor, partyLookups.suppliers, "repair_vendor", "repair_vendor_name_input")
          : {}),
        notes: form.notes,
        unit_ids: selectedUnits.map((unit) => unit.id)
      };
      if (deliveryId) {
        payload.delivery = Number(deliveryId);
      }

      const response = await fetch(data.api.clientReturns, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create client return.");
      }

      const created = await response.json();
      showSuccess("Client return created.");
      navigateAfterDelay(created.id ? `/operations/client-returns/${created.id}/` : data.routes.clientReturnRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Create Client Return</h1>
              <p className="bim-page-description">
                Record sold stock returned by a client. This is not a delivery cancellation and not a financial refund or credit.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/client-returns/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveClientReturn} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="reset" className="h-4 w-4" />
                Save Client Return
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="reset" title="Client Return Information" subtitle="Original delivery remains completed; this creates a separate operational return record.">
              <div className="grid gap-5">
                <Field label="Return Date">
                  <DateInput value={form.returnDate} onChange={(value) => updateField("returnDate", value)} />
                </Field>
                <Field label="Client">
                  <div className="flex h-10 items-center rounded-md border border-nexus-line bg-nexus-panel2 px-3 text-sm text-zinc-300">
                    {returnClient ? returnClient.name : "Taken from the selected units' latest delivery"}
                  </div>
                </Field>
                <Field label="Received From">
                  <TextInput value={form.receivedFrom} onChange={(value) => updateField("receivedFrom", value)} placeholder="Person who returned the unit" />
                </Field>
                <Field label="Resolution" required>
                  <SelectInput
                    value={form.resolution}
                    onChange={(value) => {
                      updateField("resolution", value);
                      if (value !== "repair") updateField("repairVendor", "");
                    }}
                    options={[
                      ["available", "Return to available"],
                      ["repair", "Send to repair"]
                    ]}
                  />
                </Field>
                {form.resolution === "repair" ? (
                  <SearchableCreatableSelect
                    label="Supplier"
                    required
                    value={form.repairVendor}
                    onChange={(value) => updateField("repairVendor", value)}
                    options={partyLookups.suppliers}
                    onCreate={pendingNamedPartyCreator(partyLookups.suppliers, partyLookups.setSuppliers)}
                    placeholder="Search or create supplier..."
                    helperText="All units in this return are sent to this supplier. Split into separate returns for different suppliers."
                  />
                ) : null}
                <Field label="Reason">
                  <TextInput value={form.reason} onChange={(value) => updateField("reason", value)} placeholder="Reason for the return" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Sold Units" subtitle="Only Sold units can be returned. All units in one return must come from the same client.">
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search by serial number, product, or SKU..."
              />
              {returnClient ? (
                <p className="mt-2 text-xs text-zinc-500">Only units delivered to {returnClient.name} are offered.</p>
              ) : null}
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      disabled={Boolean(unit.blocked_reason)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">{unit.product_name}</span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                        <span className="mt-1 block text-xs text-zinc-500">
                          {unit.blocked_reason || `${unit.client?.name || ""} - ${unit.delivery_number}`}
                        </span>
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No sold units selected for client return yet." />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Return Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Return Date" value={formatDate(form.returnDate)} />
              <DetailRow label="Client" value={returnClient?.name || "-"} />
              <DetailRow label="Resolution" value={clientReturnResolutionLabel(form.resolution)} />
              {form.resolution === "repair" ? (
                <DetailRow
                  label="Supplier"
                  value={partyLookups.suppliers.find((supplier) => String(supplier.id) === String(form.repairVendor))?.name || "-"}
                />
              ) : null}
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function DeliveryRecordsPage({ data }) {
  const canCreateDelivery = Boolean(data.permissions?.canCreateDelivery);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());

    async function loadDeliveryRecords() {
      setLoading(true);
      setError("");
      try {
        const endpoint = params.toString()
          ? `${data.api.deliveries}?${params.toString()}`
          : data.api.deliveries;
        const response = await fetch(endpoint, { signal: controller.signal });

        if (!response.ok) {
          throw new Error("Could not load delivery records.");
        }

        setRecords(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadDeliveryRecords();
    return () => controller.abort();
  }, [data.api.deliveries, query]);

  // Warranty returns are zero-value hand-backs of repaired units, not sales, so
  // they stay out of these totals (they still show in the table below).
  const saleRecords = records.filter((record) => !record.is_warranty_return);
  const totalUnits = saleRecords.reduce((sum, record) => sum + Number(record.total_units || 0), 0);
  const recentRecord = saleRecords[0];
  const completedCount = saleRecords.filter((record) => record.status === "completed").length;
  const deliveryKpis = [
    {
      label: "Delivery Records",
      value: formatCount(saleRecords.length),
      detail: "stock exit records",
      icon: "delivery",
      tone: "indigo"
    },
    {
      label: "Delivered Units",
      value: formatCount(totalUnits),
      detail: "physical units issued",
      icon: "box",
      tone: "blue"
    },
    {
      label: "Completed",
      value: formatCount(completedCount),
      detail: "operational delivery records",
      icon: "check-circle-2",
      tone: "green"
    },
    {
      label: "Latest Delivery",
      value: recentRecord ? formatDate(recentRecord.delivery_date) : "-",
      detail: recentRecord?.delivery_number || "no deliveries yet",
      icon: "clock-3",
      tone: "neutral"
    }
  ];

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Delivery Records</h1>
          <p className="bim-page-description">Review operational stock-out records.</p>
        </div>
        {canCreateDelivery ? (
          <Button as="a" href={data.routes.createDelivery} variant="primary">
            <Plus className="h-4 w-4" />
            Create Delivery
          </Button>
        ) : null}
      </header>

      <KpiGrid items={deliveryKpis} />

      <section className="mt-4 rounded-lg border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onScan={setQuery}
            placeholder="Search delivery number, client, receiver, invoice, product, or serial..."
          />
          <span className="text-xs text-zinc-500">{records.length} records</span>
        </div>
      </section>

      <DeliveryRecordsTable records={records} loading={loading} error={error} />
    </Shell>
  );
}

function DeliveryRecordsTable({ records, loading, error }) {
  return (
    <section className="mt-4 overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Delivery</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Delivery Date</th>
              <th className="px-4 py-3 font-medium">Invoice</th>
              <th className="px-4 py-3 font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableMessage message="Loading delivery records..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : records.length ? (
              records.map((record) => (
                <ClickableRow key={record.id} href={`/operations/deliveries/${record.id}/`} className="border-t border-nexus-line hover:bg-zinc-900/70">
                  <td className="px-4 py-4">
                    <RecordNumberLink href={`/operations/deliveries/${record.id}/`}>
                      {record.delivery_number}
                    </RecordNumberLink>
                    <p className="mt-1 text-xs text-zinc-500">Created by {record.created_by_name || "-"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-semibold text-white">
                      <EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name || record.customer_name || "-"}</EntityLink>
                    </p>
                    {record.is_warranty_return ? (
                      <div className="mt-1">
                        <Status status="Warranty return" statusClass="warranty" />
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-zinc-500">Stock exit</p>
                    )}
                  </td>
                  <td className="px-4 py-4 text-zinc-300">{formatDate(record.delivery_date)}</td>
                  <td className="px-4 py-4 font-mono text-xs text-zinc-400">{record.invoice_number || "-"}</td>
                  <td className="px-4 py-4">
                    <p className="font-bold text-white">{formatCount(record.total_units || 0)}</p>
                    <p className="mt-1 text-xs text-zinc-500">{formatCount(record.items?.length || 0)} lines</p>
                  </td>
                  <td className="px-4 py-4">
                    <Status status={deliveryStatusLabel(record)} statusClass={deliveryStatusClass(record)} />
                  </td>
                </ClickableRow>
              ))
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No delivery records yet."
                    description="Create Delivery will create the first operational stock-out record."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function DeliveryRecordDetailPage({ data }) {
  const deliveryId = (data.currentPath || window.location.pathname).match(/\/operations\/deliveries\/(\d+)\//)?.[1];
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [correctionMessage, setCorrectionMessage] = useState("");
  const [correctionForm, setCorrectionForm] = useState({
    customerName: "",
    receiverName: "",
    invoiceNumber: "",
    deliveryDate: "",
    notes: "",
    items: []
  });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const { showError } = useToast();

  const isCancelled = record?.status === "cancelled" || record?.isactive === false;
  const canEditDelivery = Boolean(data.permissions?.canEditDelivery);
  const canCancelDelivery = Boolean(data.permissions?.canCancelDelivery);
  const canCreateClientReturn = Boolean(data.permissions?.canCreateClientReturn);

  useEffect(() => {
    const controller = new AbortController();

    async function loadDeliveryRecord() {
      setLoading(true);
      setError("");
      setNotFound(false);
      try {
        const endpoint = data.api.deliveryDetail.replace("{id}", deliveryId);
        const response = await fetch(endpoint, { signal: controller.signal });

        if (response.status === 404) {
          setNotFound(true);
          setRecord(null);
          return;
        }
        if (!response.ok) {
          throw new Error("Could not load delivery record.");
        }

        setRecord(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") {
          setError(loadError.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadDeliveryRecord();
    return () => controller.abort();
  }, [data.api.deliveryDetail, deliveryId, reloadKey]);

  useEffect(() => {
    if (!record) return;
    setCorrectionForm({
      customerName: record.customer_name || "",
      receiverName: record.receiver_name || "",
      invoiceNumber: record.invoice_number || "",
      deliveryDate: record.delivery_date || "",
      notes: record.notes || "",
      items: (record.items || []).map((item) => ({
        id: item.id,
        notes: item.notes || ""
      }))
    });
  }, [record]);

  function updateCorrectionField(field, value) {
    setCorrectionForm((current) => ({ ...current, [field]: value }));
  }

  function updateCorrectionItem(itemId, value) {
    setCorrectionForm((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.id === itemId ? { ...item, notes: value } : item
      )
    }));
  }

  async function saveDeliveryCorrection() {
    if (!canEditDelivery) return;
    setSavingCorrection(true);
    setCorrectionError("");
    setCorrectionMessage("");
    try {
      const endpoint = data.api.deliveryDetail.replace("{id}", deliveryId);
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          customer_name: correctionForm.customerName,
          receiver_name: correctionForm.receiverName,
          invoice_number: correctionForm.invoiceNumber,
          delivery_date: correctionForm.deliveryDate,
          notes: correctionForm.notes,
          items: correctionForm.items.map((item) => ({
            id: item.id,
            notes: item.notes || ""
          }))
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update delivery record.");
      }
      setEditing(false);
      setCorrectionMessage("Delivery details updated.");
      setReloadKey((current) => current + 1);
    } catch (saveError) {
      setCorrectionError(saveError.message);
    } finally {
      setSavingCorrection(false);
    }
  }

  async function cancelDeliveryRecord() {
    if (!canCancelDelivery) return;
    setCancelling(true);
    setCorrectionMessage("");
    try {
      if (!cancelReason.trim()) {
        throw new Error("Enter a cancellation reason.");
      }
      const endpoint = data.api.deliveryDetail.replace("{id}", deliveryId).replace(/\/$/, "/cancel/");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({ cancel_reason: cancelReason })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not cancel delivery record.");
      }
      setCancelOpen(false);
      setCancelReason("");
      setCorrectionMessage("Delivery record cancelled. Linked untouched sold units were moved back to available stock.");
      setReloadKey((current) => current + 1);
    } catch (cancelSaveError) {
      showError(cancelSaveError.message);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.deliveryRecords} className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            <ChevronRight className="h-4 w-4 rotate-180" />
            Back to Delivery Records
          </a>
          <h1 className="mt-3 bim-page-title">Delivery Record</h1>
          <p className="bim-page-description">Operational stock-out detail.</p>
        </div>
        {record ? (
          <div className="flex flex-wrap items-center gap-3">
            <Status status={deliveryStatusLabel(record)} statusClass={deliveryStatusClass(record)} />
            {record.is_warranty_return ? <Status status="Warranty return" statusClass="warranty" /> : null}
            <PrintNoteButton data={data} type="delivery" id={deliveryId} record={record} />
            {!isCancelled && (canCreateClientReturn || canEditDelivery || canCancelDelivery) ? (
              <>
                {canCreateClientReturn ? (
                  <Button as="a" href={`/operations/client-returns/new/?delivery=${record.id}`} variant="outline">
                    <Icon name="reset" className="h-4 w-4" />
                    Create Client Return
                  </Button>
                ) : null}
                {canEditDelivery ? (
                  <Button type="button" variant="outline" onClick={() => setEditing((current) => !current)}>
                    <Edit3 className="h-4 w-4" />
                    Edit Details
                  </Button>
                ) : null}
                {canCancelDelivery ? (
                  <Button type="button" variant="secondary" onClick={() => setCancelOpen((current) => !current)}>
                    <RotateCcw className="h-4 w-4" />
                    Cancel Record
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
      </header>

      {correctionMessage ? (
        <section className="mb-4 rounded-lg border border-[rgb(var(--bim-green-rgb)/50%)] bg-green-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-green-text)]">
          {correctionMessage}
        </section>
      ) : null}

      {loading ? (
        <section className="rounded-lg border border-nexus-line bg-nexus-panel p-6 text-sm text-zinc-500">
          Loading delivery record...
        </section>
      ) : error ? (
        <section className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-6 text-sm font-semibold text-[var(--tone-red-text)]">
          {error}
        </section>
      ) : notFound ? (
        <EmptyState
          className="rounded-lg border border-nexus-line bg-nexus-panel"
          title="Delivery record not found."
          description="The record may have been removed or you may not have access."
        />
      ) : record ? (
        <>
        {editing && canEditDelivery ? (
          <DeliveryCorrectionPanel
            form={correctionForm}
            items={record.items || []}
            saving={savingCorrection}
            error={correctionError}
            onFieldChange={updateCorrectionField}
            onItemChange={updateCorrectionItem}
            onCancel={() => {
              setEditing(false);
              setCorrectionError("");
            }}
            onSave={saveDeliveryCorrection}
          />
        ) : null}

        {cancelOpen && canCancelDelivery ? (
          <section className="mb-5 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div>
                <h2 className="text-sm font-bold text-[var(--tone-red-text)]">Cancel delivery record</h2>
                <p className="mt-1 text-sm text-[rgb(var(--bim-red-rgb)/80%)]">
                  Cancellation is only allowed while linked units are still active, sold, and untouched. Wrong unit, product, or serial entries should be cancelled and recreated when safe.
                </p>
              </div>
              <Button type="button" variant="ghost" onClick={() => setCancelOpen(false)}>
                <X className="h-4 w-4" />
                Close
              </Button>
            </div>
            <div className="mt-4">
              <Field label="Cancellation reason" required>
                <TextInput value={cancelReason} onChange={setCancelReason} placeholder="Explain the delivery mistake" />
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button type="button" variant="danger" loading={cancelling} onClick={cancelDeliveryRecord}>
                <RotateCcw className="h-4 w-4" />
                Confirm Cancel
              </Button>
              <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
                Keep Record
              </Button>
            </div>
          </section>
        ) : null}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-5">
            <section className="rounded-lg border border-nexus-line bg-nexus-panel p-5">
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <p className="bim-section-title">Delivery Number</p>
                  <h2 className="mt-2 font-mono text-2xl font-bold text-[var(--bim-orange-text)]">{record.delivery_number}</h2>
                </div>
                <div className="grid gap-3 text-sm md:min-w-48 md:text-right">
                  <div>
                    <p className="bim-helper-text">Delivery Date</p>
                    <p className="mt-1 text-zinc-300">{formatDate(record.delivery_date)}</p>
                  </div>
                  <div>
                    <p className="bim-helper-text">Status</p>
                    <p className="mt-1 text-zinc-300">{deliveryStatusLabel(record)}</p>
                  </div>
                </div>
              </div>

              <dl className="mt-5 grid gap-4 md:grid-cols-2">
                <DetailRow label="Client" value={<EntityLink href={record.client ? `/clients/${record.client}/` : null}>{record.client_name || record.customer_name || "-"}</EntityLink>} strong />
                <DetailRow label="Receiver" value={record.receiver_name || "-"} />
                <DetailRow label="Delivery Date" value={formatDate(record.delivery_date)} />
                <DetailRow label="Invoice Number" value={record.invoice_number || "-"} />
                {record.from_reservation_number ? (
                  <DetailRow
                    label="From Reservation"
                    value={
                      <a href={`/operations/reservations/${record.from_reservation}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                        {record.from_reservation_number}
                      </a>
                    }
                  />
                ) : null}
                {record.from_repair_number ? (
                  <DetailRow
                    label="From Repair"
                    value={
                      <a href={`/operations/repairs/${record.from_repair}/`} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                        {record.from_repair_number}
                      </a>
                    }
                  />
                ) : null}
                <ClientRequestLinksRow requests={record.client_requests} />
                <DetailRow label="Created By" value={record.created_by_name || "-"} />
                <DetailRow label="Total Units" value={formatCount(record.total_units || 0)} highlight />
                <DetailRow label="Status" value={deliveryStatusLabel(record)} />
              </dl>

              {record.notes ? (
                <div className="mt-5 rounded-lg border border-nexus-line bg-nexus-panel2 p-4">
                  <p className="bim-helper-text">Notes</p>
                  <p className="mt-2 text-sm text-zinc-300">{record.notes}</p>
                </div>
              ) : null}
            </section>

            <DeliveryItemsTable items={record.items || []} />
          </div>

          <aside className="rounded-lg border border-nexus-line bg-nexus-panel p-4 xl:sticky xl:top-5 xl:self-start">
            <h2 className="bim-section-title">Activity</h2>
            <div className="mt-4 space-y-3 text-sm">
              <DetailRow label="Record Status" value={deliveryStatusLabel(record)} highlight />
              <DetailRow label="Created" value={formatDate(record.crdate)} />
              <DetailRow label="Item Lines" value={formatCount(record.items?.length || 0)} />
              <DetailRow
                label="Reference Sale Price"
                value={formatCurrency(
                  (record.items || []).reduce(
                    (total, item) => total + (Number(item.sale_price) || 0),
                    0
                  )
                )}
              />
              <DetailRow label="Delivery Type" value="Operational stock exit" />
              {isCancelled ? (
                <>
                  <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} />
                  <DetailRow label="Reason" value={record.cancel_reason || "-"} />
                </>
              ) : null}
            </div>
          </aside>
        </div>
        </>
      ) : null}
      <SignatureSection data={data} type="delivery" id={deliveryId} defaultSignerName={record?.receiver_name || ""} onSaved={() => setReloadKey((current) => current + 1)} />
      <RecordHistory data={data} type="delivery" id={deliveryId} refreshKey={reloadKey} />
    </Shell>
  );
}

function DeliveryCorrectionPanel({
  form,
  items,
  saving,
  error,
  onFieldChange,
  onItemChange,
  onCancel,
  onSave
}) {
  return (
    <section className="mb-5 rounded-lg border border-nexus-line bg-nexus-panel p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Edit delivery details</h2>
          <p className="bim-page-description">
            Safe edits are limited to client, receiver, invoice number, delivery date, notes, and item notes.
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" />
          Close
        </Button>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Field label="Client" required>
          <TextInput value={form.customerName} onChange={(value) => onFieldChange("customerName", value)} />
        </Field>
        <Field label="Receiver">
          <TextInput value={form.receiverName} onChange={(value) => onFieldChange("receiverName", value)} />
        </Field>
        <Field label="Invoice Number">
          <TextInput value={form.invoiceNumber} onChange={(value) => onFieldChange("invoiceNumber", value)} />
        </Field>
        <Field label="Delivery Date" required>
          <DateInput value={form.deliveryDate} onChange={(value) => onFieldChange("deliveryDate", value)} />
        </Field>
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onFieldChange("notes", value)} />
        </Field>
      </div>

      <div className="mt-5 rounded-lg border border-nexus-line bg-nexus-panel2">
        <PanelHeader title="Item Notes" badge={formatCount(items.length)} />
        <div className="divide-y divide-nexus-line">
          {items.length ? (
            groupGenericItems(items).map((group) => {
              const item = group.item;
              const formItem = form.items.find((entry) => entry.id === item.id);
              return (
                <div key={group.key} className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_minmax(220px,0.8fr)]">
                  <div>
                    <p className="font-semibold text-white">{item.product_name}</p>
                    <p className="mt-1 font-mono text-xs text-zinc-500"><ItemSerialText entry={group} /></p>
                  </div>
                  <Field label="Line Notes">
                    <TextInput
                      value={formItem?.notes || ""}
                      onChange={(value) => group.items.forEach((member) => onItemChange(member.id, value))}
                    />
                  </Field>
                </div>
              );
            })
          ) : (
            <EmptyState
              className="border-t border-nexus-line"
              title="No item lines on this record."
              description="There are no item notes to edit."
            />
          )}
        </div>
      </div>

      {error ? <p className="mt-3 text-sm font-semibold text-[var(--tone-red-text)]">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" loading={saving} onClick={onSave}>
          <Save className="h-4 w-4" />
          Save Details
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function DeliveryItemsTable({ items }) {
  return (
    <section className="overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel">
      <PanelHeader title="Delivered Items" badge={formatCount(items.length)} />
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Unit</th>
              <th className="px-4 py-3 font-medium">Serial Number</th>
              <th className="px-4 py-3 font-medium">Unit Status</th>
              <th className="px-4 py-3 font-medium">Reference Sale Price</th>
              <th className="px-4 py-3 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody>
            {items.length ? (
              groupGenericItems(items).map((entry) => {
                const item = entry.item;
                return (
                <tr key={entry.key} className="border-t border-nexus-line">
                  <td className="px-4 py-4">
                    <p className="font-semibold text-white"><EntityLink href={productHref(item.product)} className="text-white hover:text-[var(--bim-orange-hover)]">{item.product_name}</EntityLink></p>
                    <p className="mt-1 font-mono text-xs text-zinc-500">{item.product_sku || "-"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-mono text-xs text-zinc-300">{entry.generic ? `${formatCount(entry.count)} units` : item.product_unit ? `Unit #${item.product_unit}` : "-"}</p>
                    <p className="mt-1 text-xs text-zinc-500">Product #{item.product || "-"}</p>
                  </td>
                  <td className="px-4 py-4 font-mono text-xs text-zinc-300"><ItemSerialText entry={entry} /></td>
                  <td className="px-4 py-4">
                    <Status status={item.product_unit_status_label || item.product_unit_status || "-"} statusClass={item.product_unit_status || "inactive"} />
                  </td>
                  <td className="px-4 py-4">
                    <p className="text-xs text-zinc-300">{formatCurrency(item.sale_price)}</p>
                    <p className="mt-1 text-xs text-zinc-500">Reference price only</p>
                  </td>
                  <td className="px-4 py-4 text-zinc-400">{item.notes || "-"}</td>
                </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="6">
                  <EmptyState
                    className="border-t border-nexus-line"
                    title="No item lines on this record."
                    description="This delivery record has no active delivered item rows."
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function CreateDeliveryPage({ data }) {
  const today = todayLocal();
  const reservationId = new URLSearchParams(window.location.search).get("reservation") || "";
  const [reservation, setReservation] = useState(null);
  const [form, setForm] = useState({
    client: "",
    customerName: "",
    receiverName: "",
    invoiceNumber: "",
    deliveryDate: today,
    notes: ""
  });
  const [units, setUnits] = useState([]);
  const [clients, setClients] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const [response, clientsResponse] = await Promise.all([
        fetch(`${data.api.productUnits}?status=available`, { signal: controller.signal }),
        fetch(data.api.clients, { signal: controller.signal })
      ]);
      setUnits(response.ok ? await response.json() : []);
      setClients(clientsResponse.ok ? await clientsResponse.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load available stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.clients, data.api.productUnits]);

  // Delivering a reservation: pre-fill its client and reserved units. The unit
  // list is fixed to the reservation lines (the whole reservation is delivered).
  useEffect(() => {
    if (!reservationId) return undefined;
    const controller = new AbortController();

    async function loadReservation() {
      const response = await fetch(data.api.reservationDetail.replace("{id}", reservationId), {
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Could not load the reservation.");
      const record = await response.json();
      if (record.status !== "active" || record.reserved_for_type !== "client") {
        throw new Error("Only active client reservations can be delivered.");
      }
      setReservation(record);
      setForm((current) => ({
        ...current,
        client: record.reserved_for_client ? String(record.reserved_for_client) : current.client,
        customerName: record.reserved_for || current.customerName
      }));
      setSelectedUnits(
        (record.items || [])
          .filter((item) => item.isactive)
          .map((item) => ({
            id: item.product_unit,
            product: item.product,
            product_name: item.product_name,
            product_sku: item.product_sku,
            serial_number: item.serial_number,
            serial_is_generated: item.serial_is_generated,
            status: item.product_unit_status,
            salePrice: "0.00"
          }))
      );
    }

    loadReservation().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError(loadFailure.message);
      }
    });

    return () => controller.abort();
  }, [data.api.reservationDetail, reservationId]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addClientItem(item) {
    setClients((current) =>
      current.some((client) => client.id === item.id)
        ? current
        : [...current, item].sort((a, b) => a.name.localeCompare(b.name))
    );
  }

  function createClientOption(name) {
    // New Client values are held locally (not saved to the server) until the
    // delivery itself saves successfully -- see createLookupOption in
    // AddProductPage for the identical pattern used for Category/Brand.
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error("Enter a client name before creating it.");
    }
    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const pending = { id: pendingId, name: trimmedName, __pending: true };
    addClientItem(pending);
    updateField("client", pendingId);
    updateField("customerName", pending.name);
    return pending;
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, { ...unit, salePrice: "0.00" }]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits.map((unit) => ({ ...unit, salePrice: "0.00" }))]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  const totalSalePrice = selectedUnits.reduce(
    (total, unit) => total + (Number(unit.salePrice) || 0),
    0
  );

  function updateUnitSalePrice(unitId, value) {
    setSelectedUnits((current) =>
      current.map((unit) => (unit.id === unitId ? { ...unit, salePrice: value } : unit))
    );
  }

  async function completeDelivery() {
    setSaving(true);
    try {
      const selectedClient = clients.find((client) => String(client.id) === String(form.client));
      if (!selectedClient || !selectedUnits.length) {
        throw new Error("Client and at least one stock unit are required.");
      }

      const response = await fetch(data.api.deliveries, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...(selectedClient.__pending
            ? { client_name_input: selectedClient.name }
            : { client: selectedClient.id }),
          customer_name: selectedClient.name,
          receiver_name: form.receiverName,
          invoice_number: form.invoiceNumber,
          delivery_date: form.deliveryDate,
          notes: form.notes,
          ...(reservation ? { from_reservation: reservation.id } : {}),
          unit_ids: selectedUnits.map((unit) => unit.id),
          unit_sale_prices: Object.fromEntries(
            selectedUnits.map((unit) => [unit.id, unit.salePrice || "0.00"])
          )
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not complete delivery.");
      }

      const created = await response.json();
      showSuccess("Delivery completed.");
      navigateAfterDelay(created.id ? `/operations/deliveries/${created.id}/` : data.routes.deliveryRecords);
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="bim-page-title">Create Delivery</h1>
              <p className="bim-page-description">
                {reservation
                  ? `Delivering reservation ${reservation.reservation_number}. Its reserved units are sold to the client and the reservation is closed.`
                  : "Record outgoing stock and update unit status."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3 text-sm">
              <a href={reservation ? `/operations/reservations/${reservation.id}/` : "/inventory/"} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={completeDelivery} type="button" className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                Complete Delivery
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="delivery" title="Delivery Information" subtitle="Internal stock exit details for this dispatch.">
              <div className="grid gap-5">
                <Field label="Delivery Date" required>
                  <DateInput value={form.deliveryDate} onChange={(value) => updateField("deliveryDate", value)} />
                </Field>
                <SearchableCreatableSelect
                  label="Client"
                  required
                  value={form.client}
                  onChange={(value) => {
                    const selected = clients.find((client) => String(client.id) === String(value));
                    updateField("client", value);
                    updateField("customerName", selected?.name || "");
                  }}
                  options={clients}
                  onCreate={createClientOption}
                  placeholder="Search or create client..."
                />
                <Field label="Receiver">
                  <TextInput value={form.receiverName} onChange={(value) => updateField("receiverName", value)} placeholder="Person receiving the delivery (optional)" />
                </Field>
                <Field label="Invoice Number">
                  <TextInput value={form.invoiceNumber} onChange={(value) => updateField("invoiceNumber", value)} placeholder="Enter invoice number" />
                </Field>
              </div>
              <div className="mt-5">
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Delivery notes or handover instructions..." />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Stock Units" subtitle={reservation ? "Reserved units from this reservation." : "Search available stock units and add them to this delivery."}>
              <div className="relative" hidden={Boolean(reservationId)}>
                <SearchBar
                  className="flex-1"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onScan={handleScan}
                  placeholder="Search available unit by product, SKU, barcode, or serial..."
                />
                <UnitPickerResults
                  rows={pickerRows}
                  className="absolute z-20 mt-2 w-full overflow-hidden rounded-lg border border-nexus-line bg-nexus-panel shadow-2xl"
                  onAddGeneric={addUnits}
                  renderUnit={(unit, available) => (
                      <button
                        key={unit.id}
                        onClick={() => addUnit(unit)}
                        type="button"
                        className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                      >
                        <span>
                          <span className="block text-sm font-bold text-white">
                            {unit.product_name}
                            <AvailableCount available={available} className="ml-2" />
                          </span>
                          <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.product_sku} / {unit.serial_number}</span>
                        </span>
                        <Plus className="h-4 w-4 text-zinc-500" />
                      </button>
                  )}
                />
              </div>

              <div className="mt-4 rounded-lg border border-dashed border-nexus-line bg-black/30">
                {selectedUnits.length ? (
                  groupSelectedUnits(selectedUnits).map((entry) => {
                    const unit = entry.units[0];
                    const many = entry.generic && entry.units.length > 1;
                    return (
                      <div key={entry.key} className="flex items-start gap-3 border-b border-nexus-line p-4 last:border-b-0">
                        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">
                          <div className="min-w-0 flex-[1_1_12rem]">
                            <p className="font-bold text-white">{unit.product_name}</p>
                            <p className="mt-1 font-mono text-xs text-[var(--bim-orange-text)]">{unit.product_sku}</p>
                          </div>
                          <p className="min-w-0 flex-[1_1_8rem] break-all font-mono text-sm text-zinc-300">
                            {entry.generic ? (
                              <>
                                No serial
                                <span className="ml-2 font-sans text-xs text-zinc-500">
                                  {formatCount(entry.units.length)} {entry.units.length === 1 ? "unit" : "units"}
                                </span>
                              </>
                            ) : (
                              unit.serial_number
                            )}
                          </p>
                          <div className="max-w-[14rem] flex-[1_1_9rem]">
                            <CompactField label={many ? "Reference Sale Price (each)" : "Reference Sale Price"}>
                              <TextInput
                                value={unit.salePrice}
                                onChange={(value) => entry.units.forEach((member) => updateUnitSalePrice(member.id, value))}
                              />
                            </CompactField>
                          </div>
                        </div>
                        {reservationId ? null : (
                          <button
                            onClick={() => entry.units.forEach((member) => removeUnit(member.id))}
                            type="button"
                            className="shrink-0 text-zinc-500 hover:text-nexus-red"
                            aria-label={entry.generic ? `Remove ${unit.product_name} (no serial)` : `Remove ${unit.serial_number}`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="grid min-h-36 place-items-center text-center text-sm text-zinc-600">
                    <span>
                      <Package className="mx-auto mb-3 h-8 w-8" />
                      No stock units selected yet
                      <br />
                      Search above to add available units
                    </span>
                  </div>
                )}
              </div>
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Delivery Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Date" value={formatDate(form.deliveryDate)} />
              <DetailRow label="Client" value={clients.find((client) => String(client.id) === String(form.client))?.name || "-"} />
              <DetailRow label="Receiver" value={form.receiverName || "-"} />
              <DetailRow label="Invoice Number" value={form.invoiceNumber || "-"} />
              <DetailRow label="Units" value={selectedUnits.length} strong />
              <DetailRow label="Reference Sale Price" value={totalSalePrice ? `$${totalSalePrice.toFixed(2)}` : "-"} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}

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
    match: (path) => path.startsWith("/assets"),
    render: (data) => <PlaceholderPage data={data} title="Assets" />
  },
  {
    match: (path) => path.startsWith("/knowledge-base"),
    render: (data) => <PlaceholderPage data={data} title="Knowledge Base" />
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
