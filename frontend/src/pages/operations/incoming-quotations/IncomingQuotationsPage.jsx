import { useEffect, useState } from "react";
import { Badge, Button, EmptyState, Input, SearchBar, useToast } from "../../../components/ui";
import { Shell } from "../../../components/layout/Shell";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import { usePartyLookups } from "../../../components/party/partyPickers";
import { formatDate } from "../../../utils/formatters";
import { sendClientRequest } from "../../../utils/clientRequests";
import { useProductCatalogue } from "../client-requests/clientRequestForm";
import { QuotationDropZone } from "./QuotationDropZone";
import { QuotationReviewForm } from "./incomingQuotationReview";

const QUOTATION_FILTERS = [
  ["pending", "Waiting for review"],
  ["approved", "Request created"],
  ["no_hardware", "Nothing to order"],
  ["dismissed", "Dismissed"],
  ["all", "All"]
];

function QuotationRow({ data, quotation, canReview, partyLookups, products, onProductCreated, onChanged }) {
  const [reviewing, setReviewing] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const { showSuccess, showError } = useToast();
  const pending = quotation.status === "pending";
  // "Nothing to order" stays open to review in case the reader got it wrong.
  const open = pending || quotation.status === "no_hardware";
  const match = quotation.matching_request;

  async function link() {
    setBusy(true);
    try {
      await sendClientRequest(
        data,
        data.api.incomingQuotationLinkRequest.replace("{id}", quotation.id),
        { client_request: match.id },
        "Could not link the order."
      );
      showSuccess(`Linked to ${match.request_number}.`);
      onChanged();
    } catch (linkError) {
      showError(linkError.message);
      setBusy(false);
    }
  }

  async function dismiss() {
    setBusy(true);
    try {
      await sendClientRequest(
        data,
        data.api.incomingQuotationDismiss.replace("{id}", quotation.id),
        { reason },
        "Could not dismiss the document."
      );
      showSuccess(`${quotation.quote_number || quotation.attachment_name} dismissed.`);
      onChanged();
    } catch (dismissError) {
      showError(dismissError.message);
      setBusy(false);
    }
  }

  return (
    <article className="px-4 py-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-mono text-sm font-semibold text-[var(--bim-orange-text)]">
              {quotation.quote_number || quotation.attachment_name}
            </h2>
            <Badge status={quotation.status}>{quotation.status_label}</Badge>
            {quotation.kind ? <span className="text-xs text-zinc-500">{quotation.kind === "invoice" ? "Invoice" : "Quotation"}</span> : null}
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Received {formatDate(quotation.received_at || quotation.created_at)}
            {quotation.subject ? `, "${quotation.subject}"` : ""}
          </p>
        </div>
        {open && canReview && !reviewing && !dismissing ? (
          <div className="flex flex-wrap gap-2">
            {match ? (
              <Button type="button" variant="primary" disabled={busy} onClick={link}>
                Link to {match.request_number}
              </Button>
            ) : null}
            <Button type="button" variant={pending && !match ? "primary" : undefined} onClick={() => setReviewing(true)}>
              Create request
            </Button>
            <Button type="button" onClick={() => setDismissing(true)}>
              Dismiss
            </Button>
          </div>
        ) : null}
        {quotation.client_request_href ? (
          <a href={quotation.client_request_href} className="font-mono text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            {quotation.client_request_number}
          </a>
        ) : null}
      </div>

      <div className="mt-3 grid gap-4 text-sm md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <dl className="space-y-1">
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 text-zinc-500">Client</dt>
            <dd className="text-zinc-200">
              {quotation.client_name || "Not found in the PDF"}
              {quotation.client_label && quotation.client_label !== quotation.client_name ? (
                <span className="text-zinc-400"> (matches {quotation.client_label})</span>
              ) : null}
            </dd>
          </div>
          {quotation.client_phone ? (
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-zinc-500">Phone</dt>
              <dd className="text-zinc-300">{quotation.client_phone}</dd>
            </div>
          ) : null}
          {quotation.client_email ? (
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-zinc-500">Email</dt>
              <dd className="break-all text-zinc-300">{quotation.client_email}</dd>
            </div>
          ) : null}
        </dl>
        <div>
          {quotation.lines.length ? (
            <ul className="space-y-1">
              {quotation.lines.map((line, index) => (
                <li key={index} className="flex flex-wrap gap-x-2 text-zinc-300">
                  <span className="tabular-nums text-zinc-400">{line.quantity} x</span>
                  <span>{line.description}</span>
                  {line.product_name ? <span className="text-zinc-500">matches {line.product_name}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-zinc-500">No hardware lines were read.</p>
          )}
          {quotation.skipped_lines ? (
            <p className="mt-1 bim-helper-text">
              {quotation.skipped_lines} software or services {quotation.skipped_lines === 1 ? "line" : "lines"} left out.
            </p>
          ) : null}
        </div>
      </div>

      {pending && quotation.problem ? (
        <p className="mt-3 text-sm text-[var(--bim-orange-text)]">{quotation.problem}</p>
      ) : null}
      {quotation.status === "dismissed" && quotation.dismiss_reason ? (
        <p className="mt-3 text-sm text-zinc-400">{quotation.dismiss_reason}</p>
      ) : null}

      {reviewing ? (
        <QuotationReviewForm
          data={data}
          quotation={quotation}
          partyLookups={partyLookups}
          products={products}
          onProductCreated={onProductCreated}
          onCreated={onChanged}
          onCancel={() => setReviewing(false)}
        />
      ) : null}
      {dismissing ? (
        <div className="mt-4 flex flex-col gap-3 rounded-panel border border-nexus-line bg-nexus-page p-4 md:flex-row md:items-center">
          <Input
            className="md:flex-1"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Why it needs no request (optional)"
            aria-label="Dismiss reason"
          />
          <div className="flex gap-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setDismissing(false)}>
              Cancel
            </Button>
            <Button type="button" variant="primary" disabled={busy} onClick={dismiss}>
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function IncomingQuotationsPage({ data }) {
  const canReview = Boolean(data.permissions?.canReviewIncomingQuotations);
  const [initial] = useState(() => new URLSearchParams(window.location.search));
  const [status, setStatus] = useState(() =>
    QUOTATION_FILTERS.some(([key]) => key === initial.get("status")) ? initial.get("status") : "pending"
  );
  const [query, setQuery] = useState(initial.get("q") || "");
  const [reloadKey, setReloadKey] = useState(0);
  const params = new URLSearchParams({ status, ...(query.trim() ? { q: query.trim() } : {}) });
  const { value, loading, error } = useUpgradeResource(
    `${data.api.incomingQuotations}?${params}`,
    "Could not load the incoming documents.",
    reloadKey
  );
  const partyLookups = usePartyLookups(data, { clients: true, enabled: canReview });
  const catalogue = useProductCatalogue(data);
  const quotations = value || [];

  useEffect(() => {
    const search = new URLSearchParams();
    if (status !== "pending") search.set("status", status);
    if (query.trim()) search.set("q", query.trim());
    const text = search.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${text ? `?${text}` : ""}`);
  }, [status, query]);

  const chipClass = (active) =>
    `rounded-control border px-3 py-1.5 text-xs font-semibold ${
      active
        ? "border-[var(--bim-orange-focus)] text-[var(--bim-orange-text)]"
        : "border-nexus-line text-zinc-400 hover:text-zinc-200"
    }`;

  return (
    <Shell data={data}>
      <header className="mb-5 flex flex-col gap-4 border-b border-nexus-line pb-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Incoming Documents</h1>
          <p className="bim-page-description">
            Quotations and invoices from accounting. Recognised ones became requests on their own; the rest wait for you.
          </p>
        </div>
        <Button as="a" href={data.routes.clientRequests}>
          Client Requests
        </Button>
      </header>

      {canReview ? <QuotationDropZone data={data} onUploaded={() => setReloadKey((key) => key + 1)} /> : null}

      <section className="rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="md:flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search number, client, or email subject..."
          />
          <div className="flex flex-wrap gap-2">
            {QUOTATION_FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)} className={chipClass(status === key)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-4 divide-y divide-nexus-line rounded-panel border border-nexus-line bg-nexus-panel">
        {loading && !value ? <p className="px-4 py-8 text-center text-sm text-zinc-500">Loading documents...</p> : null}
        {error ? <p className="px-4 py-8 text-center text-sm text-[var(--bim-error-text)]">{error}</p> : null}
        {!loading && !error && !quotations.length ? (
          <EmptyState
            icon="inbox"
            title={status === "pending" ? "Nothing waiting for review." : "No documents here."}
            description="Documents that could not become a request on their own appear here."
          />
        ) : null}
        {quotations.map((quotation) => (
          <QuotationRow
            key={quotation.id}
            data={data}
            quotation={quotation}
            canReview={canReview}
            partyLookups={partyLookups}
            products={catalogue.products}
            onProductCreated={(product) => catalogue.setProducts((current) => [...current, product])}
            onChanged={() => setReloadKey((key) => key + 1)}
          />
        ))}
      </section>
    </Shell>
  );
}
