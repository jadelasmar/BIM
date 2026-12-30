import { useState } from "react";
import { Badge, Button, Input, useToast } from "../ui";
import { formatDate } from "../../utils/formatters";
import { sendClientRequest } from "../../utils/clientRequests";
import { QuotationReviewForm } from "./QuotationReviewForm";

// One document read from accounting's email: what was read, and what to do
// with it. Used by the Orders board and the All documents page.
export function QuotationRow({ data, quotation, canReview, partyLookups, products, onProductCreated, onChanged, startReviewing = false }) {
  // With a matching order the choice is Link or Create, so the form stays shut.
  const [reviewing, setReviewing] = useState(
    () => startReviewing && canReview && quotation.status === "pending" && !quotation.matching_request
  );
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
