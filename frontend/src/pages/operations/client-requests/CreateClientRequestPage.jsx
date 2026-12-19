import { useState } from "react";
import { Save, X } from "../../../constants/icons";
import { Button, DateInput, useToast } from "../../../components/ui";
import { formatDate, todayLocal } from "../../../utils/formatters";
import { DetailRow, PanelHeader } from "../../../components/common/display";
import { FormSection, Field, TextInput, SelectInput, SavingOverlay } from "../../../components/common/forms";
import { Shell } from "../../../components/layout/Shell";
import { usePartyLookups, pendingNamedPartyCreator } from "../../../components/party/partyPickers";
import { clientRequestHref, sendClientRequest } from "../../../utils/clientRequests";
import { navigateAfterDelay } from "../../../utils/navigation";
import { clientUpgradeClientPayload } from "../../../utils/upgrades";
import {
  useClientRequestHandlers,
  useProductCatalogue,
  clientRequestLinePayload,
  ClientRequestLinesEditor
} from "./clientRequestForm";
import { ClientMarkers } from "../../../components/common/ClientMarkers";
import { ClientPicker } from "../../../components/party/ClientPicker";

export function CreateClientRequestPage({ data }) {
  const [form, setForm] = useState(() => ({
    requestDate: todayLocal(),
    client: new URLSearchParams(window.location.search).get("client") || "",
    quotationNumber: "",
    reference: "",
    handledBy: "",
    notes: ""
  }));
  const partyLookups = usePartyLookups(data, { clients: true });
  const handlerOptions = useClientRequestHandlers(data, null);
  const catalogue = useProductCatalogue(data);
  const [lines, setLines] = useState([]);
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();
  const clientName = partyLookups.clients.find((client) => String(client.id) === String(form.client))?.name;
  const totalUnits = lines.reduce((total, line) => total + Math.max(Number(line.quantity) || 0, 0), 0);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveRequest() {
    setSaving(true);
    try {
      if (!form.requestDate) throw new Error("Request Date is required.");
      if (!clientName) throw new Error("Choose the client.");
      const created = await sendClientRequest(
        data,
        data.api.clientRequests,
        {
          request_date: form.requestDate,
          ...clientUpgradeClientPayload(form.client, partyLookups.clients),
          quotation_number: form.quotationNumber,
          reference: form.reference,
          handled_by: form.handledBy ? Number(form.handledBy) : null,
          notes: form.notes,
          line_inputs: clientRequestLinePayload(lines)
        },
        "Could not create the client request."
      );
      showSuccess(`Request ${created.request_number} created.`);
      navigateAfterDelay(clientRequestHref(created.id));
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
              <h1 className="bim-page-title">New Client Request</h1>
              <p className="bim-page-description">Start tracking what a client asked for. Stock is checked here, reserved on the next screen.</p>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href={data.routes.clientRequests} className="inline-flex h-9 items-center gap-2 rounded-md px-3 font-semibold text-zinc-200 hover:bg-nexus-panel">
                <X className="h-4 w-4" />
                Cancel
              </a>
              <Button type="button" variant="primary" disabled={saving} onClick={saveRequest}>
                <Save className="h-4 w-4" />
                Save Request
              </Button>
            </div>
          </header>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <FormSection icon="clipboard" title="Request Information" subtitle="Who asked, when, and who is following it up.">
              <div className="grid gap-5">
                <Field label="Request Date" required>
                  <DateInput value={form.requestDate} onChange={(value) => updateField("requestDate", value)} />
                </Field>
                <ClientPicker
                  warnBlacklisted
                  value={form.client}
                  onChange={(value) => updateField("client", value)}
                  options={partyLookups.clients}
                  onCreate={pendingNamedPartyCreator(partyLookups.clients, partyLookups.setClients)}
                />
                <Field label="Quotation #">
                  <TextInput value={form.quotationNumber} onChange={(value) => updateField("quotationNumber", value)} placeholder="Our quotation's number" />
                </Field>
                <Field label="Reference">
                  <TextInput value={form.reference} onChange={(value) => updateField("reference", value)} placeholder="For example the email subject" />
                </Field>
                <Field label="Handled By">
                  <SelectInput value={form.handledBy} onChange={(value) => updateField("handledBy", value)} options={handlerOptions} placeholder="Nobody yet" />
                </Field>
                <Field label="Notes">
                  <TextInput value={form.notes} onChange={(value) => updateField("notes", value)} placeholder="Anything worth remembering" />
                </Field>
              </div>
            </FormSection>

            <FormSection icon="box" title="Products" subtitle="What was asked for, with what is available now.">
              <ClientRequestLinesEditor data={data} catalogue={catalogue} lines={lines} onChange={setLines} />
            </FormSection>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-panel border border-nexus-line bg-nexus-panel">
            <PanelHeader title="Request Summary" />
            <dl className="divide-y divide-nexus-line p-4">
              <DetailRow label="Request Date" value={form.requestDate ? formatDate(form.requestDate) : "-"} />
              <DetailRow label="Client" value={<>{clientName || "-"} <ClientMarkers id={form.client} /></>} strong />
              <DetailRow label="Quotation #" value={form.quotationNumber || "-"} />
              <DetailRow label="Reference" value={form.reference || "-"} />
              <DetailRow label="Handled By" value={handlerOptions.find(([id]) => id === form.handledBy)?.[1] || "-"} />
              <DetailRow label="Notes" value={form.notes || "-"} />
              <DetailRow label="Products" value={lines.length} strong />
              <DetailRow label="Total Units" value={totalUnits} strong />
            </dl>
          </section>
        </aside>
      </div>
    </Shell>
  );
}
