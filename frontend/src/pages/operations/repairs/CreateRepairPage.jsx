import { useEffect, useState } from "react";
import { Plus, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { Button, DateInput, ScanButton, SearchBar, useToast } from "../../../components/ui";
import { formatDate, todayLocal } from "../../../utils/formatters";
import { AvailableCount } from "../../../components/common/AvailableCount";
import { SearchableCreatableSelect } from "../../../components/common/SearchableCreatableSelect";
import { DetailRow, PanelHeader } from "../../../components/common/display";
import { FormSection, Field, TextInput, SavingOverlay } from "../../../components/common/forms";
import { Shell } from "../../../components/layout/Shell";
import {
  REPAIR_SOURCE_OPTIONS,
  usePartyLookups,
  supplierPayload,
  pendingNamedPartyCreator,
  RepairSourcePicker,
  repairSourcePayload
} from "../../../components/party/partyPickers";
import {
  findUnitBySerial,
  buildUnitPickerRows,
  UnitPickerResults,
  SelectedUnitsTable
} from "../../../components/stock/unitPickers";
import { firstApiError } from "../../../utils/apiErrors";
import { navigateAfterDelay } from "../../../utils/navigation";

export function CreateRepairPage({ data }) {
  const today = todayLocal();
  const [form, setForm] = useState({
    repairReason: "",
    vendorValue: "",
    source: "internal_stock",
    sourceClientValue: "",
    sourceInternalValue: "",
    repairDate: today,
    notes: ""
  });
  const partyLookups = usePartyLookups(data, { clients: true, suppliers: true, internalParties: true });
  // Items a client brought in that are not in the system yet (source "client_item").
  const [clientItems, setClientItems] = useState([{ product: "", serial: "" }]);
  const [productOptions, setProductOptions] = useState([]);
  const isClientItem = form.source === "client_item";

  useEffect(() => {
    const controller = new AbortController();
    fetch(data.api.products, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : []))
      .then((products) =>
        setProductOptions(
          products.map((product) => ({
            id: product.id,
            name: `${product.display_name || product.descript || product.name || "Product"} (${product.sku})`,
            available: product.available_units,
            total: product.total_units
          }))
        )
      )
      .catch(() => {});
    return () => controller.abort();
  }, [data.api.products]);

  function updateClientItem(index, field, value) {
    setClientItems((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, [field]: value } : item)));
  }

  const [units, setUnits] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const response = await fetch(`${data.api.productUnits}?status=available`, {
        signal: controller.signal
      });
      setUnits(response.ok ? await response.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load available stock units.");
      }
    });

    return () => controller.abort();
  }, [data.api.productUnits]);

  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const pickerRows = buildUnitPickerRows(units, selectedIds, query);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function addUnit(unit) {
    setSelectedUnits((current) => [...current, unit]);
    setQuery("");
  }

  function addUnits(newUnits) {
    setSelectedUnits((current) => [...current, ...newUnits]);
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

  async function saveRepair() {
    setSaving(true);
    try {
      if (isClientItem) {
        if (!form.vendorValue || !form.repairReason.trim()) {
          throw new Error("Supplier and repair reason are required.");
        }
        if (!form.sourceClientValue) {
          throw new Error("Choose the client this item belongs to.");
        }
        if (clientItems.some((item) => !item.product || !item.serial.trim())) {
          throw new Error("Choose the product and enter the serial number for every item.");
        }
      } else if (!form.vendorValue || !form.repairReason.trim() || !selectedUnits.length) {
        throw new Error("Supplier, repair reason, and at least one available stock unit are required.");
      }
      if (form.source === "client_return" && !form.sourceClientValue) {
        throw new Error("Choose the client this repair came from.");
      }
      if (form.source === "internal_party" && !form.sourceInternalValue) {
        throw new Error("Choose the employee this repair came from.");
      }

      const response = await fetch(data.api.repairs, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          repair_reason: form.repairReason,
          ...supplierPayload(form.vendorValue, partyLookups.suppliers, "vendor", "vendor_name_input"),
          ...repairSourcePayload(
            form.source,
            form.sourceClientValue,
            form.sourceInternalValue,
            partyLookups.internalParties,
            partyLookups.clients
          ),
          repair_date: form.repairDate || null,
          notes: form.notes,
          ...(isClientItem
            ? {
                client_items: clientItems.map((item) => ({
                  product: Number(item.product),
                  serial_number: item.serial.trim()
                })),
                unit_ids: []
              }
            : { unit_ids: selectedUnits.map((unit) => unit.id) })
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create repair.");
      }

      const created = await response.json();
      showSuccess("Repair created.");
      navigateAfterDelay(created.id ? `/operations/repairs/${created.id}/` : data.routes.repairRecords);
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
              <h1 className="bim-page-title">Create Repair</h1>
              <p className="bim-page-description">
                {isClientItem
                  ? "Take in an item that belongs to a client and send it for repair. It counts in your stock while it is in Repair."
                  : "Move active available stock into repair, testing, or diagnosis."}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/repairs/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveRepair} type="button" className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="wrench" className="h-4 w-4" />
                Save Repair
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="wrench" title="Repair Information" subtitle="Operational repair or testing details for selected stock units.">
              <div className="grid gap-5">
                <Field label="Repair Date">
                  <DateInput value={form.repairDate} onChange={(value) => updateField("repairDate", value)} />
                </Field>
                <SearchableCreatableSelect
                  label="Supplier"
                  required
                  value={form.vendorValue}
                  onChange={(value) => updateField("vendorValue", value)}
                  options={partyLookups.suppliers}
                  onCreate={pendingNamedPartyCreator(partyLookups.suppliers, partyLookups.setSuppliers)}
                  placeholder="Search or create supplier..."
                />
                <RepairSourcePicker
                  source={form.source}
                  onSourceChange={(value) => updateField("source", value)}
                  clientValue={form.sourceClientValue}
                  onClientChange={(value) => updateField("sourceClientValue", value)}
                  internalValue={form.sourceInternalValue}
                  onInternalChange={(value) => updateField("sourceInternalValue", value)}
                  lookups={partyLookups}
                />
                <Field label="Repair Reason" required>
                  <TextInput value={form.repairReason} onChange={(value) => updateField("repairReason", value)} placeholder="Why this stock is going to repair" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            {isClientItem ? (
            <FormSection icon="box" title="Client's Items" subtitle="Each item the client brought in: choose its product and enter its serial number.">
              <div className="space-y-4">
                {clientItems.map((item, index) => (
                  <div key={index} className="flex items-end gap-3 rounded-lg border border-nexus-line bg-nexus-panel2 p-4">
                    <div className="flex min-w-0 flex-1 flex-wrap items-end gap-3">
                      <div className="min-w-0 flex-[1_1_14rem]">
                        <SearchableCreatableSelect
                          label="Product"
                          required
                          value={item.product}
                          onChange={(value) => updateClientItem(index, "product", value)}
                          options={productOptions}
                          renderOptionMeta={(option) => <AvailableCount available={option.available} total={option.total} />}
                          placeholder="Search product..."
                        />
                      </div>
                      <div className="min-w-0 flex-[1_1_14rem]">
                        <Field label="Serial Number" required>
                          <div className="flex items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <TextInput value={item.serial} onChange={(value) => updateClientItem(index, "serial", value)} placeholder="Serial number on the item" />
                            </div>
                            <ScanButton
                              title="Scan Serial Number"
                              label="Scan serial number"
                              onScan={(code) => updateClientItem(index, "serial", code)}
                              className="h-10 w-10 rounded-md border border-nexus-line"
                            />
                          </div>
                        </Field>
                      </div>
                    </div>
                    {clientItems.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setClientItems((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                        className="mb-2 text-zinc-500 hover:text-nexus-red"
                        aria-label="Remove item"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                ))}
                <Button type="button" variant="secondary" onClick={() => setClientItems((current) => [...current, { product: "", serial: "" }])}>
                  <Plus className="h-4 w-4" />
                  Add another item
                </Button>
                <p className="text-xs text-zinc-500">
                  If the serial number is already in the system, use that unit instead: Create Client Return for a sold unit.
                  The product must already exist in the catalogue (Add Product first if it does not).
                </p>
              </div>
            </FormSection>
            ) : (
            <FormSection icon="box" title="Available Units" subtitle="Only active available units can be sent to repair. Reserved, issued, and sold units must use their own workflows before repair.">
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search product, SKU, barcode, or serial..."
              />
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel"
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
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No units selected for repair yet." />
            </FormSection>
            )}
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Repair Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Repair Date" value={formatDate(form.repairDate)} />
              <DetailRow
                label="Supplier"
                value={partyLookups.suppliers.find((supplier) => String(supplier.id) === String(form.vendorValue))?.name || "-"}
              />
              <DetailRow
                label="Source"
                value={REPAIR_SOURCE_OPTIONS.find(([source]) => source === form.source)?.[1] || "-"}
              />
              <DetailRow label="Reason" value={form.repairReason || "-"} />
              <DetailRow label={isClientItem ? "Items" : "Selected Units"} value={isClientItem ? clientItems.length : selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}
