import { useEffect, useRef, useState } from "react";
import { Plus, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { DateInput, SearchBar, useToast } from "../../../components/ui";
import { formatDate, todayLocal } from "../../../utils/formatters";
import { SearchableCreatableSelect } from "../../../components/common/SearchableCreatableSelect";
import { DetailRow, PanelHeader } from "../../../components/common/display";
import { FormSection, Field, TextInput, SelectInput, SavingOverlay } from "../../../components/common/forms";
import { Shell } from "../../../components/layout/Shell";
import {
  usePartyLookups,
  supplierPayload,
  pendingNamedPartyCreator
} from "../../../components/party/partyPickers";
import {
  findUnitBySerial,
  buildUnitPickerRows,
  UnitPickerResults,
  SelectedUnitsTable
} from "../../../components/stock/unitPickers";
import { firstApiError } from "../../../utils/apiErrors";
import { navigateAfterDelay } from "../../../utils/navigation";
import { clientReturnResolutionLabel } from "../../../utils/recordStatus";
import { ClientMarkers } from "../../../components/common/ClientMarkers";

export function CreateClientReturnPage({ data }) {
  const today = todayLocal();
  const deliveryId = new URLSearchParams(window.location.search).get("delivery") || "";
  const [form, setForm] = useState({
    receivedFrom: "",
    returnDate: today,
    reason: "",
    resolution: "available",
    repairVendor: "",
    notes: ""
  });
  const [units, setUnits] = useState([]);
  // Generic (no-serial) sold units, one group per product and client; each
  // group lists its unit ids oldest delivery first.
  const [genericGroups, setGenericGroups] = useState([]);
  const [query, setQuery] = useState("");
  const partyLookups = usePartyLookups(data, { suppliers: true });
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        if (deliveryId) params.set("delivery", deliveryId);
        const [response, groupsResponse] = await Promise.all([
          fetch(`${data.api.clientReturns}returnable-units/?${params.toString()}`, { signal: controller.signal }),
          fetch(`${data.api.clientReturns}returnable-generic-groups/?${params.toString()}`, { signal: controller.signal })
        ]);
        setUnits(response.ok ? await response.json() : []);
        setGenericGroups(groupsResponse.ok ? await groupsResponse.json() : []);
        setLoadError("");
      } catch (loadFailure) {
        if (loadFailure.name !== "AbortError") {
          setLoadError("Could not load sold stock units.");
        }
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [data.api.clientReturns, query, deliveryId]);

  // The client is never chosen: it is the client of the selected units' latest
  // delivery. Once the first unit is picked, only that client's units are offered.
  const returnClient = selectedUnits[0]?.client || null;
  const selectedIds = new Set(selectedUnits.map((unit) => unit.id));
  const realRows = buildUnitPickerRows(
    units.filter((unit) => !returnClient || unit.blocked_reason || unit.client?.id === returnClient.id),
    selectedIds,
    "",
    { requireQuery: false, groupGeneric: false }
  );
  // A group's units are already filtered to what a return accepts; the quantity
  // picked takes the oldest deliveries first (rank = server order).
  const genericRows = buildUnitPickerRows(
    genericGroups
      .filter((group) => !returnClient || group.client.id === returnClient.id)
      .flatMap((group) =>
        group.unit_ids.map((id, rank) => ({
          id,
          rank,
          product: group.product,
          product_name: group.product_name,
          product_sku: group.product_sku,
          serial_number: "",
          serial_is_generated: true,
          status: "sold",
          status_label: "Sold",
          client: group.client,
          countLabel: "returnable"
        }))
      ),
    selectedIds,
    "",
    { requireQuery: false }
  );
  const pickerRows = [...realRows, ...genericRows];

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

  // Sold units are not preloaded: a scanned serial is searched on the server, and
  // once its results arrive an exact serial match is added straight away.
  const pendingScan = useRef("");
  useEffect(() => {
    const code = pendingScan.current;
    if (!code || query !== code) return;
    pendingScan.current = "";
    const match = findUnitBySerial(
      units.filter((unit) => !returnClient || unit.client?.id === returnClient.id),
      code
    );
    if (!match) return;
    if (selectedIds.has(match.id)) {
      showError(`${match.serial_number} is already added.`);
    } else {
      addUnit(match);
      showSuccess(`Added ${match.serial_number}.`);
    }
  }, [units]);

  function handleScan(code) {
    pendingScan.current = code;
    setQuery(code);
  }

  function removeUnit(unitId) {
    setSelectedUnits((current) => current.filter((unit) => unit.id !== unitId));
  }

  async function saveClientReturn() {
    setSaving(true);
    try {
      if (!selectedUnits.length) {
        throw new Error("Select at least one sold stock unit.");
      }
      if (form.resolution === "repair" && !form.repairVendor) {
        throw new Error("Choose the supplier for units going to repair.");
      }

      const payload = {
        received_from: form.receivedFrom,
        return_date: form.returnDate || null,
        reason: form.reason,
        resolution: form.resolution,
        ...(form.resolution === "repair"
          ? supplierPayload(form.repairVendor, partyLookups.suppliers, "repair_vendor", "repair_vendor_name_input")
          : {}),
        notes: form.notes,
        unit_ids: selectedUnits.map((unit) => unit.id)
      };
      if (deliveryId) {
        payload.delivery = Number(deliveryId);
      }

      const response = await fetch(data.api.clientReturns, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not create client return.");
      }

      const created = await response.json();
      showSuccess("Client return created.");
      navigateAfterDelay(created.id ? `/operations/client-returns/${created.id}/` : data.routes.clientReturnRecords);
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
              <h1 className="bim-page-title">Create Client Return</h1>
              <p className="bim-page-description">
                Record sold stock returned by a client. This is not a delivery cancellation and not a financial refund or credit.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href="/operations/client-returns/" className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <button disabled={saving} onClick={saveClientReturn} type="button" className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-nexus-orange px-4 font-semibold text-black">
                <Icon name="reset" className="h-4 w-4" />
                Save Client Return
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="reset" title="Client Return Information" subtitle="Original delivery remains completed; this creates a separate operational return record.">
              <div className="grid gap-5">
                <Field label="Return Date">
                  <DateInput value={form.returnDate} onChange={(value) => updateField("returnDate", value)} />
                </Field>
                <Field label="Client">
                  <div className="flex h-10 items-center rounded-md border border-nexus-line bg-nexus-panel2 px-3 text-sm text-zinc-300">
                    {returnClient ? returnClient.name : "Taken from the selected units' latest delivery"}
                  </div>
                </Field>
                <Field label="Received From">
                  <TextInput value={form.receivedFrom} onChange={(value) => updateField("receivedFrom", value)} placeholder="Person who returned the unit" />
                </Field>
                <Field label="Resolution" required>
                  <SelectInput
                    value={form.resolution}
                    onChange={(value) => {
                      updateField("resolution", value);
                      if (value !== "repair") updateField("repairVendor", "");
                    }}
                    options={[
                      ["available", "Return to available"],
                      ["repair", "Send to repair"]
                    ]}
                  />
                </Field>
                {form.resolution === "repair" ? (
                  <SearchableCreatableSelect
                    label="Supplier"
                    required
                    value={form.repairVendor}
                    onChange={(value) => updateField("repairVendor", value)}
                    options={partyLookups.suppliers}
                    onCreate={pendingNamedPartyCreator(partyLookups.suppliers, partyLookups.setSuppliers)}
                    placeholder="Search or create supplier..."
                    helperText="All units in this return are sent to this supplier. Split into separate returns for different suppliers."
                  />
                ) : null}
                <Field label="Reason">
                  <TextInput value={form.reason} onChange={(value) => updateField("reason", value)} placeholder="Reason for the return" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Operational notes" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Sold Units" subtitle="Only Sold units can be returned. All units in one return must come from the same client.">
              <SearchBar
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onScan={handleScan}
                placeholder="Search by serial number, product, or SKU..."
              />
              {returnClient ? (
                <p className="mt-2 text-xs text-zinc-500">Only units delivered to {returnClient.name} are offered.</p>
              ) : null}
              <UnitPickerResults
                rows={pickerRows}
                className="mt-2 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel"
                onAddGeneric={addUnits}
                renderUnit={(unit) => (
                    <button
                      key={unit.id}
                      onClick={() => addUnit(unit)}
                      disabled={Boolean(unit.blocked_reason)}
                      type="button"
                      className="flex w-full items-center justify-between border-b border-nexus-line px-4 py-3 text-left last:border-b-0 hover:bg-nexus-panel2 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">{unit.product_name}</span>
                        <span className="font-mono text-xs text-[var(--bim-orange-text)]">{unit.serial_number}</span>
                        <span className="mt-1 block text-xs text-zinc-500">
                          {unit.blocked_reason || <>{unit.client?.name || ""} <ClientMarkers id={unit.client?.id} /> - {unit.delivery_number}</>}
                        </span>
                      </span>
                      <Plus className="h-4 w-4 text-zinc-500" />
                    </button>
                )}
              />

              <SelectedUnitsTable units={selectedUnits} onRemove={removeUnit} emptyText="No sold units selected for client return yet." />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Return Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Return Date" value={formatDate(form.returnDate)} />
              <DetailRow label="Client" value={returnClient?.name || "-"} />
              <DetailRow label="Resolution" value={clientReturnResolutionLabel(form.resolution)} />
              {form.resolution === "repair" ? (
                <DetailRow
                  label="Supplier"
                  value={partyLookups.suppliers.find((supplier) => String(supplier.id) === String(form.repairVendor))?.name || "-"}
                />
              ) : null}
              <DetailRow label="Selected Units" value={selectedUnits.length} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}
