import { useEffect, useState } from "react";
import { Package, Plus, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { DateInput, SearchBar, useToast } from "../../../components/ui";
import { workflowMeta } from "../../../constants/uiRegistry";
import { formatCount, formatDate, todayLocal } from "../../../utils/formatters";
import { AvailableCount } from "../../../components/common/AvailableCount";
import { ClientMarkers } from "../../../components/common/ClientMarkers";
import { ClientPicker } from "../../../components/party/ClientPicker";
import { DetailRow } from "../../../components/common/display";
import { FormSection, Field, TextInput, CompactField, SavingOverlay } from "../../../components/common/forms";
import { Shell } from "../../../components/layout/Shell";
import { groupSelectedUnits } from "../../../components/stock/genericUnits";
import {
  findUnitBySerial,
  buildUnitPickerRows,
  UnitPickerResults
} from "../../../components/stock/unitPickers";
import { firstApiError } from "../../../utils/apiErrors";
import { NOT_LOADED } from "../../../utils/clientSearch";
import { navigateAfterDelay } from "../../../utils/navigation";
import { useRefocusKey } from "../../../hooks/useRefocusKey";

export function CreateDeliveryPage({ data }) {
  const today = todayLocal();
  const reservationId = new URLSearchParams(window.location.search).get("reservation") || "";
  const [reservation, setReservation] = useState(null);
  const [form, setForm] = useState({
    client: "",
    customerName: "",
    receiverName: "",
    invoiceNumber: "",
    deliveryDate: today,
    notes: ""
  });
  const [units, setUnits] = useState([]);
  const [clients, setClients] = useState(NOT_LOADED);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();
  const refocus = useRefocusKey();

  // A client added in another tab shows up on coming back to this one.
  useEffect(() => {
    if (!refocus) return undefined;
    const controller = new AbortController();
    fetch(data.api.clients, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((list) => {
        if (list) setClients((current) => [...list, ...current.filter((item) => item.__pending)]);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [refocus, data.api.clients]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const [response, clientsResponse] = await Promise.all([
        fetch(`${data.api.productUnits}?status=available`, { signal: controller.signal }),
        fetch(data.api.clients, { signal: controller.signal })
      ]);
      setUnits(response.ok ? await response.json() : []);
      setClients(clientsResponse.ok ? await clientsResponse.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load available stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.clients, data.api.productUnits]);

  // Delivering a reservation: pre-fill its client and reserved units. The unit
  // list is fixed to the reservation lines (the whole reservation is delivered).
  useEffect(() => {
    if (!reservationId) return undefined;
    const controller = new AbortController();

    async function loadReservation() {
      const response = await fetch(data.api.reservationDetail.replace("{id}", reservationId), {
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Could not load the reservation.");
      const record = await response.json();
      if (record.status !== "active" || record.reserved_for_type !== "client") {
        throw new Error("Only active client reservations can be delivered.");
      }
      setReservation(record);
      // The order's number, so it is never typed a second time.
      const orderNumber = [...new Set((record.client_requests || []).map((request) => request.number).filter(Boolean))]
        .join(", ")
        .slice(0, 100);
      setForm((current) => ({
        ...current,
        client: record.reserved_for_client ? String(record.reserved_for_client) : current.client,
        customerName: record.reserved_for || current.customerName,
        invoiceNumber: current.invoiceNumber || orderNumber
      }));
      setSelectedUnits(
        (record.items || [])
          .filter((item) => item.isactive)
          .map((item) => ({
            id: item.product_unit,
            product: item.product,
            product_name: item.product_name,
            product_sku: item.product_sku,
            serial_number: item.serial_number,
            serial_is_generated: item.serial_is_generated,
            status: item.product_unit_status,
            salePrice: "0.00"
          }))
      );
    }

    loadReservation().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError(loadFailure.message);
      }
    });

    return () => controller.abort();
  }, [data.api.reservationDetail, reservationId]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addClientItem(item) {
    setClients((current) =>
      current.some((client) => client.id === item.id)
        ? current
        : [...current, item].sort((a, b) => a.name.localeCompare(b.name))
    );
  }

  function createClientOption(name) {
    // New Client values are held locally (not saved to the server) until the
    // delivery itself saves successfully -- see createLookupOption in
    // AddProductPage for the identical pattern used for Category/Brand.
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error("Enter a client name before creating it.");
    }
    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const pending = { id: pendingId, name: trimmedName, __pending: true };
    addClientItem(pending);
    updateField("client", pendingId);
    updateField("customerName", pending.name);
    return pending;
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, { ...unit, salePrice: "0.00" }]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits.map((unit) => ({ ...unit, salePrice: "0.00" }))]);
    setQuery("");
  }

  function handleScan(code) {
    const match = findUnitBySerial(units, code);
    if (!match) {
      setQuery(code);
    } else if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  const totalSalePrice = selectedUnits.reduce(
    (total, unit) => total + (Number(unit.salePrice) || 0),
    0
  );

  function updateUnitSalePrice(unitId, value) {
    setSelectedUnits((current) =>
      current.map((unit) => (unit.id === unitId ? { ...unit, salePrice: value } : unit))
    );
  }

  async function completeDelivery() {
    setSaving(true);
    try {
      const selectedClient = clients.find((client) => String(client.id) === String(form.client));
      if (!selectedClient || !selectedUnits.length) {
        throw new Error("Client and at least one stock unit are required.");
      }

      const response = await fetch(data.api.deliveries, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...(selectedClient.__pending
            ? { client_name_input: selectedClient.name }
            : { client: selectedClient.id }),
          customer_name: selectedClient.name,
          receiver_name: form.receiverName,
          invoice_number: form.invoiceNumber,
          delivery_date: form.deliveryDate,
          notes: form.notes,
          ...(reservation ? { from_reservation: reservation.id } : {}),
          unit_ids: selectedUnits.map((unit) => unit.id),
          unit_sale_prices: Object.fromEntries(
            selectedUnits.map((unit) => [unit.id, unit.salePrice || "0.00"])
          )
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not complete delivery.");
      }

      const created = await response.json();
      showSuccess("Delivery completed.");
      navigateAfterDelay(created.id ? `/operations/deliveries/${created.id}/` : data.routes.deliveryRecords);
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
              <h1 className="bim-page-title">Create Delivery</h1>
              <p className="bim-page-description">
                {reservation
                  ? `Delivering reservation ${reservation.reservation_number}. Its reserved units are sold to the client and the reservation is closed.`
                  : "Record outgoing stock and update unit status."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3 text-sm">
              <a href={reservation ? `/operations/reservations/${reservation.id}/` : "/inventory/"} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={completeDelivery} type="button" className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                Complete Delivery
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="delivery" title="Delivery Information" subtitle="Internal stock exit details for this dispatch.">
              <div className="grid gap-5">
                <Field label="Delivery Date" required>
                  <DateInput value={form.deliveryDate} onChange={(value) => updateField("deliveryDate", value)} />
                </Field>
                <ClientPicker
                  warnBlacklisted
                  value={form.client}
                  onChange={(value) => {
                    const selected = clients.find((client) => String(client.id) === String(value));
                    updateField("client", value);
                    updateField("customerName", selected?.name || "");
                  }}
                  options={clients}
                  onCreate={createClientOption}
                />
                <Field label="Receiver">
                  <TextInput value={form.receiverName} onChange={(value) => updateField("receiverName", value)} placeholder="Person receiving the delivery (optional)" />
                </Field>
                <Field label="Invoice / Quotation Number">
                  <TextInput value={form.invoiceNumber} onChange={(value) => updateField("invoiceNumber", value)} placeholder="Enter the invoice or quotation number" />
                </Field>
              </div>
              <div className="mt-5">
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Delivery notes or handover instructions..." />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Stock Units" subtitle={reservation ? "Reserved units from this reservation." : "Search available stock units and add them to this delivery."}>
              <div className="relative" hidden={Boolean(reservationId)}>
                <SearchBar
                  className="flex-1"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onScan={handleScan}
                  placeholder="Search available unit by product, SKU, barcode, or serial..."
                />
                <UnitPickerResults
                  rows={pickerRows}
                  className="absolute z-20 mt-2 w-full overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel shadow-2xl"
                  onAddGeneric={addUnits}
                  renderUnit={(unit, available) => (
                      <button
                        key={unit.id}
                        onClick={() => addUnit(unit)}
                        type="button"
                        className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2"
                      >
                        <span>
                          <span className="block text-sm font-bold text-white">
                            {unit.product_name}
                            <AvailableCount available={available} className="ml-2" />
                          </span>
                          <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.product_sku} / {unit.serial_number}</span>
                        </span>
                        <Plus className="h-4 w-4 text-zinc-500" />
                      </button>
                  )}
                />
              </div>

              <div className="mt-4 rounded-lg border border-dashed border-nexus-line bg-nexus-panel2">
                {selectedUnits.length ? (
                  groupSelectedUnits(selectedUnits).map((entry) => {
                    const unit = entry.units[0];
                    const many = entry.generic && entry.units.length > 1;
                    return (
                      <div key={entry.key} className="flex items-start gap-3 border-b border-nexus-line p-4 last:border-b-0">
                        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">
                          <div className="min-w-0 flex-[1_1_12rem]">
                            <p className="font-bold text-white">{unit.product_name}</p>
                            <p className="mt-1 font-mono text-xs text-[var(--bim-orange-text)]">{unit.product_sku}</p>
                          </div>
                          <p className="min-w-0 flex-[1_1_8rem] break-all font-mono text-sm text-zinc-300">
                            {entry.generic ? (
                              <>
                                No serial
                                <span className="ml-2 font-sans text-xs text-zinc-500">
                                  {formatCount(entry.units.length)} {entry.units.length === 1 ? "unit" : "units"}
                                </span>
                              </>
                            ) : (
                              unit.serial_number
                            )}
                          </p>
                          <div className="max-w-[14rem] flex-[1_1_9rem]">
                            <CompactField label={many ? "Reference Sale Price (each)" : "Reference Sale Price"}>
                              <TextInput
                                value={unit.salePrice}
                                onChange={(value) => entry.units.forEach((member) => updateUnitSalePrice(member.id, value))}
                              />
                            </CompactField>
                          </div>
                        </div>
                        {reservationId ? null : (
                          <button
                            onClick={() => entry.units.forEach((member) => removeUnit(member.id))}
                            type="button"
                            className="shrink-0 text-zinc-500 hover:text-nexus-red"
                            aria-label={entry.generic ? `Remove ${unit.product_name} (no serial)` : `Remove ${unit.serial_number}`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="grid min-h-36 place-items-center text-center text-sm text-zinc-600">
                    <span>
                      <Package className="mx-auto mb-3 h-8 w-8" />
                      No stock units selected yet
                      <br />
                      Search above to add available units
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
              <h2 className="bim-section-title">Delivery Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Date" value={formatDate(form.deliveryDate)} />
              <DetailRow label="Client" value={<>{clients.find((client) => String(client.id) === String(form.client))?.name || "-"} <ClientMarkers id={form.client} /></>} />
              <DetailRow label="Receiver" value={form.receiverName || "-"} />
              <DetailRow label="Invoice / Quotation Number" value={form.invoiceNumber || "-"} />
              <DetailRow label="Units" value={selectedUnits.length} strong />
              <DetailRow label="Reference Sale Price" value={totalSalePrice ? `$${totalSalePrice.toFixed(2)}` : "-"} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}
