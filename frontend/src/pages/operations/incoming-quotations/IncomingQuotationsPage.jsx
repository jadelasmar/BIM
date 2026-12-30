import { useEffect, useState } from "react";
import { Button, EmptyState, SearchBar } from "../../../components/ui";
import { Shell } from "../../../components/layout/Shell";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import { useProductCatalogue } from "../../../hooks/useProductCatalogue";
import { usePartyLookups } from "../../../components/party/partyPickers";
import { QuotationDropZone } from "../../../components/quotations/QuotationDropZone";
import { QuotationRow } from "../../../components/quotations/QuotationRow";

const QUOTATION_FILTERS = [
  ["pending", "Waiting for review"],
  ["approved", "Request created"],
  ["no_hardware", "Nothing to order"],
  ["dismissed", "Dismissed"],
  ["all", "All"]
];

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
          <h1 className="bim-page-title">All documents</h1>
          <p className="bim-page-description">
            Quotations and invoices from accounting. Recognised ones became requests on their own; the rest wait for you.
          </p>
        </div>
        <Button as="a" href={data.routes.orders}>
          Back to Orders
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
