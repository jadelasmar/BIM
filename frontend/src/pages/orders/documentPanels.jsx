import { Button } from "../../components/ui";
import { usePartyLookups } from "../../components/party/partyPickers";
import { QuotationDropZone } from "../../components/quotations/QuotationDropZone";
import { QuotationRow } from "../../components/quotations/QuotationRow";
import { useProductCatalogue } from "../../hooks/useProductCatalogue";
import { ageText, ageTone } from "./ordersBoard";
import { OrderPanel } from "./orderPanels";

// The board's side of documents read from email: the cards of the To review
// column, the panel that turns one into an order, and the upload panel.
export function DocumentCard({ document, onOpen }) {
  const overdue = ageTone(document.days_in_stage) !== "neutral";
  const number = document.quote_number || document.attachment_name;
  return (
    <article className="rounded-lg border border-nexus-line bg-nexus-panel p-3" aria-label={`Document ${number}`}>
      <p className="break-all font-mono text-sm font-semibold text-[var(--bim-orange-text)]">{number}</p>
      <p className="mt-2 font-semibold text-white">{document.client_label || document.client_name || "Client not found"}</p>
      <p className="mt-2 line-clamp-2 text-sm text-zinc-300">
        {document.lines.map((line) => `${line.quantity} × ${line.description}`).join(", ") || "No hardware lines were read."}
      </p>
      <p className={`mt-2 text-xs ${overdue ? "font-semibold text-[var(--tone-amber-text)]" : "text-zinc-400"}`}>
        {ageText(document.days_in_stage)}
      </p>
      <Button type="button" variant="outline" size="sm" className="mt-3 w-full" onClick={() => onOpen({ name: "review", id: document.id })}>
        Review
      </Button>
    </article>
  );
}

export function ReviewDocumentPanel({ data, document, onClose, onDone }) {
  const canReview = Boolean(data.permissions?.canReviewIncomingQuotations);
  const partyLookups = usePartyLookups(data, { clients: true, enabled: canReview });
  const catalogue = useProductCatalogue(data);
  return (
    <OrderPanel title="Review document" wide onClose={onClose}>
      <div className="-mx-4 -mt-4">
        <QuotationRow
          data={data}
          quotation={document}
          startReviewing
          canReview={canReview}
          partyLookups={partyLookups}
          products={catalogue.products}
          onProductCreated={(product) => catalogue.setProducts((current) => [...current, product])}
          onChanged={() => onDone()}
        />
      </div>
    </OrderPanel>
  );
}

export function AddEmailPanel({ data, onClose, onUploaded }) {
  return (
    <OrderPanel
      title="Add from email"
      description="A recognised quotation or invoice becomes an order. The rest wait in To review."
      onClose={onClose}
    >
      <QuotationDropZone data={data} onUploaded={onUploaded} />
    </OrderPanel>
  );
}
