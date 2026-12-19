import { useState } from "react";
import { Plus, Save, X } from "../../../constants/icons";
import { Button, useToast } from "../../../components/ui";
import { Field, TextInput } from "../../../components/common/forms";
import { SearchableCreatableSelect } from "../../../components/common/SearchableCreatableSelect";
import { ClientPicker } from "../../../components/party/ClientPicker";
import { pendingNamedPartyCreator } from "../../../components/party/partyPickers";
import { clientUpgradeClientPayload } from "../../../utils/upgrades";
import { sendClientRequest } from "../../../utils/clientRequests";

function reviewLinesFrom(quotation) {
  return quotation.lines.map((line, index) => ({
    key: `line-${index}`,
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
    totals.set(line.product, (totals.get(line.product) || 0) + quantity);
  }
  if (!totals.size) throw new Error("Pick the product for at least one line.");
  return [...totals].map(([product, quantity]) => ({ product: Number(product), quantity }));
}

// Confirm the client and products, then create the request at Requested.
export function QuotationReviewForm({ data, quotation, partyLookups, products, onCreated, onCancel }) {
  const [client, setClient] = useState(quotation.client ? String(quotation.client) : "");
  const [quotationNumber, setQuotationNumber] = useState(quotation.quote_number || "");
  const [lines, setLines] = useState(() => reviewLinesFrom(quotation));
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();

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
        <ClientPicker
          warnBlacklisted
          value={client}
          onChange={setClient}
          options={partyLookups.clients}
          onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
        />
        <Field label="Quotation #">
          <TextInput value={quotationNumber} onChange={setQuotationNumber} placeholder="Our quotation's number" />
        </Field>
      </div>

      <div className="mt-4 space-y-3">
        {lines.map((line) => (
          <div key={line.key} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_88px_36px] md:items-end">
            <div className="min-w-0 text-sm text-zinc-300 md:pb-2">{line.description || "Added line"}</div>
            <SearchableCreatableSelect
              ariaLabel={`Product for ${line.description || "added line"}`}
              value={line.product}
              onChange={(value) => updateLine(line.key, { product: value ? String(value) : "" })}
              options={products}
              getOptionLabel={(product) => product.display_name || product.descript}
              placeholder="Leave out, or pick the product..."
              clearLabel="Leave this line out"
            />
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

      <div className="mt-4 flex flex-wrap justify-end gap-3">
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
