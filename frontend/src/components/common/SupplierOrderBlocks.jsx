import { SearchableCreatableSelect } from "./SearchableCreatableSelect";
import { Field, TextInput } from "./forms";
import { ShareActions } from "./ShareActions";
import { pendingNamedPartyCreator, usePartyLookups } from "../party/partyPickers";
import { formatCount } from "../../utils/formatters";
import { groupLinesBySupplier, lineOrderQuantity, supplierGroupMessage } from "../../utils/requestSuppliers";

// One Supplier select per request line, for ordering a request that may be
// bought from several suppliers. `choices` is { line id: supplier id }. With
// `onPrice`, each line also takes a price for the message being written.
export function LineSupplierFields({ lines, choices, onChange, suppliers, setSuppliers, prices = {}, onPrice }) {
  return (
    <section aria-label="Suppliers" className="grid gap-4">
      <h3 className="text-sm font-semibold text-white">Supplier for each item</h3>
      {lines.map((line) => (
        <div key={line.id} className={onPrice ? "grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px] sm:items-end" : ""}>
          <SearchableCreatableSelect
            label={`${line.product_name} × ${formatCount(lineOrderQuantity(line))}`}
            required
            value={choices[line.id] || ""}
            onChange={(value) => onChange(line.id, value)}
            options={suppliers}
            onCreate={pendingNamedPartyCreator(suppliers, setSuppliers)}
            placeholder="Search or create supplier..."
          />
          {onPrice ? (
            <Field label="Price ($)">
              <TextInput value={prices[line.id] || ""} onChange={(value) => onPrice(line.id, value)} />
            </Field>
          ) : null}
        </div>
      ))}
    </section>
  );
}

// One block per supplier: its lines (name × quantity, no prices) and the share
// buttons addressed to that supplier. A supplier without an email or a phone
// number still works through Copy. `groups` come from groupLinesBySupplier.
export function SupplierOrderBlocks({ groups, record, intro }) {
  const named = groups.filter((group) => group.supplierId);
  if (!named.length) return null;
  return (
    <section aria-label="Order messages to suppliers" className="grid gap-3">
      <h3 className="text-sm font-semibold text-white">Order messages to suppliers</h3>
      {intro ? <p className="text-xs text-zinc-400">{intro}</p> : null}
      {named.map((group) => (
        <div key={group.key} aria-label={`Order to ${group.name}`} className="rounded-lg border border-nexus-line p-4">
          <p className="font-semibold text-white">{group.name}</p>
          <ul className="mt-2 grid gap-1 text-sm text-zinc-200">
            {group.lines.map((line) => (
              <li key={line.id}>
                {line.product_name} × {formatCount(lineOrderQuantity(line))}
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <ShareActions
              {...supplierGroupMessage(group, record)}
              email={group.email}
              phone={group.phone}
              recipientRequired
              missingEmail="This supplier has no email. Add it on the supplier's page."
              missingPhone="This supplier has no phone number. Add it on the supplier's page."
              copyLabel={`Message for ${group.name} copied.`}
            />
          </div>
        </div>
      ))}
    </section>
  );
}

// The blocks of an ordered request, for the request page: loads the suppliers'
// contact details itself.
export function RequestSupplierBlocks({ data, record }) {
  const lookups = usePartyLookups(data, { suppliers: true });
  const groups = groupLinesBySupplier(record.lines.filter((line) => line.outstanding > 0), lookups.suppliers);
  return <SupplierOrderBlocks groups={groups} record={record} intro="Resend what is still outstanding from each supplier." />;
}
