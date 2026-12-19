import { useEffect, useState } from "react";
import { Save } from "../../constants/icons";
import { Button, useToast } from "../../components/ui";
import { ClientRequestSection } from "../../components/client-requests/ClientRequestTable";
import { ClientMarkers } from "../../components/common/ClientMarkers";
import { RecordHistory } from "../../components/common/RecordHistory";
import { FormSection, Field, TextInput, SavingOverlay } from "../../components/common/forms";
import { Shell } from "../../components/layout/Shell";
import { ClientUpgradeSection } from "../../components/upgrades/UpgradeTable";
import { firstApiError } from "../../utils/apiErrors";
import { navigateAfterDelay } from "../../utils/navigation";
import { CLIENT_MARKERS } from "../../utils/clientMarkers";
import { ClientRecordSections } from "./ClientRecordSections";
import { MASTER_DATA_CONFIG } from "./masterDataConfig";

export function MasterDataDetailPage({ data, type, isNew = false }) {
  const config = MASTER_DATA_CONFIG[type];
  const recordId = isNew ? "" : (data.currentPath || window.location.pathname).match(new RegExp(`${config.path}(\\d+)/`))?.[1];
  const canSave = Boolean(data.permissions?.[isNew ? config.createPermission : config.editPermission]);
  const isClients = type === "clients";
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState({
    name: "",
    ...(isClients ? { client_code: "", group: "", is_silverlight: false, is_closed: false, is_blacklisted: false } : {}),
    contact_person: "",
    phone: "",
    email: "",
    notes: "",
    isactive: true
  });
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();

  useEffect(() => {
    if (isNew || !recordId) return undefined;
    const controller = new AbortController();

    async function loadRecord() {
      setLoading(true);
      setLoadError("");
      try {
        const response = await fetch(`${data.api[config.apiKey]}${recordId}/`, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`${config.singular} was not found.`);
        }
        const record = await response.json();
        setSaved(record);
        setForm({
          name: record.name || "",
          ...(isClients
            ? {
                client_code: record.client_code || "",
                group: record.group || "",
                is_silverlight: Boolean(record.is_silverlight),
                is_closed: Boolean(record.is_closed),
                is_blacklisted: Boolean(record.is_blacklisted)
              }
            : {}),
          contact_person: record.contact_person || "",
          phone: record.phone || "",
          email: record.email || "",
          notes: record.notes || "",
          isactive: record.isactive !== false
        });
      } catch (loadFailure) {
        if (loadFailure.name !== "AbortError") {
          setLoadError(loadFailure.message);
        }
      } finally {
        setLoading(false);
      }
    }

    loadRecord();
    return () => controller.abort();
  }, [config.apiKey, config.singular, data.api, isClients, isNew, recordId]);

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function saveRecord() {
    if (!canSave) return;
    setSaving(true);
    try {
      if (!form.name.trim()) {
        throw new Error(`${config.singular} name is required.`);
      }
      const endpoint = isNew ? data.api[config.apiKey] : `${data.api[config.apiKey]}${recordId}/`;
      const response = await fetch(endpoint, {
        method: isNew ? "POST" : "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": data.csrfToken
        },
        body: JSON.stringify(form)
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || `Could not save ${config.singular.toLowerCase()}.`);
      }
      const saved = await response.json();
      showSuccess(`${config.singular} saved.`);
      navigateAfterDelay(`${config.path}${saved.id}/`);
      // saving intentionally stays true here -- SavingOverlay keeps the whole
      // page (Save button, Cancel link, sidebar nav) locked until the
      // navigateAfterDelay redirect above actually fires. Only reset it on
      // the error path below, where there's no navigation to wait for.
    } catch (saveError) {
      showError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <Shell data={data}>
      <SavingOverlay active={saving} />
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes[config.routeKey]} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to {config.title}
          </a>
          <h1 className="bim-page-title">{isNew ? `Add ${config.singular}` : config.singular}</h1>
          {isClients && saved ? (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
              {saved.name}
              {saved.group ? <span className="font-normal text-zinc-400">Group: {saved.group}</span> : null}
              <ClientMarkers client={saved} />
            </p>
          ) : null}
          <p className="bim-page-description">{config.description}</p>
        </div>
        {canSave ? (
          <Button type="button" variant="primary" loading={saving} onClick={saveRecord}>
            <Save className="h-4 w-4" />
            Save {config.singular}
          </Button>
        ) : null}
      </header>

      {loadError ? (
        <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
          {loadError}
        </div>
      ) : null}
      {!canSave ? (
        <div className="mb-4 rounded-panel border border-nexus-line bg-nexus-panel2 px-4 py-3 text-sm font-semibold text-zinc-300">
          You can view this {config.singular.toLowerCase()}, but your role cannot {isNew ? "create" : "edit"} {config.title.toLowerCase()}.
        </div>
      ) : null}

      {loading ? (
        <section className="rounded-panel border border-nexus-line bg-nexus-panel p-6 text-sm text-zinc-500">
          Loading {config.singular.toLowerCase()}...
        </section>
      ) : (
        <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
          <FormSection icon={config.icon} title={`${config.singular} Information`} subtitle="Operational master data only. No accounting or CRM behavior is created here.">
            <div className="grid gap-5 md:grid-cols-2">
              <Field label={`${config.singular} Name`} required>
                <TextInput disabled={!canSave} value={form.name} onChange={(value) => updateField("name", value)} placeholder={`${config.singular} name`} />
              </Field>
              {isClients ? (
                <Field label="Client ID">
                  <TextInput disabled={!canSave} value={form.client_code} onChange={(value) => updateField("client_code", value)} placeholder="Optional, unique" />
                </Field>
              ) : null}
              {isClients ? (
                <Field label="Group">
                  <TextInput disabled={!canSave} value={form.group} onChange={(value) => updateField("group", value)} placeholder="Company or chain (optional)" />
                </Field>
              ) : null}
              <Field label="Contact Person">
                <TextInput disabled={!canSave} value={form.contact_person} onChange={(value) => updateField("contact_person", value)} placeholder="Contact name" />
              </Field>
              <Field label="Phone">
                <TextInput disabled={!canSave} value={form.phone} onChange={(value) => updateField("phone", value)} placeholder="Phone number" />
              </Field>
              <Field label="Email">
                <TextInput disabled={!canSave} type="email" value={form.email} onChange={(value) => updateField("email", value)} placeholder="Email address" />
              </Field>
            </div>
            <div className="mt-5">
              <Field label="Notes">
                <TextInput disabled={!canSave} value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Internal notes" />
              </Field>
            </div>
            <label className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-zinc-300">
              <input
                type="checkbox"
                disabled={!canSave}
                checked={form.isactive}
                onChange={(event) => updateField("isactive", event.target.checked)}
                className="h-4 w-4 rounded border-nexus-line bg-nexus-page"
              />
              Active
            </label>
            {isClients ? (
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                {CLIENT_MARKERS.map((marker) => (
                  <label key={marker.field} className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-300">
                    <input
                      type="checkbox"
                      disabled={!canSave}
                      checked={form[marker.field]}
                      onChange={(event) => updateField(marker.field, event.target.checked)}
                      className="h-4 w-4 rounded border-nexus-line bg-nexus-page"
                    />
                    {marker.label}
                  </label>
                ))}
              </div>
            ) : null}
          </FormSection>
        </section>
      )}
      {type === "clients" && recordId && !loadError && data.permissions?.canViewClientRequest ? (
        <ClientRequestSection data={data} clientId={recordId} />
      ) : null}
      {type === "clients" && recordId && !loadError && data.permissions?.canViewClientUpgrade ? (
        <ClientUpgradeSection data={data} clientId={recordId} />
      ) : null}
      {isClients && recordId && !loadError ? <ClientRecordSections data={data} clientId={recordId} /> : null}
      {isClients && recordId && !loadError ? <RecordHistory data={data} type="client" id={recordId} /> : null}
    </Shell>
  );
}
