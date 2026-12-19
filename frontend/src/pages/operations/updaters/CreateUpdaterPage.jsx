import { useState } from "react";
import { Save, X } from "../../../constants/icons";
import { Button, DateInput, useToast } from "../../../components/ui";
import { formatDate } from "../../../utils/formatters";
import { DetailRow } from "../../../components/common/display";
import { FormSection, Field, TextInput, SavingOverlay } from "../../../components/common/forms";
import { Shell } from "../../../components/layout/Shell";
import { firstApiError } from "../../../utils/apiErrors";
import { navigateAfterDelay } from "../../../utils/navigation";

export function updaterPayload(form) {
  return {
    release_date: form.releaseDate || null,
    number: form.number.trim(),
    notes: form.notes
  };
}

// Release date, updater number, (active), notes -- the form, the edit panel and
// the summary share this order (convention 7).
export function UpdaterFormFields({ form, onField, showActive = false }) {
  return (
    <>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Release Date (optional)">
          <DateInput value={form.releaseDate} onChange={(value) => onField("releaseDate", value)} />
        </Field>
        <Field label="Updater Number" required>
          <TextInput value={form.number} onChange={(value) => onField("number", value)} placeholder="e.g. 742" />
        </Field>
      </div>
      {showActive ? (
        <label className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-zinc-300">
          <input
            type="checkbox"
            checked={form.isactive}
            onChange={(event) => onField("isactive", event.target.checked)}
            className="h-4 w-4 rounded border-nexus-line bg-nexus-page"
          />
          Active (can be chosen and rolled out)
        </label>
      ) : null}
      <div className="mt-5">
        <Field label="Notes">
          <TextInput value={form.notes} onChange={(value) => onField("notes", value)} placeholder="What this updater changes" />
        </Field>
      </div>
    </>
  );
}

export function CreateUpdaterPage({ data }) {
  const [form, setForm] = useState({ releaseDate: "", number: "", notes: "" });
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveUpdater() {
    setSaving(true);
    try {
      if (!form.number.trim()) throw new Error("Enter the updater number.");
      const response = await fetch(data.api.updaters, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify(updaterPayload(form))
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save the updater.");
      }
      const saved = await response.json();
      showSuccess("Updater saved.");
      navigateAfterDelay(`/operations/updaters/${saved.id}/`);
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
              <h1 className="bim-page-title">Add Updater</h1>
              <p className="bim-page-description">Add a version that clients can be upgraded to.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button as="a" href={data.routes.updaters} variant="secondary">
                <X className="h-4 w-4" />
                Cancel
              </Button>
              <Button type="button" variant="primary" disabled={saving} onClick={saveUpdater}>
                <Save className="h-4 w-4" />
                Save Updater
              </Button>
            </div>
          </header>

          <FormSection icon="layers" title="Updater Information" subtitle="The number must be new to the catalogue.">
            <UpdaterFormFields form={form} onField={updateField} />
          </FormSection>
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <div className="border-b border-nexus-line px-4 py-4">
              <h2 className="bim-section-title">Updater Summary</h2>
            </div>
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Release Date" value={form.releaseDate ? formatDate(form.releaseDate) : "-"} />
              <DetailRow label="Updater Number" value={form.number || "-"} strong />
              <DetailRow label="Notes" value={form.notes || "-"} />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}
