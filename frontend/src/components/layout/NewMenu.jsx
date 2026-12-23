import { useEffect, useRef, useState } from "react";
import { ChevronDown, Plus } from "../../constants/icons";
import Icon from "../common/Icon";

// What the "+ New" menu can start, each only with the permission it needs.
function newItems(data) {
  const permissions = data.permissions || {};
  const routes = data.routes || {};
  return [
    ["Stock", [
      ["Receive stock", "inbox", routes.receiveStock, permissions.canReceiveStock],
      ["Product", "package", routes.addProduct, permissions.canCreateProduct],
      ["Stock unit", "scan-barcode", routes.addStockUnit, permissions.canAddStockUnit]
    ]],
    ["Orders and records", [
      ["Client request", "clipboard", routes.createClientRequest, permissions.canCreateClientRequest],
      ["Delivery", "delivery", routes.createDelivery, permissions.canCreateDelivery],
      ["Reservation", "clipboard", routes.createReservation, permissions.canCreateReservation],
      ["Issue to employee", "user-check", routes.createIssue, permissions.canCreateIssue],
      ["Repair", "reset", routes.createRepair, permissions.canCreateRepair],
      ["Client return", "reset", routes.createClientReturn, permissions.canCreateClientReturn],
      ["Remove unit", "package-x", routes.createRemoval, permissions.canCreateRemoval],
      ["Client upgrade", "refresh-cw", routes.createClientUpgrade, permissions.canCreateClientUpgrade]
    ]],
    ["Directory", [
      ["Client", "clients", routes.clientNew, permissions.canCreateClient],
      ["Supplier", "suppliers", routes.supplierNew, permissions.canCreateSupplier]
    ]]
  ]
    .map(([title, items]) => [title, items.filter(([, , href, allowed]) => allowed && href)])
    .filter(([, items]) => items.length);
}

// The topbar "+ New" button: one menu for every way to create something.
export function NewMenu({ data }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const groups = newItems(data);

  useEffect(() => {
    if (!open) return undefined;
    function onPointer(event) {
      if (box.current && !box.current.contains(event.target)) setOpen(false);
    }
    function onKey(event) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!groups.length) return null;

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-gradient-to-b from-[#ffb04a] to-[#ff8f0a] px-3 text-sm font-semibold text-black shadow-[0_1px_0_rgba(255,255,255,0.4)_inset] transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bim-orange-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-nexus-page"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        New
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-2 max-h-[70vh] w-60 overflow-y-auto rounded-panel border border-nexus-line bg-nexus-panel py-1 shadow-2xl"
        >
          {groups.map(([title, items]) => (
            <div key={title} className="py-1">
              <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-zinc-500">{title}</p>
              {items.map(([label, icon, href]) => (
                <a
                  key={label}
                  role="menuitem"
                  href={href}
                  className="flex items-center gap-3 px-3 py-2 text-sm text-zinc-200 transition-colors hover:bg-nexus-panel2"
                >
                  <Icon name={icon} className="h-4 w-4 text-zinc-500" />
                  {label}
                </a>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
