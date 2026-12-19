import { useEffect, useState } from "react";
import { Plus, Save, X } from "../../../constants/icons";
import { Button, DateInput, SearchBar, useToast } from "../../../components/ui";
import { AvailableCount } from "../../../components/common/AvailableCount";
import { SearchableCreatableSelect } from "../../../components/common/SearchableCreatableSelect";
import { Field, TextInput, CompactField, SelectInput } from "../../../components/common/forms";
import {
  usePartyLookups,
  supplierPayload,
  pendingNamedPartyCreator
} from "../../../components/party/partyPickers";
import { QuickAddProductModal } from "../../../components/product/QuickAddProductModal";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import { clientUpgradeClientPayload } from "../../../utils/upgrades";
import { readyStageValue } from "../../../utils/clientRequests";
import { ClientPicker } from "../../../components/party/ClientPicker";
import { NOT_LOADED } from "../../../utils/clientSearch";

// Users a request can be handled by, plus whoever the record already has.
export function useClientRequestHandlers(data, record) {
  const allowed = Boolean(data.permissions?.canCreateClientRequest || data.permissions?.canEditClientRequest);
  const users = useUpgradeResource(allowed ? data.api.clientRequestHandlers : "", "Could not load users.").value;
  const options = (users || []).map((user) => [String(user.id), user.name]);
  if (record?.handled_by && !options.some(([id]) => id === String(record.handled_by))) {
    options.push([String(record.handled_by), `${record.handled_by_name}${users ? " (unavailable)" : ""}`]);
  }
  return options;
}

export function useProductCatalogue(data) {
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

export function clientRequestLinePayload(lines) {
  if (!lines.length) throw new Error("Add at least one product.");
  return lines.map((line) => {
    const quantity = Number(line.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error(`Quantity must be at least 1 for ${line.name}.`);
    return { product: line.product, quantity };
  });
}

// The product lines of a request: search the catalogue, set quantities, and see
// what is in stock before anything is ordered.
export function ClientRequestLinesEditor({ data, catalogue, lines, onChange }) {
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
          <div className="absolute z-20 mt-2 w-full rounded-panel border border-nexus-line bg-nexus-panel px-4 py-3 text-sm text-zinc-400 shadow-2xl">
            No other product matches &quot;{query}&quot;.
          </div>
        ) : null}
        {matches.length ? (
          <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel shadow-2xl">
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

      <div className="mt-4 rounded-lg border border-dashed border-nexus-line bg-nexus-panel2">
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

// Edit the header, the products and the fields of stages already reached. Only
// what changed is sent.
export function ClientRequestEditPanel({ data, record, busy, onSave, onCancel }) {
  const original = {
    requestDate: record.request_date || "",
    client: String(record.client),
    reference: record.reference || "",
    quotationNumber: record.quotation_number || "",
    handledBy: record.handled_by ? String(record.handled_by) : "",
    poSentDate: record.po_sent_date || "",
    poApprovedDate: record.po_approved_date || "",
    poNumber: record.po_number || "",
    orderDate: record.order_date || "",
    supplier: record.supplier ? String(record.supplier) : "",
    expectedDate: record.expected_date || "",
    accountingSentDate: record.accounting_sent_date || "",
    invoiceNumber: record.invoice_number || "",
    invoiceDate: record.invoice_date || "",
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
      send("quotationNumber", "quotation_number");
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
      send("accountingSentDate", "accounting_sent_date", "Sent to Accounting Date");
      send("invoiceNumber", "invoice_number", "Invoice Number");
      send("invoiceDate", "invoice_date", "Invoice Date");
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
    <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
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
        <ClientPicker
          warnBlacklisted
          disabled={isDelivered}
          value={form.client}
          onChange={(value) => updateField("client", value)}
          options={clients}
          loading={partyLookups.clients === NOT_LOADED}
          onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
        />
        <Field label="Quotation #">
          <TextInput value={form.quotationNumber} onChange={(value) => updateField("quotationNumber", value)} />
        </Field>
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
        {readyStageValue(record, "accounting_sent_date") ? (
          <Field label="Sent to Accounting Date" required>
            <DateInput value={form.accountingSentDate} onChange={(value) => updateField("accountingSentDate", value)} />
          </Field>
        ) : null}
        {readyStageValue(record, "invoice_number") ? (
          <>
            <Field label="Invoice Number" required>
              <TextInput value={form.invoiceNumber} onChange={(value) => updateField("invoiceNumber", value)} />
            </Field>
            <Field label="Invoice Date" required>
              <DateInput value={form.invoiceDate} onChange={(value) => updateField("invoiceDate", value)} />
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
