import { useEffect, useState } from "react";
import { Save, X } from "../../constants/icons";
import { firstApiError } from "../../utils/apiErrors";
import { SearchableCreatableSelect } from "../common/SearchableCreatableSelect";
import { Field, TextInput } from "../common/forms";
import { ProductGroupField } from "./ProductGroupField";

// Creates a catalogue product without leaving Receive Stock / Add Unit. Same
// fields and payload as AddProductPage (minus the image, which can be added
// later from the product's edit page); Category/Brand can be created inline too.
export function QuickAddProductModal({
  data,
  initialName = "",
  description = "Add it to the catalogue and to this receipt in one step.",
  onClose,
  onCreated
}) {
  const [form, setForm] = useState({
    descript: initialName,
    category: "",
    brand: "",
    modelName: "",
    barcode: "",
    reorderStockLevel: "",
    group: "",
    groupLowStockAlert: ""
  });
  const [refs, setRefs] = useState({ categories: [], brands: [], groups: [] });
  const [refsLoading, setRefsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadRefs() {
      const groupsRequest = data.permissions?.canViewProductGroups
        ? fetch(data.api.productGroups, { signal: controller.signal })
        : null;
      const [categoriesResponse, brandsResponse, groupsResponse] = await Promise.all([
        fetch(data.api.categories, { signal: controller.signal }),
        fetch(data.api.brands, { signal: controller.signal }),
        groupsRequest
      ]);
      setRefs({
        categories: categoriesResponse.ok ? await categoriesResponse.json() : [],
        brands: brandsResponse.ok ? await brandsResponse.json() : [],
        groups: groupsResponse?.ok ? await groupsResponse.json() : []
      });
      setRefsLoading(false);
    }

    loadRefs().catch((loadFailure) => {
      if (loadFailure.name !== "AbortError") {
        setError("Could not load categories and brands.");
        setRefsLoading(false);
      }
    });

    return () => controller.abort();
  }, [data.api.brands, data.api.categories, data.api.productGroups, data.permissions]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape" && !saving) onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  const selectedCategory = refs.categories.find((category) => String(category.id) === String(form.category));
  const selectedBrand = refs.brands.find((brand) => String(brand.id) === String(form.brand));
  const selectedGroup = refs.groups.find((group) => String(group.id) === String(form.group));

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function createLookupOption(kind, name) {
    // Held locally until the product saves -- same pending pattern as AddProductPage,
    // so a failed save never leaves a stray Category/Brand row behind.
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error("Enter a name before creating a catalogue value.");
    }
    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const { listName, labelField } = {
      category: { listName: "categories", labelField: "name" },
      brand: { listName: "brands", labelField: "brandname" },
      group: { listName: "groups", labelField: "name" }
    }[kind];
    const pending = { id: pendingId, [labelField]: trimmedName, __pending: true };
    setRefs((current) => ({
      ...current,
      [listName]: [...current[listName], pending].sort((left, right) =>
        String(left[labelField] || "").localeCompare(String(right[labelField] || ""))
      )
    }));
    updateField(kind, pendingId);
    return pending;
  }

  async function saveProduct() {
    setError("");
    if (!form.descript.trim() || !form.category || !form.brand || !form.modelName.trim()) {
      setError("Product name, category, brand and model are required.");
      return;
    }
    setSaving(true);
    try {
      const payload = new FormData();
      payload.append("descript", form.descript.trim());
      if (selectedCategory?.__pending) {
        payload.append("category_name_input", selectedCategory.name);
      } else {
        payload.append("category", form.category);
      }
      if (selectedBrand?.__pending) {
        payload.append("brand_name_input", selectedBrand.brandname);
      } else {
        payload.append("brand", form.brand);
      }
      payload.append("model_name_input", form.modelName.trim());
      if (selectedGroup?.__pending) {
        payload.append("group_name_input", selectedGroup.name);
        if (form.groupLowStockAlert.trim()) {
          payload.append("group_low_stock_alert_input", form.groupLowStockAlert.trim());
        }
      } else if (form.group) {
        payload.append("group", form.group);
      }
      payload.append("barcode", form.barcode.trim());
      if (form.reorderStockLevel.trim()) {
        payload.append("reorder_stock_level", form.reorderStockLevel);
      }
      payload.append("isactive", "true");

      const response = await fetch(data.api.products, {
        method: "POST",
        headers: { "X-CSRFToken": data.csrfToken },
        body: payload
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save product.");
      }
      onCreated(await response.json());
    } catch (saveError) {
      setError(saveError.message);
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New product"
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/80 p-6 backdrop-blur-sm"
    >
      <div className="my-8 w-full max-w-xl rounded-panel border border-nexus-line bg-nexus-panel shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-nexus-line px-5 py-4">
          <div>
            <h2 className="bim-section-title">New Product</h2>
            <p className="mt-1 text-sm text-zinc-400">{description}</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="text-zinc-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid gap-5 p-5">
          {error ? (
            <div className="rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {error}
            </div>
          ) : null}
          <Field label="Product Name" required>
            <TextInput value={form.descript} onChange={(value) => updateField("descript", value)} placeholder="Enter product name" />
          </Field>
          <SearchableCreatableSelect
            label="Category"
            required
            value={form.category}
            onChange={(value) => updateField("category", value)}
            options={refs.categories}
            getOptionLabel={(item) => item.name}
            onCreate={(name) => createLookupOption("category", name)}
            placeholder="Search or create category..."
            loading={refsLoading}
          />
          <SearchableCreatableSelect
            label="Brand"
            required
            value={form.brand}
            onChange={(value) => updateField("brand", value)}
            options={refs.brands}
            getOptionLabel={(item) => item.brandname}
            onCreate={(name) => createLookupOption("brand", name)}
            placeholder="Search or create brand..."
            loading={refsLoading}
          />
          <Field label="Model" required>
            <TextInput value={form.modelName} onChange={(value) => updateField("modelName", value)} placeholder="Enter model" />
          </Field>
          <Field label="Barcode">
            <TextInput value={form.barcode} onChange={(value) => updateField("barcode", value)} placeholder="EAN-13 or UPC barcode (optional)" />
          </Field>
          <ProductGroupField
            value={form.group}
            onChange={(value) => updateField("group", value)}
            groups={refs.groups}
            selectedGroup={selectedGroup}
            loading={refsLoading}
            onCreate={data.permissions?.canCreateProductGroup ? (name) => createLookupOption("group", name) : undefined}
            alertValue={form.groupLowStockAlert}
            onAlertChange={(value) => updateField("groupLowStockAlert", value)}
            productAlert={form.reorderStockLevel.trim()}
          />
          <Field label="Low Stock Alert">
            <TextInput value={form.reorderStockLevel} onChange={(value) => updateField("reorderStockLevel", value)} placeholder="Optional" />
            {selectedGroup ? (
              <span className="mt-2 block text-xs text-zinc-500">Ignored while this product is in a group: the group's alert applies.</span>
            ) : null}
          </Field>
        </div>
        <div className="flex justify-end gap-3 border-t border-nexus-line px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="inline-flex h-9 items-center rounded-md px-3 text-sm font-semibold text-zinc-200 hover:bg-nexus-panel2"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={saveProduct}
            disabled={saving}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-nexus-orange px-4 text-sm font-semibold text-black"
          >
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Create & Add"}
          </button>
        </div>
      </div>
    </div>
  );
}
