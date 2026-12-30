import { useCallback, useEffect, useState } from "react";
import { Plus } from "../../constants/icons";
import Icon from "../../components/common/Icon";
import { Button, EmptyState, SearchBar, useToast } from "../../components/ui";
import { Status } from "../../components/common/display";
import { RecordNumberLink } from "../../components/common/links";
import { ClientMarkers } from "../../components/common/ClientMarkers";
import { SearchableCreatableSelect } from "../../components/common/SearchableCreatableSelect";
import { Shell } from "../../components/layout/Shell";
import { useUpgradeResource } from "../../hooks/useUpgradeResource";
import { useRefocusKey } from "../../hooks/useRefocusKey";
import { formatCount } from "../../utils/formatters";
import {
  CLIENT_REQUEST_ATTENTION_LABELS,
  clientRequestHref,
  clientRequestStanding
} from "../../utils/clientRequests";
import {
  ORDER_COLUMNS,
  ORDER_STEPS,
  REVIEW_COLUMN,
  reviewDocuments,
  ageText,
  ageTone,
  canReserveFromStock,
  itemSummary,
  orderMatchesSearch,
  readBoardFilters,
  writeBoardFilters
} from "./ordersBoard";
import {
  AskForPoPanel,
  RecordPoPanel,
  OrderFromSupplierPanel,
  ReserveFromStockPanel,
  ReceiveOrderPanel,
  RecordInvoicePanel
} from "./orderPanels";
import { AddEmailPanel, DocumentCard, ReviewDocumentPanel } from "./documentPanels";
import { SendToAccountingPanel, DeliverOrderPanel, NewOrderPanel } from "./orderDeliveryPanels";

const ORDER_PANELS = {
  askPo: AskForPoPanel,
  recordPo: RecordPoPanel,
  order: OrderFromSupplierPanel,
  reserve: ReserveFromStockPanel,
  receive: ReceiveOrderPanel,
  accounting: SendToAccountingPanel,
  invoice: RecordInvoicePanel,
  deliver: DeliverOrderPanel
};

// The age edge of a card and its words: never colour alone.
const AGE_TONES = {
  neutral: { edge: "", text: "text-zinc-400" },
  warning: { edge: "var(--tone-amber-text)", text: "text-[var(--tone-amber-text)]" },
  danger: { edge: "var(--tone-red-text)", text: "text-[var(--tone-red-text)]" }
};

// The daily screen for client orders: one card per open request, in the column
// of what it waits for, and a side panel for each next step.
export function OrdersBoardPage({ data }) {
  const [filters, setFilters] = useState(readBoardFilters);
  const [panel, setPanel] = useState(() => (readBoardFilters().newOrder ? { name: "new" } : null));
  const [reloadKey, setReloadKey] = useState(0);
  // Coming back from Outlook or another tab shows what changed meanwhile.
  const refocusKey = useRefocusKey();
  const resource = useUpgradeResource(`${data.api.clientRequests}?open=1`, "Could not load the orders.", `${reloadKey}-${refocusKey}`);
  const { showSuccess } = useToast();
  const permissions = data.permissions || {};
  const records = resource.value || [];
  const canSeeDocuments = Boolean(permissions.canViewIncomingQuotations);
  const incoming = useUpgradeResource(
    canSeeDocuments ? `${data.api.incomingQuotations}?status=pending` : null,
    "Could not load the documents to review.",
    `${reloadKey}-${refocusKey}`
  );
  const documents = incoming.value || [];

  useEffect(() => {
    writeBoardFilters({ ...filters, newOrder: panel?.name === "new" });
  }, [filters, panel]);

  const closePanel = useCallback(() => setPanel(null), []);
  const finishPanel = useCallback(
    (message) => {
      setPanel(null);
      if (message) showSuccess(message);
      setReloadKey((current) => current + 1);
    },
    [showSuccess]
  );
  const reloadBoard = useCallback(() => setReloadKey((current) => current + 1), []);
  // A new email that needs a person opens for review at once; recognised ones
  // are orders already, and the upload panel says so.
  const afterUpload = useCallback((results) => {
    setReloadKey((current) => current + 1);
    const waiting = results.find((result) => result.outcome === "pending" && result.quotation);
    if (waiting) setPanel({ name: "review", id: waiting.quotation });
  }, []);
  const setFilter = (name, value) => setFilters((current) => ({ ...current, [name]: value }));

  const clients = [...new Map(records.map((record) => [record.client, { id: record.client, name: record.client_name }])).values()].sort(
    (left, right) => left.name.localeCompare(right.name)
  );
  const shown = records.filter(
    (record) =>
      (!filters.client || String(record.client) === String(filters.client)) &&
      orderMatchesSearch(record, filters.query)
  );
  const columns = ORDER_COLUMNS.map((column) => {
    const cards = shown
      .filter((record) => record.board_column === column.key)
      .sort((left, right) => (right.days_in_stage ?? 0) - (left.days_in_stage ?? 0));
    return { ...column, cards, oldest: cards.length ? cards[0].days_in_stage : null };
  });
  if (canSeeDocuments) {
    const cards = reviewDocuments(documents, filters);
    columns.unshift({ ...REVIEW_COLUMN, cards, oldest: cards.length ? cards[0].days_in_stage : null });
  }
  const phoneColumn = columns.find((column) => column.key === filters.column) || columns.find((column) => column.key === ORDER_COLUMNS[0].key);
  const openDocument = panel?.name === "review" ? documents.find((document) => document.id === panel.id) : null;
  const openRecord = panel?.id ? records.find((record) => record.id === panel.id) : null;
  const PanelComponent = ORDER_PANELS[panel?.name];
  const filtered = filters.client || filters.query;

  return (
    <Shell data={data}>
      <header className="mb-5 flex flex-col gap-4 border-b border-nexus-line pb-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Orders</h1>
          <p className="bim-page-description">Every open client order, in the column of what it waits for.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <a href={data.routes.clientRequests} className="inline-flex h-9 items-center rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
            List view
          </a>
          {canSeeDocuments ? (
            <a href={data.routes.incomingQuotations} className="inline-flex h-9 items-center rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
              All documents
            </a>
          ) : null}
          {permissions.canReviewIncomingQuotations ? (
            <Button type="button" variant="outline" onClick={() => setPanel({ name: "addEmail" })}>
              <Icon name="inbox" className="h-4 w-4" aria-hidden="true" />
              Add from email
            </Button>
          ) : null}
          {permissions.canCreateClientRequest ? (
            <Button type="button" variant="primary" onClick={() => setPanel({ name: "new" })}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New order
            </Button>
          ) : null}
        </div>
      </header>

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchBar
          className="flex-1"
          value={filters.query}
          onChange={(event) => setFilter("query", event.target.value)}
          placeholder="Search order, client, number, PO, invoice, product or serial..."
        />
        <div className="lg:w-64">
          <SearchableCreatableSelect
            ariaLabel="Client"
            value={filters.client}
            onChange={(value) => setFilter("client", value ? String(value) : "")}
            options={clients}
            clearLabel="All clients"
            maxOptions={Infinity}
            placeholder="All clients"
          />
        </div>
      </div>

      {resource.error ? (
        <p className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 p-4 text-sm text-[var(--tone-red-text)]">{resource.error}</p>
      ) : resource.loading && !resource.value ? (
        <p className="rounded-panel border border-nexus-line bg-nexus-panel p-4 text-sm text-zinc-400">Loading orders...</p>
      ) : !records.length && !documents.length ? (
        <section className="rounded-panel border border-nexus-line bg-nexus-panel">
          <EmptyState
            icon="kanban"
            title="No open orders"
            description="A client order appears here from the day it is asked for until it is delivered."
            action={
              permissions.canCreateClientRequest ? (
                <Button type="button" variant="primary" onClick={() => setPanel({ name: "new" })}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New order
                </Button>
              ) : null
            }
          />
        </section>
      ) : (
        <>
          {incoming.error ? <p className="mb-3 text-sm text-[var(--tone-red-text)]">{incoming.error}</p> : null}
          {filtered && !columns.some((column) => column.cards.length) ? (
            <p className="mb-3 text-sm text-zinc-400">No open order matches these filters.</p>
          ) : null}

          {/* Phone: the rail is the tab list and one column shows at a time. */}
          <div className="md:hidden">
            <div role="tablist" aria-label="Order columns" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2">
              {columns.map((column) => (
                <RailSegment
                  key={column.key}
                  column={column}
                  compact
                  selected={column.key === phoneColumn.key}
                  onSelect={() => setFilter("column", column.key)}
                />
              ))}
            </div>
            <div role="tabpanel" aria-label={phoneColumn.label} className="mt-3">
              <ColumnCards column={phoneColumn} permissions={permissions} onOpen={setPanel} />
            </div>
          </div>

          {/* Wider screens: fixed 240px columns that never stretch, each with
              its rail segment on top. An empty column is only its header, a
              narrow strip, so a laptop screen shows all six while some are
              empty; a fuller board scrolls sideways. */}
          <div className="hidden overflow-x-auto pb-2 md:block">
            <div className="flex items-start gap-3">
              {columns.map((column) =>
                column.cards.length ? (
                  <section key={column.key} aria-label={column.label} className="w-60 shrink-0">
                    <RailSegment column={column} />
                    <div className="mt-3">
                      <ColumnCards column={column} permissions={permissions} onOpen={setPanel} />
                    </div>
                  </section>
                ) : (
                  <CollapsedRail key={column.key} column={column} />
                )
              )}
            </div>
          </div>
        </>
      )}

      {panel?.name === "addEmail" ? <AddEmailPanel data={data} onClose={closePanel} onUploaded={afterUpload} /> : null}
      {openDocument ? <ReviewDocumentPanel key={openDocument.id} data={data} document={openDocument} onClose={closePanel} onDone={finishPanel} /> : null}
      {panel?.name === "new" ? <NewOrderPanel data={data} onClose={closePanel} onDone={finishPanel} /> : null}
      {PanelComponent && openRecord ? (
        <PanelComponent
          key={`${panel.name}-${openRecord.id}`}
          data={data}
          record={openRecord}
          onClose={closePanel}
          onDone={finishPanel}
          onChanged={reloadBoard}
        />
      ) : null}
    </Shell>
  );
}

// One segment of the pipeline rail: a bar, what the column waits for, how many
// orders and how long the oldest has waited. The bars line up into one track.
function RailSegment({ column, compact = false, selected = false, onSelect }) {
  const count = column.cards.length;
  const tone = AGE_TONES[ageTone(column.oldest)];
  const bar = count ? "bg-nexus-orange" : "bg-[var(--bim-card-border-neutral)] opacity-40";
  const body = (
    <>
      <span className={`block h-1 w-full rounded-full ${bar}`} aria-hidden="true" />
      <span className={`mt-2 block text-sm font-semibold ${selected ? "text-[var(--bim-orange-text)]" : "text-zinc-200"}`}>{column.label}</span>
      <span className="mt-1 flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums text-white">{formatCount(count)}</span>
        {count && column.oldest != null ? (
          <span className={`text-xs ${tone.text}`}>oldest {column.oldest === 1 ? "1 day" : `${column.oldest} days`}</span>
        ) : null}
      </span>
    </>
  );
  if (compact) {
    return (
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        onClick={onSelect}
        className={`w-40 shrink-0 rounded-lg border bg-nexus-panel px-3 pb-2 pt-3 text-left ${selected ? "border-[var(--bim-orange-focus)]" : "border-nexus-line"}`}
      >
        {body}
      </button>
    );
  }
  return <div className="rounded-panel border border-nexus-line bg-nexus-panel px-3 pb-2 pt-3">{body}</div>;
}

// An empty column on wider screens: only its header, turned on its side.
function CollapsedRail({ column }) {
  return (
    <section
      aria-label={`${column.label}, nothing waiting`}
      className="w-12 shrink-0 rounded-panel border border-nexus-line bg-nexus-panel px-2 py-3"
    >
      <span className="block h-1 w-full rounded-full bg-[var(--bim-card-border-neutral)] opacity-40" aria-hidden="true" />
      <span className="mt-2 block text-center text-sm font-semibold tabular-nums text-zinc-400">{formatCount(0)}</span>
      <span className="mx-auto mt-2 block text-sm font-semibold text-zinc-400 [writing-mode:vertical-rl]">{column.label}</span>
    </section>
  );
}

function ColumnCards({ column, permissions, onOpen }) {
  if (!column.cards.length) {
    return <p className="rounded-lg border border-dashed border-nexus-line px-3 py-6 text-center text-sm text-zinc-400">Nothing waiting here.</p>;
  }
  return (
    <ul className="space-y-3">
      {column.cards.map((record) => (
        <li key={record.id}>
          {column.key === REVIEW_COLUMN.key ? (
            <DocumentCard document={record} onOpen={onOpen} />
          ) : (
            <OrderCard record={record} permissions={permissions} onOpen={onOpen} />
          )}
        </li>
      ))}
    </ul>
  );
}

function OrderCard({ record, permissions, onOpen }) {
  const step = ORDER_STEPS[record.status];
  const canStep = step && permissions[step.permission];
  const canReserve = permissions.canReserveForClientRequest && canReserveFromStock(record);
  const tone = AGE_TONES[ageTone(record.days_in_stage)];
  const href = clientRequestHref(record.id);
  return (
    <article
      className="rounded-lg border border-l-[3px] border-nexus-line bg-nexus-panel p-3"
      style={tone.edge ? { borderLeftColor: tone.edge } : undefined}
      aria-label={`${record.request_number}, ${record.client_name}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <RecordNumberLink href={href}>{record.request_number}</RecordNumberLink>
        {record.attention.map((name) => (
          <Status key={name} status={CLIENT_REQUEST_ATTENTION_LABELS[name]} statusClass="overdue" />
        ))}
      </div>
      <p className="mt-2 font-semibold text-white">
        {record.client_name} <ClientMarkers id={record.client} />
      </p>
      {record.quotation_number ? (
        <p className="mt-1 text-xs text-zinc-400">
          No. <span className="font-mono text-zinc-300">{record.quotation_number}</span>
        </p>
      ) : null}
      <p className="mt-2 line-clamp-2 text-sm text-zinc-300">{itemSummary(record)}</p>
      <p className="mt-1 text-xs text-zinc-400">{clientRequestStanding(record)}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <span className={`inline-flex items-center gap-1 font-semibold ${tone.text}`}>
          {ageTone(record.days_in_stage) === "neutral" ? null : <Icon name="clock-3" className="h-3.5 w-3.5" aria-hidden="true" />}
          {ageText(record.days_in_stage)}
        </span>
      </div>
      {canStep || canReserve ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {canStep ? (
            <Button type="button" variant="outline" size="sm" className="flex-1" onClick={() => onOpen({ name: step.panel, id: record.id })}>
              {step.label}
            </Button>
          ) : null}
          {canReserve ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => onOpen({ name: "reserve", id: record.id })}>
              Reserve from stock
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
