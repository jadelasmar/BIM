import { SearchableCreatableSelect } from "../common/SearchableCreatableSelect";
import { Field, TextInput } from "../common/forms";

// The Group picker of the product forms: pick a group, or type a new name to
// create it together with the product (nothing is saved until the product is).
// A new group's Low Stock Alert starts at this product's own level.
export function ProductGroupField({ value, onChange, groups, selectedGroup, loading, onCreate, alertValue, onAlertChange, productAlert }) {
  const existing = selectedGroup && !selectedGroup.__pending ? selectedGroup : null;
  return (
    <>
      <SearchableCreatableSelect
        label="Group"
        value={value}
        onChange={onChange}
        options={groups}
        getOptionLabel={(item) => item.name}
        onCreate={onCreate}
        placeholder={onCreate ? "Search or create group (optional)..." : "Search group (optional)..."}
        helperText="Interchangeable products in one group share a merged stock count and one Low Stock Alert."
        loading={loading}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          className="-mt-3 justify-self-start text-xs font-semibold text-[var(--bim-orange-text)] hover:text-white"
        >
          Remove from group
        </button>
      ) : null}
      {selectedGroup?.__pending ? (
        <Field label="Group Low Stock Alert">
          <TextInput
            value={alertValue}
            onChange={onAlertChange}
            placeholder={productAlert ? `Starts at ${productAlert}, this product's own alert` : "Optional"}
          />
        </Field>
      ) : null}
      {existing ? (
        <p className="-mt-3 text-xs text-zinc-500">
          This group's Low Stock Alert is {existing.low_stock_alert}. It applies to every product in the group.
        </p>
      ) : null}
    </>
  );
}
