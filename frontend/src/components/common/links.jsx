import { ClientMarkers } from "./ClientMarkers";
import { DetailRow } from "./display";
import { navigate } from "../../utils/navigation";

// Clickable references. EntityLink is the one link style for a product, unit,
// supplier, client or record shown inside a table or detail row; with no id
// (nothing to open) it falls back to plain text. ClickableRow is the one
// pattern for a list row that opens a detail page: the record number inside is
// a real link (middle-click / open in new tab work), the whole row also
// navigates on click, Enter and middle-click, and clicks on a link, button or
// field inside the row (or while selecting text) are left alone so nothing
// navigates twice.
const ROW_INTERACTIVE_SELECTOR = "a, button, input, select, textarea, label, summary, [role='button'], [role='link']";

export function productHref(productId) {
  return productId ? `/inventory/products/${productId}/` : null;
}

export function EntityLink({ href, children, className = "" }) {
  if (!href) return <>{children}</>;
  const link = (
    <a href={href} className={`font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)] ${className}`}>
      {children}
    </a>
  );
  // A link to a client always shows its Silverlight / Closed / Blacklisted badges.
  const clientId = /^\/clients\/(\d+)\/$/.exec(href)?.[1];
  if (!clientId) return link;
  return (
    <>
      {link} <ClientMarkers id={clientId} />
    </>
  );
}

// The link back from a reservation, receiving or delivery to its client
// request(s); nothing when it has none or the user cannot view requests.
export function ClientRequestLinksRow({ requests }) {
  if (!requests?.length) return null;
  return (
    <DetailRow
      label={requests.length === 1 ? "Client Request" : "Client Requests"}
      value={
        <span className="flex flex-wrap gap-x-3 gap-y-1">
          {requests.map((request) => (
            <EntityLink key={request.id} href={`/operations/client-requests/${request.id}/`}>
              {request.request_number}
            </EntityLink>
          ))}
        </span>
      }
    />
  );
}

export function RecordNumberLink({ href, children }) {
  return (
    <a href={href} className="font-mono text-xs font-bold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
      {children}
    </a>
  );
}

export function ClickableRow({ as: Tag = "tr", href, className = "", children, ...rest }) {
  if (!href) {
    return (
      <Tag className={className} {...rest}>
        {children}
      </Tag>
    );
  }
  const open = (event) => {
    if (event.metaKey || event.ctrlKey || event.button === 1) window.open(href, "_blank", "noopener");
    else navigate(href);
  };
  const insideControl = (event) => {
    const control = event.target.closest?.(ROW_INTERACTIVE_SELECTOR);
    return Boolean(control && event.currentTarget.contains(control));
  };
  return (
    <Tag
      {...rest}
      tabIndex={0}
      className={`cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--bim-orange-focus)] ${className}`}
      onClick={(event) => {
        if (event.defaultPrevented || insideControl(event)) return;
        if (window.getSelection?.().toString()) return;
        open(event);
      }}
      onAuxClick={(event) => {
        if (event.button !== 1 || event.defaultPrevented || insideControl(event)) return;
        event.preventDefault();
        open(event);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.target !== event.currentTarget) return;
        event.preventDefault();
        open(event);
      }}
    >
      {children}
    </Tag>
  );
}

export function partyHref(party) {
  if (!party?.id) return null;
  if (party.type === "client") return `/clients/${party.id}/`;
  if (party.type === "supplier") return `/suppliers/${party.id}/`;
  return null;
}

function partyTypeLabel(party) {
  if (party.type === "internal") return party.kind_label || "Internal";
  return party.type === "supplier" ? "Supplier" : "Client";
}

// Clients and suppliers link to their page; employees have no page, so they
// show as plain text with an Employee tag (older department rows keep theirs).
export function PartyLink({ party, fallback = "-" }) {
  if (!party?.name) return fallback;
  const href = partyHref(party);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {href ? (
        <a href={href} className="font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
          {party.name}
        </a>
      ) : (
        <span>{party.name}</span>
      )}
      {party.type === "client" ? <ClientMarkers id={party.id} /> : null}
      <span className="rounded border border-nexus-line px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
        {partyTypeLabel(party)}
      </span>
    </span>
  );
}
