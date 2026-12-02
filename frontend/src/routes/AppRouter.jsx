import { useEffect, useState } from "react";
import { Check, Edit3, Plus, RotateCcw, Save, X } from "../constants/icons";
import Icon from "../components/common/Icon";
import { Button, DateInput, EmptyState, SearchBar, useToast } from "../components/ui";
import { workflowMeta } from "../constants/uiRegistry";
import { LoginPage, PasswordSetupPage } from "../pages/auth/AuthPages";
import { formatCount, formatDate, todayLocal } from "../utils/formatters";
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
import { productHref, EntityLink, RecordNumberLink, ClickableRow } from "../components/common/links";
import { KpiGrid } from "../components/dashboard/KpiGrid";
import { Shell } from "../components/layout/Shell";
import { usePartyLookups, supplierPayload, pendingNamedPartyCreator } from "../components/party/partyPickers";
import { QuickAddProductModal } from "../components/product/QuickAddProductModal";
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
import { OperationsPage } from "../pages/operations/OperationsPage";
import { PendingActionsPage } from "../pages/operations/PendingActionsPage";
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
  reservationStatusLabel,
  reservationStatusClass,
  deliveryStatusLabel,
  deliveryStatusClass
} from "../utils/recordStatus";
import { compareUpdaterNumbers, clientUpgradeClientPayload } from "../utils/upgrades";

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
