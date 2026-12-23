import { useEffect, useState } from "react";
import { Plus, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { DateInput, SearchBar, useToast } from "../../../components/ui";
import { formatDate, todayLocal } from "../../../utils/formatters";
import { AvailableCount } from "../../../components/common/AvailableCount";
import { DetailRow, PanelHeader } from "../../../components/common/display";
import { FormSection, Field, TextInput, SavingOverlay } from "../../../components/common/forms";
import { Shell } from "../../../components/layout/Shell";
import {
  usePartyLookups,
  internalPartyLabel,
  internalPartyPayload,
  InternalPartyPicker
} from "../../../components/party/partyPickers";
import {
  findUnitBySerial,
  buildUnitPickerRows,
  UnitPickerResults,
  SelectedUnitsTable
} from "../../../components/stock/unitPickers";
import { firstApiError } from "../../../utils/apiErrors";
import { navigateAfterDelay } from "../../../utils/navigation";

export function CreateIssuePage({ data }) {
  const today = todayLocal();
  const reservationId = new URLSearchParams(window.location.search).get("reservation") || "";
  const [reservation, setReservation] = useState(null);
  const [form, setForm] = useState({
    assignedToValue: "",
    reason: "",
    issueDate: today,
    expectedReturnDate: "",
    notes: ""
  });
  const partyLookups = usePartyLookups(data, { internalParties: true });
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

  // Assigning a reservation: pre-fill its employee and reserved units. The unit
  // list is fixed to the reservation lines (the whole reservation is assigned).
  useEffect(() => {
    if (!reservationId) return undefined;
    const controller = new AbortController();

    async function loadReservation() {
      const response = await fetch(data.api.reservationDetail.replace("{id}", reservationId), {
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Could not load the reservation.");
      const record = await response.json();
      if (record.status !== "active" || record.reserved_for_type !== "internal") {
        throw new Error("Only active reservations for an employee can be assigned.");
      }
      setReservation(record);
      setForm((current) => ({
        ...current,
        assignedToValue: record.reserved_for_internal ? String(record.reserved_for_internal) : current.assignedToValue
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
            status_label: item.product_unit_status_label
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

  async function saveIssue() {
    setSaving(true);
    try {
      if (!form.assignedToValue || !selectedUnits.length) {
        throw new Error("Assigned to and at least one available stock unit are required.");
      }

      const response = await fetch(data.api.issues, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          ...internalPartyPayload(form.assignedToValue, partyLookups.internalParties, {
            idKey: "assigned_to",
            nameKey: "assigned_to_name_input",
            kindKey: "assigned_to_kind_input"
          }),
          reason: form.reason,
          issue_date: form.issueDate || null,
          expected_return_date: form.expectedReturnDate || null,
          notes: form.notes,
          ...(reservation ? { from_reservation: reservation.id } : {}),
          unit_ids: selectedUnits.map((unit) => unit.id)
        })
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create assignment.");
      }

      const created = await response.json();
      showSuccess("Assignment created.");
      navigateAfterDelay(created.id ? `/operations/issues/${created.id}/` : data.routes.issueRecords);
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
              <h1 className="bim-page-title">Create Assignment</h1>
              <p className="bim-page-description">
                {reservation
                  ? `Assigning reservation ${reservation.reservation_number}. Its reserved units are assigned to the employee and the reservation is closed.`
                  : "Assign available stock to an employee. Add an expected return date only if it is coming back."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3 text-sm">
              <a href={reservation ? `/operations/reservations/${reservation.id}/` : "/operations/issues/"} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveIssue} type="button" className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="user-check" className="h-4 w-4" />
                Save Assignment
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="user-check" title="Assignment Information" subtitle="Operational handoff details for selected stock units.">
              <div className="grid gap-5">
                <Field label="Assignment Date">
                  <DateInput value={form.issueDate} onChange={(value) => updateField("issueDate", value)} />
                </Field>
                <Field label="Expected Return Date">
                  <DateInput
                    value={form.expectedReturnDate}
                    min={form.issueDate}
                    onChange={(value) => updateField("expectedReturnDate", value)}
                  />
                </Field>
                <InternalPartyPicker
                  label="Assigned To"
                  required
                  value={form.assignedToValue}
                  onChange={(value) => updateField("assignedToValue", value)}
                  parties={partyLookups.internalParties}
                  setParties={partyLookups.setInternalParties}
                />
                <Field label="Reason">
                  <TextInput value={form.reason} onChange={(value) => updateField("reason", value)} placeholder="Why this stock is being assigned" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection
              icon="box"
              title={reservationId ? "Reserved Units" : "Available Units"}
              subtitle={reservationId ? "Reserved units from this reservation." : "Only active available units can be assigned."}
            >
              <div hidden={Boolean(reservationId)}>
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
              </div>

              <SelectedUnitsTable
                units={selectedUnits}
                onRemove={reservationId ? undefined : removeUnit}
                emptyText="No units selected for assignment yet."
              />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Assignment Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Assignment Date" value={formatDate(form.issueDate)} />
              <DetailRow label="Expected Return Date" value={formatDate(form.expectedReturnDate)} />
              <DetailRow
                label="Assigned To"
                value={
                  (() => {
                    const selected = partyLookups.internalParties.find(
                      (party) => String(party.id) === String(form.assignedToValue)
                    );
                    return selected ? internalPartyLabel(selected) : "-";
                  })()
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
