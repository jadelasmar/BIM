import { Plus } from "../../constants/icons";
import { Button, EmptyState } from "../ui";
import { formatCount, formatDate } from "../../utils/formatters";
import { useUpgradeResource } from "../../hooks/useUpgradeResource";
import {
  CLIENT_REQUEST_ATTENTION_LABELS,
  clientRequestHref,
  clientRequestStanding
} from "../../utils/clientRequests";
import { TableMessage, Status } from "../common/display";
import { productHref, EntityLink, RecordNumberLink, ClickableRow } from "../common/links";

export function ClientRequestTable({ records, groups, showClient = true, loading = false, error = "", empty }) {
  const columns = showClient ? 6 : 5;
  const rowGroups = groups || [{ key: "rows", label: "", rows: records || [] }];
  const hasRows = rowGroups.some((group) => group.rows.length);

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-zinc-800/80 text-zinc-400">
          <tr>
            <th className="px-4 py-3 font-medium">Request</th>
            {showClient ? <th className="px-4 py-3 font-medium">Client</th> : null}
            <th className="px-4 py-3 font-medium">Reference</th>
            <th className="px-4 py-3 font-medium">Products</th>
            <th className="px-4 py-3 font-medium">Where It Stands</th>
            <th className="px-4 py-3 font-medium">Handled By</th>
          </tr>
        </thead>
        {loading || error || !hasRows ? (
          <tbody>
            {loading ? (
              <TableMessage message="Loading client requests..." />
            ) : error ? (
              <TableMessage message={error} />
            ) : (
              <tr>
                <td colSpan={columns}>
                  <EmptyState className="border-t border-nexus-line" {...empty} />
                </td>
              </tr>
            )}
          </tbody>
        ) : (
          rowGroups.map((group) => (
            <tbody key={group.key}>
              {group.label ? (
                <tr className="border-t border-nexus-line bg-nexus-panel2">
                  <th scope="colgroup" colSpan={columns} className="px-4 py-2 text-left text-sm font-semibold text-white">
                    {group.label} ({formatCount(group.rows.length)})
                  </th>
                </tr>
              ) : null}
              {group.rows.map((record) => {
                const href = clientRequestHref(record.id);
                return (
                  <ClickableRow key={record.id} href={href} className="border-t border-nexus-line align-top hover:bg-nexus-panel2">
                    <td className="whitespace-nowrap px-4 py-4">
                      <RecordNumberLink href={href}>{record.request_number}</RecordNumberLink>
                      <p className="mt-1 text-xs text-zinc-400">{formatDate(record.request_date)}</p>
                    </td>
                    {showClient ? (
                      <td className="px-4 py-4 font-semibold text-white">
                        <EntityLink href={`/clients/${record.client}/`}>{record.client_name}</EntityLink>
                      </td>
                    ) : null}
                    <td className="px-4 py-4 text-zinc-300">
                      {record.reference || "-"}
                      {record.quotation_number ? (
                        <span className="mt-1 block text-xs text-zinc-400">Quotation <span className="font-mono">{record.quotation_number}</span></span>
                      ) : null}
                    </td>
                    <td className="px-4 py-4 text-zinc-300">
                      {record.lines.map((line) => (
                        <p key={line.id} className="mb-1 last:mb-0">
                          <EntityLink href={productHref(line.product)}>{line.product_name}</EntityLink>
                          <span className="block text-xs text-zinc-400">{line.progress}</span>
                        </p>
                      ))}
                    </td>
                    <td className="px-4 py-4 text-zinc-300">
                      <div className="flex flex-wrap items-center gap-2">
                        {group.label ? null : <Status status={record.status_label} statusClass={record.status} />}
                        {record.attention.map((name) => (
                          <Status key={name} status={CLIENT_REQUEST_ATTENTION_LABELS[name]} statusClass="overdue" />
                        ))}
                      </div>
                      <p className={record.attention.length || !group.label ? "mt-1" : ""}>{clientRequestStanding(record)}</p>
                    </td>
                    <td className="px-4 py-4 text-zinc-300">{record.handled_by_name || "-"}</td>
                  </ClickableRow>
                );
              })}
            </tbody>
          ))
        )}
      </table>
    </div>
  );
}

// A client's open requests, on the client page.
export function ClientRequestSection({ data, clientId }) {
  const { value, loading, error } = useUpgradeResource(
    `${data.api.clientRequests}?client=${clientId}&open=1`,
    "Could not load this client's requests."
  );

  return (
    <section className="mt-5 overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel" aria-label="Open requests">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <h2 className="bim-section-title">Open Requests</h2>
        <div className="flex flex-wrap items-center gap-3">
          <a href={`${data.routes.clientRequests}?client=${clientId}&stage=all`} className="text-xs font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            All requests of this client
          </a>
          {data.permissions?.canCreateClientRequest ? (
            <Button as="a" href={`${data.routes.createClientRequest}?client=${clientId}`} variant="outline">
              <Plus className="h-4 w-4" />
              New Request
            </Button>
          ) : null}
        </div>
      </div>
      <div className="border-t border-nexus-line">
        <ClientRequestTable
          records={value || []}
          showClient={false}
          loading={loading && !value}
          error={error}
          empty={{ title: "No open requests for this client.", description: "Requests still being worked on show here." }}
        />
      </div>
    </section>
  );
}
