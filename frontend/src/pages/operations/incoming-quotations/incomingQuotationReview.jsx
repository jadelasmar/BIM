import { useState } from "react";
import { Plus, Save, X } from "../../../constants/icons";
import { Button, useToast } from "../../../components/ui";
import { Field, TextInput } from "../../../components/common/forms";
import { SearchableCreatableSelect } from "../../../components/common/SearchableCreatableSelect";
import { ClientPicker } from "../../../components/party/ClientPicker";
import { pendingNamedPartyCreator } from "../../../components/party/partyPickers";
import { QuickAddProductModal } from "../../../components/product/QuickAddProductModal";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import { clientUpgradeClientPayload } from "../../../utils/upgrades";
import { sendClientRequest } from "../../../utils/clientRequests";

function reviewLinesFrom(quotation) {
  return quotation.lines.map((line, index) => ({
    key: `line-${index}`,
    sourceIndex: index,
    description: line.description,
    product: line.product ? String(line.product) : "",
    quantity: String(line.quantity || 1)
  }));
}

// Lines with a product become the request's lines, one per product.
export function quotationLinePayload(lines) {
  const totals = new Map();
  for (const line of lines) {
    if (!line.product) continue;
    const quantity = Number(line.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new Error(`Quantity must be at least 1${line.description ? ` for ${line.description}` : ""}.`);
    }
    const seen = totals.get(line.product);
    // The first wording per product is sent so the next document matches by itself.
    totals.set(line.product, { quantity: (seen?.quantity || 0) + quantity, description: seen?.description || line.description || "" });
  }
  if (!totals.size) throw new Error("Pick the product for at least one line.");
  return [...totals].map(([product, { quantity, description }]) => ({ product: Number(product), quantity, description }));
}

const MAX_SUGGESTIONS = 3;

// Up to three one-click guesses under a picker; a choice already made hides itself.
function SuggestionChips({ label, items, chosen, onPick }) {
  const shown = items.filter((item) => String(item.id) !== String(chosen)).slice(0, MAX_SUGGESTIONS);
  if (!shown.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <span className="text-zinc-500">{label}</span>
      {shown.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onPick(String(item.id))}
          className="rounded-control border border-nexus-line px-2 py-1 text-zinc-300 hover:border-[var(--bim-orange-focus)] hover:text-[var(--bim-orange-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bim-orange-focus)]"
        >
          {item.name || item.label}
        </button>
      ))}
    </div>
  );
}

// Confirm the client and products, then create the request at Requested.
export function QuotationReviewForm({ data, quotation, partyLookups, products, onProductCreated, onCreated, onCancel }) {
  const [client, setClient] = useState(quotation.client ? String(quotation.client) : "");
  const [quotationNumber, setQuotationNumber] = useState(quotation.quote_number || "");
  const [lines, setLines] = useState(() => reviewLinesFrom(quotation));
  const [saving, setSaving] = useState(false);
  const [newProductFor, setNewProductFor] = useState(null); // the line it is for
  const { showSuccess, showError } = useToast();
  // Guesses are a convenience: a failed load just shows no chips.
  const { value: suggestions } = useUpgradeResource(
    data.api.incomingQuotationSuggestions?.replace("{id}", quotation.id),
    "Could not load suggestions."
  );
  const clientGuesses = suggestions?.client || [];
  const lineGuesses = (index) => suggestions?.lines?.find((entry) => entry.index === index)?.products || [];

  function updateLine(key, changes) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...changes } : line)));
  }

  async function createRequest() {
    setSaving(true);
    try {
      const clientPayload = clientUpgradeClientPayload(client, partyLookups.clients);
      if (!Object.keys(clientPayload).length) throw new Error("Choose the client.");
      const created = await sendClientRequest(
        data,
        data.api.incomingQuotationCreateRequest.replace("{id}", quotation.id),
        { ...clientPayload, quotation_number: quotationNumber, line_inputs: quotationLinePayload(lines) },
        "Could not create the request."
      );
      showSuccess(`Request ${created.client_request.request_number} created.`);
      onCreated();
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <div className="mt-4 rounded-panel border border-nexus-line bg-nexus-page p-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <ClientPicker
            warnBlacklisted
            value={client}
            onChange={setClient}
            options={partyLookups.clients}
            onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
          />
          <SuggestionChips label="Did you mean:" items={clientGuesses} chosen={client} onPick={setClient} />
        </div>
        <Field label="Number">
          <TextInput value={quotationNumber} onChange={setQuotationNumber} placeholder="Quotation or invoice number" />
        </Field>
      </div>

      <div className="mt-4 space-y-3">
        {lines.map((line) => (
          <div key={line.key} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_88px_36px] md:items-end">
            <div className="min-w-0 text-sm text-zinc-300 md:pb-2">{line.description || "Added line"}</div>
            <div className="min-w-0">
              <SearchableCreatableSelect
                ariaLabel={`Product for ${line.description || "added line"}`}
                value={line.product}
                onChange={(value) => updateLine(line.key, { product: value ? String(value) : "" })}
                options={products}
                getOptionLabel={(product) => product.display_name || product.descript}
                placeholder="Leave out, or pick the product..."
                clearLabel="Leave this line out"
              />
              {data.permissions?.canCreateProduct && !line.product ? (
                <Button type="button" variant="ghost" className="mt-1" onClick={() => setNewProductFor(line)}>
                  <Plus className="h-4 w-4" />
                  New product
                </Button>
              ) : null}
              <SuggestionChips
                label="Suggested:"
                items={lineGuesses(line.sourceIndex).map((product) => ({ id: product.id, name: product.label }))}
                chosen={line.product}
                onPick={(value) => updateLine(line.key, { product: value })}
              />
            </div>
            <TextInput type="number" value={line.quantity} onChange={(value) => updateLine(line.key, { quantity: value })} />
            <button
              type="button"
              aria-label={`Remove ${line.description || "added line"}`}
              onClick={() => setLines((current) => current.filter((other) => other.key !== line.key))}
              className="grid h-9 w-9 place-items-center rounded-control text-zinc-400 hover:bg-nexus-panel hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        <Button
          type="button"
          variant="ghost"
          onClick={() => setLines((current) => [...current, { key: `added-${Date.now()}`, description: "", product: "", quantity: "1" }])}
        >
          <Plus className="h-4 w-4" />
          Add line
        </Button>
      </div>

      {newProductFor ? (
        <QuickAddProductModal
          data={data}
          initialName={newProductFor.description}
          description="Add it to the catalogue and pick it for this line."
          onClose={() => setNewProductFor(null)}
          onCreated={(product) => {
            onProductCreated(product);
            updateLine(newProductFor.key, { product: String(product.id) });
            setNewProductFor(null);
            showSuccess(`Product ${product.display_name} created.`);
          }}
        />
      ) : null}

      <p className="mt-4 bim-helper-text text-right">Your choices are remembered, so the same wording matches next time.</p>
      <div className="mt-2 flex flex-wrap justify-end gap-3">
        <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" variant="primary" disabled={saving} onClick={createRequest}>
          <Save className="h-4 w-4" />
          Create request
        </Button>
      </div>
    </div>
  );
}
