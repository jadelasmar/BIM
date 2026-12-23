import { useEffect, useState } from "react";
import { Plus, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { DateInput, SearchBar, useToast } from "../../../components/ui";
import { formatDate, todayLocal } from "../../../utils/formatters";
import { AvailableCount } from "../../../components/common/AvailableCount";
import { DetailRow, PanelHeader } from "../../../components/common/display";
import { FormSection, Field, TextInput, SelectInput, SavingOverlay } from "../../../components/common/forms";
import { Shell } from "../../../components/layout/Shell";
import {
  findUnitBySerial,
  buildUnitPickerRows,
  UnitPickerResults,
  SelectedUnitsTable
} from "../../../components/stock/unitPickers";
import { firstApiError } from "../../../utils/apiErrors";
import { navigateAfterDelay } from "../../../utils/navigation";

const REMOVAL_REASON_OPTIONS = [
  ["damaged", "Damaged"],
  ["lost", "Lost"],
  ["stolen", "Stolen"],
  ["written_off", "Written Off"],
  ["other", "Other"]
];

export function CreateRemovalPage({ data }) {
  const today = todayLocal();
  const [form, setForm] = useState({
    removalDate: today,
    reason: "",
    notes: ""
  });
  const [units, setUnits] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnits() {
      const response = await fetch(`${data.api.productUnits}?exclude_status=sold,removed&with_location=1`, {
        signal: controller.signal
      });
      setUnits(response.ok ? await response.json() : []);
    }

    loadUnits().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setLoadError("Could not load stock units.");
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

  async function saveRemoval() {
    setSaving(true);
    try {
      if (!form.reason || !selectedUnits.length) {
        throw new Error("Reason and at least one stock unit are required.");
      }

      const response = await fetch(data.api.removals, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          reason: form.reason,
          removal_date: form.removalDate || null,
          notes: form.notes,
          unit_ids: selectedUnits.map((unit) => unit.id)
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create removal record.");
      }

      const created = await response.json();
      showSuccess("Unit removed from inventory.");
      navigateAfterDelay(created.id ? `/operations/removals/${created.id}/` : data.routes.removalRecords);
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
              <h1 className="bim-page-title">Remove Unit</h1>
              <p className="bim-page-description">Permanently remove a unit from inventory for damage, loss, theft, or write-off.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/removals/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveRemoval} type="button" className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="package-x" className="h-4 w-4" />
                Save Removal
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="package-x" title="Removal Information" subtitle="Permanent removal details for selected stock units.">
              <div className="grid gap-5">
                <Field label="Removal Date">
                  <DateInput value={form.removalDate} onChange={(value) => updateField("removalDate", value)} />
                </Field>
                <Field label="Reason" required>
                  <SelectInput
                    value={form.reason}
                    onChange={(value) => updateField("reason", value)}
                    options={REMOVAL_REASON_OPTIONS}
                    placeholder="Select a reason..."
                  />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Eligible Units" subtitle="Any unit not already sold or removed can be selected -- available, reserved, issued, or in repair.">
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
                        {unit.location && unit.status !== "available" ? (
                          <span className="mt-1 block text-xs text-zinc-400">{unit.location.text}</span>
                        ) : null}
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No units selected for removal yet." />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Removal Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Removal Date" value={formatDate(form.removalDate)} />
              <DetailRow
                label="Reason"
                value={REMOVAL_REASON_OPTIONS.find(([value]) => value === form.reason)?.[1] || "-"}
              />
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}
