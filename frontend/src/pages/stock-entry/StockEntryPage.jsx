import { useEffect, useMemo, useRef, useState } from "react";
import { Package, Plus, Save, X } from "../../constants/icons";
import { DateInput, ScanButton, SearchBar, useToast } from "../../components/ui";
import { formatCount, formatDate, todayLocal } from "../../utils/formatters";
import { AvailableCount } from "../../components/common/AvailableCount";
import { SearchableCreatableSelect } from "../../components/common/SearchableCreatableSelect";
import { DetailRow } from "../../components/common/display";
import {
  FormSection,
  Field,
  TextInput,
  CompactField,
  SelectInput,
  SavingOverlay
} from "../../components/common/forms";
import { RecordNumberLink } from "../../components/common/links";
import { Shell } from "../../components/layout/Shell";
import {
  RECEIVING_RESERVE_TYPE_OPTIONS,
  usePartyLookups,
  internalPartyPayload,
  InternalPartyPicker,
  ReservedForPicker
} from "../../components/party/partyPickers";
import { QuickAddProductModal } from "../../components/product/QuickAddProductModal";
import { useUpgradeResource } from "../../hooks/useUpgradeResource";
import { firstApiError } from "../../utils/apiErrors";
import { clientRequestHref } from "../../utils/clientRequests";
import { navigateAfterDelay } from "../../utils/navigation";
import { ClientMarkers } from "../../components/common/ClientMarkers";

// Receive Stock > From request: open requests that are waiting for stock.
function ReceiveFromRequests({ requests, selectedIds, onToggle }) {
  const chosen = requests.filter((request) => selectedIds.includes(request.id));
  const supplierNames = [...new Set(chosen.map((request) => request.supplier_name).filter(Boolean))];

  return (
    <FormSection icon="clipboard" title="From Request" subtitle="Pick the client requests this stock was bought for. Their units are reserved for the client.">
      <ul className="max-h-72 overflow-y-auto rounded-lg border border-nexus-line">
        {requests.map((request) => (
          <li key={request.id} className="border-b border-nexus-line last:border-b-0">
            <label className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-nexus-panel2">
              <input
                type="checkbox"
                className="mt-1"
                checked={selectedIds.includes(request.id)}
                onChange={() => onToggle(request)}
              />
              <span className="min-w-0 text-sm">
                <span className="font-mono text-xs font-bold text-[var(--bim-orange-text)]">{request.request_number}</span>
                <span className="ml-2 font-semibold text-white">{request.client_name} <ClientMarkers id={request.client} /></span>
                <span className="block text-xs text-zinc-400">
                  {request.lines
                    .filter((line) => line.outstanding > 0)
                    .map((line) => `${line.outstanding} x ${line.product_name}`)
                    .join(", ")}
                </span>
                <span className="block text-xs text-zinc-400">
                  {request.status_label}, PO {request.po_number || "-"}
                  {request.supplier_name ? `, ${request.supplier_name}` : ""}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {supplierNames.length > 1 ? (
        <p className="mt-3 text-sm font-semibold text-[var(--bim-orange-text)]">
          These requests were ordered from {supplierNames.join(" and ")}. Choose the supplier this stock came from.
        </p>
      ) : null}
    </FormSection>
  );
}

export function StockEntryPage({ data, mode = "add-unit" }) {
  const isReceiving = mode === "receive";
  const today = todayLocal();
  const [form, setForm] = useState({
    supplier: "",
    // Where received stock goes: "" keeps it in stock, "reserve" or "assign".
    destination: "",
    reservedForType: "client",
    destinationValue: "",
    entryDate: today,
    poNumber: "",
    supplierInvoiceNumber: "",
    notes: ""
  });
  const [products, setProducts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [refsLoading, setRefsLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState([]);
  const [newProductOpen, setNewProductOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();
  const canCreateProduct = Boolean(data.permissions?.canCreateProduct);
  // Reserving or assigning on receipt also creates that record and changes unit
  // status, so each needs the same permissions as creating it directly.
  const canReserve = isReceiving && Boolean(data.permissions?.canCreateReservation);
  const canAssign = isReceiving && Boolean(data.permissions?.canCreateIssue);
  const partyLookups = usePartyLookups(data, {
    clients: canReserve,
    internalParties: canReserve || canAssign,
    enabled: canReserve || canAssign
  });
  // One token per page load, reused for every submit attempt from this form
  // instance -- lets the backend recognize and no-op a retried/double-click
  // submission instead of creating a duplicate receiving record.
  const idempotencyKey = useMemo(
    () => `rcv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    []
  );
  // Set by "Save & Add Unit" on the Add Product page, which links here with
  // ?product=<id> so the just-created product is preselected instead of
  // making the user search for it again.
  const preselectedProductId = useMemo(
    () => new URLSearchParams(window.location.search).get("product") || "",
    []
  );
  const preselectApplied = useRef(false);

  // "From request": open client requests waiting for stock. A request page links
  // here with ?request=<id> to preselect its lines.
  const canReceiveFromRequest = isReceiving && Boolean(data.permissions?.canReceiveFromRequest);
  const openRequests =
    useUpgradeResource(
      canReceiveFromRequest ? `${data.api.clientRequests}?receivable=1` : "",
      "Could not load client requests."
    ).value || [];
  const selectedRequestIds = [...new Set(lines.filter((line) => line.requestLine).map((line) => line.requestLine.requestId))];
  const preselectedRequestId = useMemo(
    () => Number(new URLSearchParams(window.location.search).get("request")) || 0,
    []
  );
  const requestPreselectApplied = useRef(false);
  // What the picked requests last filled in, so a typed value is never replaced.
  const requestPrefill = useRef({ supplier: "", poNumber: "" });

  useEffect(() => {
    if (requestPreselectApplied.current || !preselectedRequestId || refsLoading) return;
    const match = openRequests.find((request) => request.id === preselectedRequestId);
    if (match) {
      requestPreselectApplied.current = true;
      toggleRequest(match);
    }
  }, [preselectedRequestId, openRequests, refsLoading]);

  useEffect(() => {
    const chosen = openRequests
      .filter((request) => selectedRequestIds.includes(request.id))
      .sort((a, b) => a.request_number.localeCompare(b.request_number));
    const supplierIds = [...new Set(chosen.map((request) => request.supplier).filter(Boolean))];
    const next = {
      supplier: supplierIds.length === 1 ? String(supplierIds[0]) : "",
      poNumber: [...new Set(chosen.map((request) => request.po_number).filter(Boolean))].join(", ").slice(0, 100)
    };
    const previous = requestPrefill.current;
    requestPrefill.current = next;
    setForm((current) => ({
      ...current,
      supplier: !current.supplier || current.supplier === previous.supplier ? next.supplier : current.supplier,
      poNumber: !current.poNumber || current.poNumber === previous.poNumber ? next.poNumber : current.poNumber
    }));
  }, [selectedRequestIds.join(",")]);

  // Adds (or removes) one line per outstanding product of a client request.
  function toggleRequest(request) {
    setLines((current) => {
      if (current.some((line) => line.requestLine?.requestId === request.id)) {
        return current.filter((line) => line.requestLine?.requestId !== request.id);
      }
      return [
        ...current,
        ...request.lines
          .filter((requested) => requested.outstanding > 0)
          .map((requested) => ({
            key: `request-${requested.id}`,
            product: products.find((product) => product.id === requested.product) || {
              id: requested.product,
              display_name: requested.product_name,
              sku: requested.product_sku
            },
            quantity: requested.outstanding,
            serials: "",
            cost: "0.00",
            reserve: true,
            requestLine: {
              id: requested.id,
              requestId: request.id,
              requestNumber: request.request_number,
              clientName: request.client_name,
              clientId: request.client,
              outstanding: requested.outstanding
            }
          }))
      ];
    });
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadData() {
      setRefsLoading(true);
      const requests = [fetch(data.api.products, { signal: controller.signal })];
      if (isReceiving) {
        requests.push(fetch(data.api.suppliers, { signal: controller.signal }));
      }
      const [productsResponse, suppliersResponse] = await Promise.all(requests);
      setProducts(productsResponse.ok ? await productsResponse.json() : []);
      setSuppliers(suppliersResponse?.ok ? await suppliersResponse.json() : []);
      setRefsLoading(false);
    }

    loadData().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError(`Could not load ${isReceiving ? "receiving" : "stock unit"} data.`);
        setRefsLoading(false);
      }
    });

    return () => controller.abort();
  }, [data.api.products, data.api.suppliers, isReceiving]);

  useEffect(() => {
    if (preselectApplied.current || !preselectedProductId || !products.length) return;
    preselectApplied.current = true;
    const match = products.find((product) => String(product.id) === preselectedProductId);
    if (match) {
      addProductLine(match);
    }
  }, [preselectedProductId, products]);

  const filteredProducts = products
    .filter((product) => {
      const text = `${product.display_name} ${product.sku} ${product.barcode || ""}`.toLowerCase();
      return query && text.includes(query.toLowerCase());
    })
    .slice(0, 6);
  const selectedSupplier = suppliers.find((supplier) => String(supplier.id) === String(form.supplier));
  // Lines from a client request go to that client, so a receipt made only of
  // them has no destination to choose.
  const onlyRequestLines = lines.length > 0 && lines.every((line) => line.requestLine);
  const destinationOptions = onlyRequestLines
    ? []
    : [
        ...(canReserve ? [["reserve", "Reserve for..."]] : []),
        ...(canAssign ? [["assign", "Assign to employee"]] : [])
      ];
  const destination = onlyRequestLines ? "" : form.destination;
  const isAssigning = destination === "assign";
  const destinationType = isAssigning ? "internal" : form.reservedForType;
  const destinationParties = destinationType === "client" ? partyLookups.clients : partyLookups.internalParties;
  const destinationParty = destination
    ? destinationParties.find((party) => String(party.id) === String(form.destinationValue))
    : undefined;
  const handledByName = data.user?.displayName || data.user?.username || "-";
  const totalUnits = lines.reduce((total, line) => total + Math.max(Number(line.quantity) || 0, 0), 0);
  const totalCost = lines.reduce(
    (total, line) => total + (Number(line.quantity) || 0) * (Number(line.cost) || 0),
    0
  );

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addSupplierItem(item) {
    setSuppliers((current) =>
      [...current, item].sort((left, right) =>
        String(left.name || "").localeCompare(String(right.name || ""))
      )
    );
  }

  function createSupplierOption(name) {
    // New Supplier values are held locally (not saved to the server) until the
    // receiving record itself saves successfully -- see createLookupOption in
    // AddProductPage for the identical pattern used for Category/Brand.
    const trimmedName = name.trim();

    if (!trimmedName) {
      throw new Error("Enter a supplier name before creating it.");
    }

    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const pending = { id: pendingId, name: trimmedName, __pending: true };
    addSupplierItem(pending);
    updateField("supplier", pendingId);
    return pending;
  }

  function handleProductCreated(product) {
    // The product is saved right away (it is a normal catalogue entry), then
    // dropped straight onto this receipt as a line ready for quantity/serials.
    setProducts((current) => [...current, product]);
    addProductLine(product);
    setNewProductOpen(false);
    showSuccess(`Product ${product.display_name} created and added.`);
  }

  function addProductLine(product) {
    setLines((current) => [
      ...current,
      {
        key: `${product.id}-${Date.now()}`,
        product,
        quantity: 1,
        serials: "",
        cost: "0.00",
        reserve: true
      }
    ]);
    setQuery("");
  }

  // A scanned product barcode or SKU that matches exactly one product adds its
  // line; anything else fills the search.
  function handleProductScan(code) {
    const wanted = code.trim().toLowerCase();
    const matches = products.filter((product) =>
      [product.barcode, product.sku].some((value) => String(value || "").trim().toLowerCase() === wanted)
    );
    if (matches.length === 1) {
      addProductLine(matches[0]);
      showSuccess(`Added ${matches[0].display_name}.`);
    } else {
      setQuery(code);
    }
  }

  // Each scanned serial is appended to the line; quantity grows to match.
  function addScannedSerial(key, code) {
    setLines((current) =>
      current.map((line) => {
        if (line.key !== key) return line;
        const serials = parseSerials(line.serials);
        if (serials.includes(code)) return line;
        const next = [...serials, code];
        return { ...line, serials: next.join("\n"), quantity: Math.max(Number(line.quantity) || 0, next.length) };
      })
    );
  }

  function updateLine(key, field, value) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, [field]: value } : line))
    );
  }

  function removeLine(key) {
    setLines((current) => current.filter((line) => line.key !== key));
  }

  function parseSerials(value) {
    return value
      .split(/\r?\n|,/)
      .map((serial) => serial.trim())
      .filter(Boolean);
  }

  // Only the typed/scanned serials are sent. Units with no serial are made by the
  // backend (auto_serial_count) and flagged as generic there.
  function typedReceivingSerials(line) {
    const quantity = Number(line.quantity) || 0;
    const serialNumbers = parseSerials(line.serials);

    if (serialNumbers.length > quantity) {
      throw new Error(`Serial number count cannot exceed quantity for ${line.product.display_name}.`);
    }

    return serialNumbers;
  }

  // The receiving API's fields for the chosen destination; a client or employee
  // created in the picker is sent by name and saved with the receipt.
  function destinationPayload() {
    if (!destination) return {};
    if (destinationType === "client") {
      return destinationParty.__pending
        ? { reserve_client_name_input: destinationParty.name }
        : { reserve_for_client: destinationParty.id };
    }
    return internalPartyPayload(
      form.destinationValue,
      partyLookups.internalParties,
      isAssigning
        ? { idKey: "assign_to", nameKey: "assign_to_name_input", kindKey: "assign_to_kind_input" }
        : { idKey: "reserve_for_internal", nameKey: "reserve_internal_name_input", kindKey: "reserve_internal_kind_input" }
    );
  }

  async function createReceivingRecord() {
    const itemInputs = lines.map((line) => {
      const quantity = Number(line.quantity) || 0;

      if (quantity < 1) {
        throw new Error(`Quantity must be at least 1 for ${line.product.display_name}.`);
      }

      const typedSerials = typedReceivingSerials(line);

      return {
        product: line.product.id,
        quantity,
        ...(typedSerials.length ? { serial_numbers: typedSerials } : {}),
        auto_serial_count: quantity - typedSerials.length,
        cost: line.cost || "0.00",
        reserve: line.reserve !== false,
        ...(line.requestLine ? { request_line: line.requestLine.id } : {})
      };
    });

    if (destination) {
      if (!destinationParty) {
        throw new Error(
          isAssigning
            ? "Choose the employee to assign the stock to, or keep it in stock."
            : "Choose who the stock is reserved for, or keep it in stock."
        );
      }
      if (!lines.some((line) => !line.requestLine && line.reserve !== false)) {
        throw new Error(`Tick at least one line to ${isAssigning ? "assign" : "reserve"}, or keep the stock.`);
      }
    }

    const response = await fetch(data.api.receivingRecords, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": data.csrfToken
      },
      body: JSON.stringify({
        ...(selectedSupplier?.__pending
          ? { supplier_name_input: selectedSupplier.name }
          : { supplier: form.supplier }),
        ...destinationPayload(),
        received_date: form.entryDate,
        po_number: form.poNumber,
        supplier_invoice_number: form.supplierInvoiceNumber,
        notes: form.notes,
        idempotency_key: idempotencyKey,
        item_inputs: itemInputs
      })
    });

    if (!response.ok) {
      const details = await response.json().catch(() => ({}));
      throw new Error(firstApiError(details) || "Could not create receiving record.");
    }

    const created = await response.json();
    let outcome = "";
    if (created.reservation) {
      outcome = ` Reserved for ${created.reservation.reserved_for} (${created.reservation.reservation_number}).`;
    } else if (created.assignment) {
      outcome = ` Assigned to ${created.assignment.issued_to} (${created.assignment.issue_number}).`;
    }
    if (created.request_reservations?.length) {
      outcome += ` Reserved for ${created.request_reservations
        .map((row) => `${row.client_name} (${row.request_number})`)
        .join(", ")}.`;
    }
    showSuccess(`Receiving record created.${outcome}`);
    navigateAfterDelay(created.id ? `/operations/receiving/${created.id}/` : data.routes.receivingRecords);
  }

  async function createProductUnits() {
    for (const line of lines) {
      const quantity = Number(line.quantity) || 0;
      const serials = parseSerials(line.serials);

      for (let index = 0; index < quantity; index += 1) {
        // No typed serial: omit it and the backend makes one and flags the unit.
        const serialNumber = serials[index] || "";
        const response = await fetch(data.api.productUnits, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": data.csrfToken
          },
          body: JSON.stringify({
            product: line.product.id,
            ...(serialNumber ? { serial_number: serialNumber } : {}),
            status: "available",
            supplier: null,
            cost: line.cost || "0.00",
            purchase_date: form.entryDate,
            notes: form.notes
          })
        });

        if (!response.ok) {
          const details = await response.json().catch(() => ({}));
          throw new Error(firstApiError(details) || "Could not create stock unit.");
        }
      }
    }

    showSuccess("Stock units added.");
    navigateAfterDelay(data.routes.inventory);
  }

  async function saveStockUnits() {
    setSaving(true);
    try {
      if (!form.entryDate) {
        throw new Error(`${isReceiving ? "Receiving Date" : "Entry Date"} is required.`);
      }
      if (!lines.length) {
        throw new Error("At least one product is required.");
      }
      if (isReceiving && !form.supplier) {
        throw new Error("Supplier is required when receiving stock.");
      }

      if (isReceiving) {
        await createReceivingRecord();
      } else {
        await createProductUnits();
      }
      // saving intentionally stays true here until navigateAfterDelay's
      // redirect fires (scheduled inside createReceivingRecord/
      // createProductUnits above) -- see SavingOverlay.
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
              <h1 className="bim-page-title">{isReceiving ? "Receive Stock" : "Add Unit"}</h1>
              <p className="bim-page-description">
                {isReceiving
                  ? "Record supplier stock received with reference details."
                  : "Add physical inventory units without supplier or receipt details."}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/inventory/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveStockUnits} type="button" className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Save className="h-4 w-4" />
                {isReceiving ? "Receive Stock" : "Add Units"}
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          {canReceiveFromRequest && openRequests.length ? (
            <ReceiveFromRequests requests={openRequests} selectedIds={selectedRequestIds} onToggle={toggleRequest} />
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection
              icon={isReceiving ? "inbox" : "package-plus"}
              title={isReceiving ? "Receiving Information" : "Unit Entry"}
              subtitle={isReceiving ? "Supplier and reference details for this stock receipt." : "Minimal details for manual stock-unit entry."}
            >
              <div className="grid gap-5">
                <Field label={isReceiving ? "Receiving Date" : "Entry Date"} required>
                  <DateInput value={form.entryDate} onChange={(value) => updateField("entryDate", value)} />
                </Field>
                {isReceiving ? (
                  <SearchableCreatableSelect
                    label="Supplier"
                    required
                    value={form.supplier}
                    onChange={(value) => updateField("supplier", value)}
                    options={suppliers}
                    getOptionLabel={(item) => item.name}
                    onCreate={createSupplierOption}
                    placeholder="Search or create supplier..."
                    loading={refsLoading}
                  />
                ) : null}
                {destinationOptions.length ? (
                  <Field label="Destination">
                    <SelectInput
                      value={destination}
                      onChange={(value) => setForm((current) => ({ ...current, destination: value, destinationValue: "" }))}
                      options={destinationOptions}
                      placeholder="Keep in stock"
                    />
                  </Field>
                ) : null}
                {destination === "reserve" ? (
                  <ReservedForPicker
                    type={form.reservedForType}
                    onTypeChange={(value) => updateField("reservedForType", value)}
                    value={form.destinationValue}
                    onValueChange={(value) => updateField("destinationValue", value)}
                    typeOptions={RECEIVING_RESERVE_TYPE_OPTIONS}
                    clients={partyLookups.clients}
                    internalParties={partyLookups.internalParties}
                    setClients={partyLookups.setClients}
                    setInternalParties={partyLookups.setInternalParties}
                  />
                ) : null}
                {isAssigning ? (
                  <InternalPartyPicker
                    label="Assigned To"
                    required
                    value={form.destinationValue}
                    onChange={(value) => updateField("destinationValue", value)}
                    parties={partyLookups.internalParties}
                    setParties={partyLookups.setInternalParties}
                  />
                ) : null}
                {isReceiving ? (
                  <>
                    <Field label="Supplier Invoice #">
                      <TextInput value={form.supplierInvoiceNumber} onChange={(value) => updateField("supplierInvoiceNumber", value)} placeholder="Enter supplier invoice #" />
                    </Field>
                    <Field label="Purchase Order #">
                      <TextInput value={form.poNumber} onChange={(value) => updateField("poNumber", value)} placeholder="Enter purchase order #" />
                    </Field>
                  </>
                ) : null}
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Condition notes, discrepancies, special instructions..." />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Products" subtitle="Search or scan a product, then add physical units.">
              <div className="relative">
                <div className="flex flex-col gap-3 sm:flex-row">
                  <SearchBar
                    className="flex-1"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onScan={handleProductScan}
                    placeholder="Search product by name, SKU, or barcode..."
                  />
                  {canCreateProduct ? (
                    <button
                      type="button"
                      onClick={() => setNewProductOpen(true)}
                      className="inline-flex h-10 items-center gap-2 rounded-md border border-nexus-line px-3 text-sm font-semibold text-zinc-200 hover:bg-nexus-panel2"
                    >
                      <Plus className="h-4 w-4" />
                      New Product
                    </button>
                  ) : null}
                </div>
                {query && !filteredProducts.length && !refsLoading ? (
                  <div className="absolute z-20 mt-2 w-full rounded-panel border border-nexus-line bg-nexus-panel px-4 py-3 text-sm text-zinc-400 shadow-2xl">
                    No product matches &quot;{query}&quot;.
                    {canCreateProduct ? (
                      <button
                        type="button"
                        onClick={() => setNewProductOpen(true)}
                        className="ml-2 font-semibold text-[var(--bim-orange-text)] hover:text-white"
                      >
                        Create it now
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {filteredProducts.length ? (
                  <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel shadow-2xl">
                    {filteredProducts.map((product) => (
                      <button
                        key={product.id}
                        onClick={() => addProductLine(product)}
                        type="button"
                        className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                      >
                        <span>
                          <span className="block text-sm font-bold text-white">
                            {product.display_name}
                            <AvailableCount available={product.available_units} total={product.total_units} className="ml-2" />
                          </span>
                          <span className="font-mono text-xs text-[var(--bim-orange-text)]">{product.sku}</span>
                        </span>
                        <Plus className="h-4 w-4 text-zinc-500" />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="mt-4 rounded-lg border border-dashed border-nexus-line bg-nexus-panel2">
                {lines.length ? (
                  lines.map((line) => (
                    // Wraps by the card's own width, which a screen breakpoint cannot tell.
                    <div key={line.key} className="flex items-start gap-3 border-b border-nexus-line p-4 last:border-b-0">
                      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">
                        <div className="min-w-0 flex-[1_1_12rem]">
                          <p className="font-bold text-white">{line.product.display_name}</p>
                          <p className="mt-1 font-mono text-xs text-[var(--bim-orange-text)]">{line.product.sku}</p>
                          {line.requestLine ? (
                            <p className="mt-2 text-xs font-semibold text-zinc-300">
                              For{" "}
                              <RecordNumberLink href={clientRequestHref(line.requestLine.requestId)}>
                                {line.requestLine.requestNumber}
                              </RecordNumberLink>{" "}
                              {line.requestLine.clientName} <ClientMarkers id={line.requestLine.clientId} />, needs {formatCount(line.requestLine.outstanding)}
                            </p>
                          ) : destinationParty ? (
                            <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs font-semibold text-zinc-300">
                              <input
                                type="checkbox"
                                checked={line.reserve !== false}
                                onChange={(event) => updateLine(line.key, "reserve", event.target.checked)}
                              />
                              {isAssigning ? "Assign to" : "Reserve for"} {destinationParty.name}
                            </label>
                          ) : null}
                        </div>
                        <div className="max-w-[8rem] flex-[1_1_6rem]">
                          <CompactField label="Quantity">
                            <TextInput value={line.quantity} onChange={(value) => updateLine(line.key, "quantity", value)} />
                          </CompactField>
                        </div>
                        <div className="max-w-[8rem] flex-[1_1_6rem]">
                          <CompactField label="Unit Cost">
                            <TextInput value={line.cost} onChange={(value) => updateLine(line.key, "cost", value)} />
                          </CompactField>
                        </div>
                        <div className="min-w-0 flex-[1_1_16rem]">
                          <CompactField label="Serial Numbers">
                            <div className="flex items-start gap-2">
                              <textarea
                                value={line.serials}
                                onChange={(event) => updateLine(line.key, "serials", event.target.value)}
                                className="min-h-10 min-w-0 flex-1 rounded-md border border-nexus-line bg-nexus-page px-3 py-2 text-sm text-zinc-200 outline-none placeholder:text-zinc-600"
                                placeholder="One per line. Blank = no serial (generic unit)"
                              />
                              <ScanButton
                                multiple
                                title="Scan Serial Numbers"
                                label="Scan serial numbers"
                                onScan={(code) => addScannedSerial(line.key, code)}
                                className="h-10 w-10 rounded-md border border-nexus-line"
                              />
                            </div>
                          </CompactField>
                        </div>
                      </div>
                      <button onClick={() => removeLine(line.key)} type="button" className="shrink-0 text-zinc-500 hover:text-nexus-red" aria-label={`Remove ${line.product.display_name}`}>
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))
                ) : (
                  <div className="grid min-h-36 place-items-center text-center text-sm text-zinc-600">
                    <span>
                      <Package className="mx-auto mb-3 h-8 w-8" />
                      No products added yet
                      <br />
                      Search above, or create a new product, to add items
                    </span>
                  </div>
                )}
              </div>
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">{isReceiving ? "Receiving Summary" : "Unit Summary"}</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Date" value={formatDate(form.entryDate)} />
              {isReceiving ? <DetailRow label="Supplier" value={selectedSupplier?.name || "-"} /> : null}
              {destinationOptions.length ? (
                <DetailRow
                  label="Destination"
                  value={destinationOptions.find(([key]) => key === destination)?.[1].replace("...", "") || "Keep in stock"}
                />
              ) : null}
              {destination ? (
                <DetailRow label={isAssigning ? "Assigned To" : "Reserved For"} value={destinationParty?.name || "-"} />
              ) : null}
              {isReceiving ? <DetailRow label="Supplier Invoice #" value={form.supplierInvoiceNumber || "-"} /> : null}
              {isReceiving ? <DetailRow label="Purchase Order #" value={form.poNumber || "-"} /> : null}
              {selectedRequestIds.length ? (
                <DetailRow
                  label="Client Requests"
                  value={[...new Set(lines.filter((line) => line.requestLine).map((line) => line.requestLine.requestNumber))].join(", ")}
                />
              ) : null}
              <DetailRow label={isReceiving ? "Received By" : "Added By"} value={handledByName} />
              <DetailRow label="Products" value={lines.length} strong />
              <DetailRow label="Total Units" value={totalUnits} strong />
              <DetailRow label="Total Cost" value={totalCost ? `$${totalCost.toFixed(2)}` : "-"} />
            </dl>
          </section>
        </aside>
      </div>
      {newProductOpen ? (
        <QuickAddProductModal
          data={data}
          initialName={query}
          onClose={() => setNewProductOpen(false)}
          onCreated={handleProductCreated}
        />
      ) : null}
    </Shell>
  );
}
