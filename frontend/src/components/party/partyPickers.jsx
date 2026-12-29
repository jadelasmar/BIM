import { useCallback, useEffect, useState } from "react";
import { SearchableCreatableSelect } from "../common/SearchableCreatableSelect";
import { Field, SelectInput } from "../common/forms";
import { ClientPicker } from "./ClientPicker";
import { NOT_LOADED } from "../../utils/clientSearch";
import { useRefocusKey } from "../../hooks/useRefocusKey";

const RESERVED_FOR_TYPE_OPTIONS = [
  ["client", "Client"],
  ["supplier", "Supplier"],
  ["internal", "Employee"]
];
// Receive Stock reserves for a client or an employee, never for a supplier.
export const RECEIVING_RESERVE_TYPE_OPTIONS = RESERVED_FOR_TYPE_OPTIONS.filter(([type]) => type !== "supplier");

export const REPAIR_SOURCE_OPTIONS = [
  ["internal_stock", "Internal stock"],
  ["client_return", "Client return (warranty)"],
  ["internal_party", "Employee"],
  ["client_item", "Client's item (not in system)"]
];

// Loads the lookup lists the party pickers need. Failed/forbidden requests just
// leave a list empty, the same way the Delivery page treats its client list.
export function usePartyLookups(data, { clients = false, suppliers = false, internalParties = false, enabled = true } = {}) {
  const [lookups, setLookups] = useState({ clients: NOT_LOADED, suppliers: [], internalParties: [] });
  const refocus = useRefocusKey();

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const wanted = [
      ["clients", clients, data.api.clients],
      ["suppliers", suppliers, data.api.suppliers],
      ["internalParties", internalParties, data.api.internalParties]
    ].filter(([, isWanted]) => isWanted);

    Promise.all(
      wanted.map(([, , url]) =>
        fetch(url, { signal: controller.signal })
          .then((response) => (response.ok ? response.json() : null))
          .catch(() => null)
      )
    ).then((results) => {
      if (controller.signal.aborted) return;
      setLookups((current) => {
        const next = { ...current };
        wanted.forEach(([key], index) => {
          // A failed reload keeps the list already shown, and a name typed in
          // but not saved yet stays selectable.
          const typed = current[key].filter((item) => item.__pending);
          if (results[index]) next[key] = [...results[index], ...typed];
        });
        return next;
      });
    });

    return () => controller.abort();
  }, [data.api.clients, data.api.suppliers, data.api.internalParties, clients, suppliers, internalParties, enabled, refocus]);

  const setInternalParties = useCallback(
    (updater) =>
      setLookups((current) => ({
        ...current,
        internalParties: typeof updater === "function" ? updater(current.internalParties) : updater
      })),
    []
  );
  const setClients = useCallback(
    (updater) =>
      setLookups((current) => ({
        ...current,
        clients: typeof updater === "function" ? updater(current.clients) : updater
      })),
    []
  );
  const setSuppliers = useCallback(
    (updater) =>
      setLookups((current) => ({
        ...current,
        suppliers: typeof updater === "function" ? updater(current.suppliers) : updater
      })),
    []
  );

  return { ...lookups, setInternalParties, setClients, setSuppliers };
}

export function internalPartyLabel(party) {
  return party.kind_label ? `${party.name} (${party.kind_label})` : party.name;
}

// Request-body fragment for a picked internal party: an existing one is sent by
// id, one created inline in the picker is sent by name + kind and created by
// the server when the record itself saves.
export function internalPartyPayload(value, parties, { idKey, nameKey, kindKey }) {
  const selected = parties.find((party) => String(party.id) === String(value));
  if (!selected) return {};
  return selected.__pending ? { [nameKey]: selected.name, [kindKey]: selected.kind } : { [idKey]: selected.id };
}

export function InternalPartyPicker({ label, required = false, value, onChange, parties, setParties, disabled = false }) {

  function createParty(name) {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Enter a name before creating it.");
    }
    const existing = parties.find(
      (party) => party.kind === "employee" && party.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (existing) return existing;
    // Only employees are entered; departments are no longer created.
    const pending = {
      id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: trimmed,
      kind: "employee",
      kind_label: "Employee",
      __pending: true
    };
    // Held locally until the record itself saves, same as a new Client in
    // CreateDeliveryPage.
    setParties((current) => [...current, pending]);
    return pending;
  }

  return (
    <div className="grid gap-2">
      <SearchableCreatableSelect
        label={label}
        required={required}
        value={value}
        onChange={onChange}
        options={parties}
        getOptionLabel={internalPartyLabel}
        onCreate={createParty}
        placeholder="Search or create an employee"
        disabled={disabled}
      />
    </div>
  );
}

// "Reserved for" type + the matching record dropdown. Changing the type clears
// the picked record, since an id only makes sense within one list.
// Request-body fragment for a supplier picked (or created inline) in a picker:
// an existing one is sent by id, a new one by name and created by the server when
// the record itself saves.
export function supplierPayload(value, suppliers, idKey, nameKey) {
  if (!value) return {};
  const selected = suppliers.find((supplier) => String(supplier.id) === String(value));
  if (!selected) return {};
  return selected.__pending ? { [nameKey]: selected.name } : { [idKey]: selected.id };
}

// A client/supplier created in a picker is held locally (not saved to the
// server) until the record itself saves, same as a new Client on
// CreateDeliveryPage.
export function pendingNamedPartyCreator(list, setList) {
  return (name) => {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Enter a name before creating it.");
    }
    const existing = list.find((party) => party.name.trim().toLowerCase() === trimmed.toLowerCase());
    if (existing) return existing;
    const pending = {
      id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: trimmed,
      __pending: true
    };
    setList((current) => [...current, pending].sort((a, b) => a.name.localeCompare(b.name)));
    return pending;
  };
}

export function ReservedForPicker({ type, onTypeChange, value, onValueChange, clients, suppliers, internalParties, setInternalParties, setClients, setSuppliers, typeOptions = RESERVED_FOR_TYPE_OPTIONS }) {
  return (
    <>
      <Field label="Reserved For Type" required>
        <SelectInput
          value={type}
          onChange={(nextType) => {
            onTypeChange(nextType);
            onValueChange("");
          }}
          options={typeOptions}
          placeholder="Select type"
        />
      </Field>
      {type === "client" ? (
        // Every use of this picker makes or edits a reservation.
        <ClientPicker
          warnBlacklisted
          value={value}
          onChange={onValueChange}
          options={clients}
          onCreate={setClients ? pendingNamedPartyCreator(clients, setClients) : undefined}
        />
      ) : null}
      {type === "supplier" ? (
        <SearchableCreatableSelect
          label="Supplier"
          required
          value={value}
          onChange={onValueChange}
          options={suppliers}
          onCreate={setSuppliers ? pendingNamedPartyCreator(suppliers, setSuppliers) : undefined}
          placeholder="Search or create supplier..."
        />
      ) : null}
      {type === "internal" ? (
        <InternalPartyPicker
          label="Employee"
          required
          value={value}
          onChange={onValueChange}
          parties={internalParties}
          setParties={setInternalParties}
        />
      ) : null}
    </>
  );
}

export function reservedForPayload(type, value, lookups) {
  if (type === "internal") {
    return {
      reserved_for_type: "internal",
      ...internalPartyPayload(value, lookups.internalParties, {
        idKey: "reserved_for_internal",
        nameKey: "internal_name_input",
        kindKey: "internal_kind_input"
      })
    };
  }
  if (!value) return { reserved_for_type: type };
  const list = type === "client" ? lookups.clients : lookups.suppliers;
  const selected = list.find((party) => String(party.id) === String(value));
  if (selected?.__pending) {
    return { reserved_for_type: type, [type === "client" ? "client_name_input" : "supplier_name_input"]: selected.name };
  }
  return { reserved_for_type: type, [type === "client" ? "reserved_for_client" : "reserved_for_supplier"]: Number(value) };
}

// Where a repair's unit came from. Label only: it does not change which units
// can be picked. Changing the source clears the matching picker.
export function RepairSourcePicker({ source, onSourceChange, clientValue, onClientChange, internalValue, onInternalChange, lookups }) {
  return (
    <>
      <Field label="Source" required>
        <SelectInput
          value={source}
          onChange={(nextSource) => {
            onSourceChange(nextSource);
            onClientChange("");
            onInternalChange("");
          }}
          options={REPAIR_SOURCE_OPTIONS}
          placeholder="Select source"
        />
      </Field>
      {source === "client_return" || source === "client_item" ? (
        <ClientPicker
          value={clientValue}
          onChange={onClientChange}
          options={lookups.clients}
          onCreate={pendingNamedPartyCreator(lookups.clients, lookups.setClients)}
        />
      ) : null}
      {source === "client_item" ? (
        <p className="-mt-2 text-xs text-zinc-500">
          For an item the client owns that was never entered here (for example sold before the system was used). It is
          added to your stock in Repair and removed from it when it goes back to the client. It can only go back to the client.
        </p>
      ) : null}
      {source === "internal_party" ? (
        <InternalPartyPicker
          label="Employee"
          required
          value={internalValue}
          onChange={onInternalChange}
          parties={lookups.internalParties}
          setParties={lookups.setInternalParties}
        />
      ) : null}
    </>
  );
}

export function repairSourcePayload(source, clientValue, internalValue, internalParties, clients = []) {
  if (source === "client_return" || source === "client_item") {
    const client = clients.find((candidate) => String(candidate.id) === String(clientValue));
    if (client?.__pending) return { source, source_client_name_input: client.name };
    return { source, ...(clientValue ? { source_client: Number(clientValue) } : {}) };
  }
  if (source === "internal_party") {
    return {
      source,
      ...internalPartyPayload(internalValue, internalParties, {
        idKey: "source_internal",
        nameKey: "source_internal_name_input",
        kindKey: "source_internal_kind_input"
      })
    };
  }
  return { source };
}

export function repairVendorParty(record) {
  return record?.vendor ? { type: "supplier", id: record.vendor, name: record.vendor_name } : null;
}

export function reservedForSummary(type, value, lookups) {
  const list =
    type === "client" ? lookups.clients : type === "supplier" ? lookups.suppliers : lookups.internalParties;
  const selected = list.find((party) => String(party.id) === String(value));
  if (!selected) return "";
  return type === "internal" ? internalPartyLabel(selected) : selected.name;
}
