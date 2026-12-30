import { useState } from "react";
import { Edit3, RotateCcw, X } from "../../../constants/icons";
import Icon from "../../../components/common/Icon";
import { Button, useToast } from "../../../components/ui";
import { workflowMeta } from "../../../constants/uiRegistry";
import { formatCount, formatDate } from "../../../utils/formatters";
import { RequestSupplierBlocks } from "../../../components/common/SupplierOrderBlocks";
import { DetailRow, Status, PanelHeader, SectionTitle } from "../../../components/common/display";
import { EntityLink } from "../../../components/common/links";
import { Shell } from "../../../components/layout/Shell";
import { useUpgradeResource } from "../../../hooks/useUpgradeResource";
import {
  CLIENT_REQUEST_OPEN_STAGES,
  CLIENT_REQUEST_STEP_BACK_STAGES,
  CLIENT_REQUEST_ATTENTION_LABELS,
  ORDERS_BOARD_PATH,
  sendClientRequest
} from "../../../utils/clientRequests";
import {
  receivingStatus,
  reservationStatusLabel,
  reservationStatusClass,
  deliveryStatusLabel,
  deliveryStatusClass
} from "../../../utils/recordStatus";
import { ClientRequestEditPanel } from "./clientRequestForm";
import {
  ClientRequestStageTrack,
  ClientRequestNextStep,
  ClientRequestReservePanel,
  ClientReservationsPanel,
  ClientRequestLinesTable,
  ClientRequestLinkedTable,
  ClientRequestTimeline,
  ClientRequestReasonPanel
} from "./clientRequestPanels";
import { ClientMarkers } from "../../../components/common/ClientMarkers";

export function ClientRequestDetailPage({ data }) {
  const requestId = (data.currentPath || window.location.pathname).match(/\/operations\/client-requests\/(\d+)\//)?.[1];
  const detailUrl = data.api.clientRequestDetail.replace("{id}", requestId);
  const [reloadKey, setReloadKey] = useState(0);
  const resource = useUpgradeResource(detailUrl, "Client request was not found.", reloadKey);
  // What is open under the header: "edit", "stepBack", "cancel" or a line id.
  const [panel, setPanel] = useState(null);
  const [busy, setBusy] = useState(false);
  const { showSuccess, showError } = useToast();
  const record = resource.value;

  async function act(action, body, successMessage, method = "POST") {
    setBusy(true);
    try {
      await sendClientRequest(
        data,
        action ? `${detailUrl}${action}/` : detailUrl,
        body,
        "Could not update the client request.",
        method
      );
      setPanel(null);
      showSuccess(successMessage);
      setReloadKey((current) => current + 1);
    } catch (actionError) {
      showError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  if (!record) {
    return (
      <Shell data={data}>
        <div className={`rounded-lg border p-6 ${resource.error ? "border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 text-[var(--tone-red-text)]" : "border-nexus-line bg-nexus-panel text-zinc-400"}`}>
          {resource.error || "Loading client request..."}
        </div>
      </Shell>
    );
  }

  const canEdit = Boolean(data.permissions?.canEditClientRequest);
  const isCancelled = record.status === "cancelled";
  const isOpen = CLIENT_REQUEST_OPEN_STAGES.includes(record.status);
  const canStepBack =
    Boolean(data.permissions?.canStepBackClientRequest) && CLIENT_REQUEST_STEP_BACK_STAGES.includes(record.status);
  const canReserve = Boolean(data.permissions?.canReserveForClientRequest) && isOpen;
  const reserveLine = record.lines.find((line) => line.id === panel);
  const activeReservations = (record.reservations || []).filter((reservation) => reservation.status === "active");
  const toggle = (name) => setPanel((current) => (current === name ? null : name));

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
            <a href={data.routes.clientRequests} className="inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
              Back to client requests
            </a>
            {isOpen ? (
              <a href={ORDERS_BOARD_PATH} className="inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
                Open on the Orders board
              </a>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="bim-page-title">{record.request_number}</h1>
            <Status status={record.status_label} statusClass={record.status} />
            {record.attention.map((name) => (
              <Status key={name} status={CLIENT_REQUEST_ATTENTION_LABELS[name]} statusClass="overdue" />
            ))}
          </div>
          <p className="bim-page-description">
            {record.client_name} <ClientMarkers id={record.client} />
            {record.reference ? `: ${record.reference}` : ""}
          </p>
        </div>
        {!isCancelled && (canEdit || canStepBack) ? (
          <div className="flex flex-wrap items-center gap-3">
            {canEdit ? (
              <Button type="button" variant="outline" onClick={() => toggle("edit")}>
                <Edit3 className="h-4 w-4" />
                Edit Details
              </Button>
            ) : null}
            {canStepBack ? (
              <Button type="button" variant="outline" onClick={() => toggle("stepBack")}>
                <RotateCcw className="h-4 w-4" />
                Step Back
              </Button>
            ) : null}
            {canEdit && isOpen ? (
              <Button type="button" variant="secondary" onClick={() => toggle("cancel")}>
                <X className="h-4 w-4" />
                Cancel Request
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      <div className="space-y-5">
        {panel === "edit" ? (
          <ClientRequestEditPanel
            data={data}
            record={record}
            busy={busy}
            onCancel={() => setPanel(null)}
            onSave={(payload) => act("", payload, "Request updated.", "PATCH")}
          />
        ) : null}
        {panel === "stepBack" && canStepBack ? (
          <ClientRequestReasonPanel
            title="Step back one stage"
            description="The current stage is undone and what it recorded is cleared. The reason is logged."
            label="Reason"
            confirmLabel="Step Back"
            busy={busy}
            onClose={() => setPanel(null)}
            onConfirm={(reason) => act("step-back", { reason }, "Request stepped back.")}
          />
        ) : null}
        {panel === "cancel" && isOpen ? (
          <ClientRequestReasonPanel
            title="Cancel this request"
            description={
              activeReservations.length
                ? `This releases ${activeReservations.map((reservation) => reservation.reservation_number).join(", ")}: the units go back to available stock.`
                : "The request is kept, marked as cancelled."
            }
            label="Cancellation reason"
            confirmLabel="Confirm Cancel"
            busy={busy}
            onClose={() => setPanel(null)}
            onConfirm={(cancel_reason) => act("cancel", { cancel_reason }, "Request cancelled.")}
          />
        ) : null}

        <ClientRequestStageTrack record={record} />

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-5">
            <ClientRequestLinesTable lines={record.lines} canReserve={canReserve} onReserve={setPanel} />
            {canReserve && record.client_reservations?.length ? (
              <ClientReservationsPanel
                reservations={record.client_reservations}
                busy={busy}
                onUse={(reservation) => act("use-reservation", { reservation }, "Reservation added to this request.")}
              />
            ) : null}
            {reserveLine && canReserve ? (
              <ClientRequestReservePanel
                key={reserveLine.id}
                data={data}
                line={reserveLine}
                busy={busy}
                onCancel={() => setPanel(null)}
                onReserve={(payload) => act("reserve", payload, "Units reserved for the client.")}
              />
            ) : null}

            <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
              <SectionTitle title="Request Details" />
              <dl className="mt-4 divide-y divide-nexus-line">
                <DetailRow label="Request Date" value={formatDate(record.request_date)} />
                <DetailRow label="Client" strong value={<EntityLink href={`/clients/${record.client}/`}>{record.client_name}</EntityLink>} />
                <DetailRow label="Number" value={record.quotation_number || "-"} />
                <DetailRow label="Reference" value={record.reference || "-"} />
                <DetailRow label="Notes" value={record.notes || "-"} />
                {isCancelled ? <DetailRow label="Cancelled" value={formatDate(record.cancelled_at)} /> : null}
                {isCancelled ? <DetailRow label="Cancel Reason" value={record.cancel_reason || "-"} /> : null}
              </dl>
            </section>

            {record.status === "ordered" && record.suppliers?.length ? (
              <section className="rounded-panel border border-nexus-line bg-nexus-panel p-5">
                <RequestSupplierBlocks data={data} record={record} />
              </section>
            ) : null}

            <ClientRequestLinkedTable
              title="Reservations"
              rows={record.reservations}
              numberKey="reservation_number"
              path="/operations/reservations/"
              statusFor={(row) => ({ status: reservationStatusLabel(row), statusClass: reservationStatusClass(row) })}
              emptyText="Nothing reserved for this request yet."
              action={
                data.permissions?.canCreateDelivery
                  ? (row) =>
                      row.status === "active" ? (
                        <Button as="a" href={`/operations/deliveries/new/?reservation=${row.id}`} variant="outline" className="whitespace-nowrap">
                          <Icon name={workflowMeta.create_delivery.icon} className="h-4 w-4" />
                          Create Delivery
                        </Button>
                      ) : null
                  : null
              }
            />
            <ClientRequestLinkedTable
              title="Receivings"
              rows={record.receivings}
              numberKey="receiving_number"
              path="/operations/receiving/"
              statusFor={(row) => receivingStatus({ status: row.status, isactive: true })}
              emptyText="Nothing received for this request."
            />
            <ClientRequestLinkedTable
              title="Deliveries"
              rows={record.deliveries}
              numberKey="delivery_number"
              path="/operations/deliveries/"
              statusFor={(row) => ({ status: deliveryStatusLabel(row), statusClass: deliveryStatusClass(row) })}
              emptyText="Nothing delivered yet."
            />
          </div>

          {/* The next step comes first when the columns stack on narrow screens. */}
          <aside className="order-first space-y-4 xl:order-none">
            <ClientRequestNextStep
              data={data}
              record={record}
              busy={busy}
              onAdvance={(payload) => act("advance", payload, "Request moved to the next stage.")}
            />
            <section className="rounded-panel border border-nexus-line bg-nexus-panel">
              <PanelHeader title="Request Summary" />
              <dl className="divide-y divide-nexus-line p-4">
                <DetailRow label="Reference" value={record.request_number} />
                <DetailRow label="Units Requested" value={formatCount(record.total_quantity)} strong />
                <DetailRow label="Added By" value={record.created_by_name || "-"} />
                <DetailRow label="Added On" value={formatDate(record.crdate)} />
              </dl>
            </section>
          </aside>
        </div>
      </div>
      <ClientRequestTimeline data={data} id={requestId} refreshKey={reloadKey} />
    </Shell>
  );
}
