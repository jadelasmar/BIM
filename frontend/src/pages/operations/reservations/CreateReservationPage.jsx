import { useEffect, useState } from "react";
import { Plus, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { SearchBar, useToast } from "../../../components/ui";
import { AvailableCount } from "../../../components/common/AvailableCount";
import { DetailRow, PanelHeader } from "../../../components/common/display";
import { FormSection, Field, TextInput, SavingOverlay } from "../../../components/common/forms";
import { Shell } from "../../../components/layout/Shell";
import {
  usePartyLookups,
  ReservedForPicker,
  reservedForPayload,
  reservedForSummary
} from "../../../components/party/partyPickers";
import {
  findUnitBySerial,
  buildUnitPickerRows,
  UnitPickerResults,
  SelectedUnitsTable
} from "../../../components/stock/unitPickers";
import { firstApiError } from "../../../utils/apiErrors";
import { navigateAfterDelay } from "../../../utils/navigation";
import { ClientMarkers } from "../../../components/common/ClientMarkers";

export function CreateReservationPage({ data }) {
  const [form, setForm] = useState({
    reservedForType: "client",
    reservedForValue: "",
    reason: "",
    notes: ""
  });
  const partyLookups = usePartyLookups(data, { clients: true, suppliers: true, internalParties: true });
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

  async function saveReservation() {
    setSaving(true);
    try {
      if (!form.reservedForValue || !selectedUnits.length) {
        throw new Error("Who the stock is reserved for and at least one available stock unit are required.");
      }

      const response = await fetch(data.api.reservations, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...reservedForPayload(form.reservedForType, form.reservedForValue, partyLookups),
          reason: form.reason,
          notes: form.notes,
          unit_ids: selectedUnits.map((unit) => unit.id)
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create reservation.");
      }

      const created = await response.json();
      showSuccess("Reservation created.");
      navigateAfterDelay(created.id ? `/operations/reservations/${created.id}/` : data.routes.reservationRecords);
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
              <h1 className="bim-page-title">Create Reservation</h1>
              <p className="bim-page-description">Hold available stock without delivering it.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/reservations/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveReservation} type="button" className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="clock-3" className="h-4 w-4" />
                Save Reservation
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="clock-3" title="Reservation Information" subtitle="Operational hold details for selected stock units.">
              <div className="grid gap-5">
                <ReservedForPicker
                  type={form.reservedForType}
                  onTypeChange={(value) => updateField("reservedForType", value)}
                  value={form.reservedForValue}
                  onValueChange={(value) => updateField("reservedForValue", value)}
                  clients={partyLookups.clients}
                  suppliers={partyLookups.suppliers}
                  internalParties={partyLookups.internalParties}
                  setInternalParties={partyLookups.setInternalParties}
                  setClients={partyLookups.setClients}
                  setSuppliers={partyLookups.setSuppliers}
                />
                <Field label="Reason">
                  <TextInput value={form.reason} onChange={(value) => updateField("reason", value)} placeholder="Why this stock is being held" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Available Units" subtitle="Only active available units can be reserved.">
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

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No units selected for reservation yet." />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Reservation Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow
                label="Reserved For"
                value={
                  <>
                    {reservedForSummary(form.reservedForType, form.reservedForValue, partyLookups) || "-"}{" "}
                    {form.reservedForType === "client" ? <ClientMarkers id={form.reservedForValue} /> : null}
                  </>
                }
              />
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}
