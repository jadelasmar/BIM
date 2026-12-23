import { useEffect, useState } from "react";
import { Save, X } from "../../constants/icons";
import { DateInput, ScanButton, useToast } from "../../components/ui";
import { RecordHistory } from "../../components/common/RecordHistory";
import { Field, TextInput, SelectInput } from "../../components/common/forms";
import { usePartyLookups } from "../../components/party/partyPickers";
import { firstApiError } from "../../utils/apiErrors";

// Corrects one stock unit's own details -- typically its real serial number in
// place of an auto-generated one. The status is not editable here: it only
// changes through the workflows. Every change shows in the unit's Edit History.
export function EditUnitModal({ data, unit, onClose, onSaved }) {
  const [form, setForm] = useState({
    serialNumber: unit.serial_number || "",
    purchaseDate: unit.purchase_date || "",
    supplier: unit.supplier ? String(unit.supplier) : "",
    cost: unit.cost ?? "0.00",
    notes: unit.notes || ""
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { suppliers } = usePartyLookups(data, { suppliers: true });
  const { showSuccess } = useToast();

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape" && !saving) onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveUnit() {
    setSaving(true);
    setError("");
    try {
      if (!form.serialNumber.trim()) {
        throw new Error("Serial number is required.");
      }
      const response = await fetch(`${data.api.productUnitDetail.replace("{id}", unit.id)}details/`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify({
          serial_number: form.serialNumber.trim(),
          purchase_date: form.purchaseDate || null,
          supplier: form.supplier || null,
          cost: form.cost || "0.00",
          notes: form.notes
        })
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not update the stock unit.");
      }
      const updated = await response.json();
      showSuccess(`Stock unit ${updated.serial_number} updated.`);
      onSaved(updated);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  const supplierOptions = suppliers.map((supplier) => [String(supplier.id), supplier.name]);
  if (unit.supplier && !supplierOptions.some(([id]) => id === String(unit.supplier))) {
    supplierOptions.push([String(unit.supplier), unit.supplier_name || "Current supplier"]);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit stock unit"
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm sm:p-6"
    >
      <div className="my-4 w-full max-w-xl rounded-panel border border-nexus-line bg-nexus-panel shadow-2xl sm:my-8">
        <div className="flex items-start justify-between gap-4 border-b border-nexus-line px-5 py-4">
          <div>
            <h2 className="bim-section-title">Edit Stock Unit</h2>
            <p className="mt-1 text-sm text-zinc-400">
              {unit.product_name} <span className="mx-1">•</span> {unit.status_label || unit.status}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="text-zinc-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid gap-5 p-5">
          {error ? (
            <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {error}
            </div>
          ) : null}
          <Field label="Serial Number" required>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <TextInput value={form.serialNumber} onChange={(value) => updateField("serialNumber", value)} placeholder="Serial number on the unit" />
              </div>
              <ScanButton
                title="Scan Serial Number"
                label="Scan serial number"
                onScan={(code) => updateField("serialNumber", code)}
                className="h-10 w-10 rounded-md border border-nexus-line"
              />
            </div>
          </Field>
          <Field label="Purchase Date">
            <DateInput value={form.purchaseDate} onChange={(value) => updateField("purchaseDate", value)} />
          </Field>
          <Field label="Supplier">
            <SelectInput value={form.supplier} onChange={(value) => updateField("supplier", value)} options={supplierOptions} placeholder="No supplier" />
          </Field>
          <Field label="Cost">
            <TextInput value={form.cost} onChange={(value) => updateField("cost", value)} placeholder="0.00" />
          </Field>
          <Field label="Notes">
            <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Notes about this unit" />
          </Field>
          <p className="text-xs text-zinc-500">The status changes only through Delivery, Reservation, Repair and the other operations.</p>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} disabled={saving} className="inline-flex h-9 items-center gap-2 rounded-md px-3 text-sm font-semibold text-zinc-200 hover:bg-nexus-panel2">
              Cancel
            </button>
            <button type="button" onClick={saveUnit} disabled={saving} className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md bg-nexus-orange px-4 text-sm font-semibold text-black">
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : "Save Unit"}
            </button>
          </div>
          <RecordHistory data={data} type="product_unit" id={unit.id} />
        </div>
      </div>
    </div>
  );
}
