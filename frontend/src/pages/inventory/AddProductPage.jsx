import { useEffect, useRef, useState } from "react";
import { Camera, Check, Circle, Package, Plus, RotateCcw, Save, X } from "../../constants/icons";
import Icon from "../../components/common/Icon";
import { Button, useToast } from "../../components/ui";
import { workflowMeta } from "../../constants/uiRegistry";
import { SearchableCreatableSelect } from "../../components/common/SearchableCreatableSelect";
import { DetailRow } from "../../components/common/display";
import { FormSection, Field, TextInput, SavingOverlay } from "../../components/common/forms";
import { Shell } from "../../components/layout/Shell";
import { ProductGroupField } from "../../components/product/ProductGroupField";
import { firstApiError } from "../../utils/apiErrors";
import { SUCCESS_NAVIGATE_DELAY_MS, navigateAfterDelay } from "../../utils/navigation";

export function AddProductPage({ data, isNew = true }) {
  const productId = isNew
    ? null
    : (data.currentPath || window.location.pathname).match(/\/inventory\/products\/(\d+)\/edit\//)?.[1];
  const emptyForm = {
    descript: "",
    category: "",
    brand: "",
    modelName: "",
    barcode: "",
    reorderStockLevel: "",
    lastCost: "",
    lastSalePrice: "",
    group: "",
    groupLowStockAlert: "",
    imageFile: null,
    isactive: true
  };
  const [form, setForm] = useState(emptyForm);
  const [refs, setRefs] = useState({ categories: [], brands: [], groups: [] });
  const [refsLoading, setRefsLoading] = useState(true);
  const [productLoading, setProductLoading] = useState(!isNew);
  const [existingImageUrl, setExistingImageUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { showSuccess, showError } = useToast();
  const imageInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState("");
  const originalFormRef = useRef(emptyForm);

  useEffect(() => {
    if (!form.imageFile) {
      setImagePreviewUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(form.imageFile);
    setImagePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [form.imageFile]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadRefs() {
      setRefsLoading(true);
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
        setLoadError("Could not load product form data.");
        setRefsLoading(false);
      }
    });

    return () => controller.abort();
  }, [data.api.brands, data.api.categories, data.api.productGroups, data.permissions]);

  useEffect(() => {
    if (isNew || !productId) return undefined;
    const controller = new AbortController();

    async function loadProduct() {
      setProductLoading(true);
      setLoadError("");
      try {
        const response = await fetch(data.api.productDetail.replace("{id}", productId), {
          signal: controller.signal
        });
        if (!response.ok) {
          throw new Error("Product was not found.");
        }
        const record = await response.json();
        const loaded = {
          descript: record.descript || "",
          category: record.category != null ? String(record.category) : "",
          brand: record.brand_id != null ? String(record.brand_id) : "",
          modelName: record.model_name || "",
          barcode: record.barcode || "",
          reorderStockLevel: record.reorder_stock_level != null ? String(record.reorder_stock_level) : "",
          lastCost: record.last_cost ?? "",
          lastSalePrice: record.last_sale_price ?? "",
          group: record.group != null && record.group_stock ? String(record.group) : "",
          groupLowStockAlert: "",
          imageFile: null,
          isactive: record.isactive !== false
        };
        originalFormRef.current = loaded;
        setForm(loaded);
        setExistingImageUrl(record.image || "");
      } catch (loadFailure) {
        if (loadFailure.name !== "AbortError") {
          setLoadError(loadFailure.message);
        }
      } finally {
        setProductLoading(false);
      }
    }

    loadProduct();
    return () => controller.abort();
  }, [isNew, productId, data.api.productDetail]);

  const selectedCategory = refs.categories.find((category) => String(category.id) === String(form.category));
  const selectedBrand = refs.brands.find((brand) => String(brand.id) === String(form.brand));
  const selectedGroup = refs.groups.find((group) => String(group.id) === String(form.group));
  const requiredDone = [form.descript, form.category, form.brand, form.modelName].filter(Boolean).length;
  const requiredTotal = 4;
  const requiredProgress = Math.round((requiredDone / requiredTotal) * 100);
  const skuPreview =
    selectedCategory && selectedBrand && form.modelName
      ? `${selectedCategory.name.slice(0, 3).toUpperCase()}-${selectedBrand.brandname.slice(0, 3).toUpperCase()}-${form.modelName.replace(/\s+/g, "").toUpperCase()}`
      : "auto-generate";

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function resetForm() {
    setForm(originalFormRef.current);
    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
    if (cameraInputRef.current) {
      cameraInputRef.current.value = "";
    }
  }

  function selectImageFile(file) {
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type)) {
      showError("Select a PNG or JPG product image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showError("Product image must be 5MB or smaller.");
      return;
    }

    setForm((current) => ({ ...current, imageFile: file }));
  }

  function handleImageInputChange(event) {
    selectImageFile(event.target.files?.[0]);
  }

  function handleImageDrop(event) {
    event.preventDefault();
    selectImageFile(event.dataTransfer.files?.[0]);
  }

  function handleImageDragOver(event) {
    event.preventDefault();
  }

  function clearImageFile() {
    setForm((current) => ({ ...current, imageFile: null }));
    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
    if (cameraInputRef.current) {
      cameraInputRef.current.value = "";
    }
  }

  function addLookupItem(listName, item, labelField) {
    setRefs((current) => ({
      ...current,
      [listName]: [...current[listName], item].sort((left, right) =>
        String(left[labelField] || "").localeCompare(String(right[labelField] || ""))
      )
    }));
  }

  function createLookupOption(kind, name) {
    // New Category/Brand values are held locally (not saved to the server) until the
    // product itself saves successfully -- so an abandoned or failed product save never
    // leaves a stray Category/Brand row behind. saveProduct() sends these as
    // category_name_input/brand_name_input and the backend creates (or reuses) the real
    // row atomically alongside the product.
    const lookupConfig = {
      category: {
        listName: "categories",
        labelField: "name",
        formField: "category",
        buildPending: (id, trimmedName) => ({ id, name: trimmedName, __pending: true })
      },
      brand: {
        listName: "brands",
        labelField: "brandname",
        formField: "brand",
        buildPending: (id, trimmedName) => ({ id, brandname: trimmedName, __pending: true })
      },
      group: {
        listName: "groups",
        labelField: "name",
        formField: "group",
        buildPending: (id, trimmedName) => ({ id, name: trimmedName, __pending: true })
      }
    };
    const config = lookupConfig[kind];
    const trimmedName = name.trim();

    if (!trimmedName) {
      throw new Error("Enter a name before creating a catalogue value.");
    }

    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const pending = config.buildPending(pendingId, trimmedName);
    addLookupItem(config.listName, pending, config.labelField);
    updateField(config.formField, pendingId);
    return pending;
  }

  async function saveProduct(mode = "default") {
    setSaving(true);
    try {
      const payload = new FormData();
      payload.append("descript", form.descript);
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
      payload.append("model_name_input", form.modelName);
      if (selectedGroup?.__pending) {
        // A new group is created together with the product, like a new Category or Brand.
        payload.append("group_name_input", selectedGroup.name);
        if (form.groupLowStockAlert.trim()) {
          payload.append("group_low_stock_alert_input", form.groupLowStockAlert.trim());
        }
      } else if (form.group) {
        payload.append("group", form.group);
      } else if (!isNew) {
        payload.append("group", "");
      }
      payload.append("barcode", form.barcode);
      if (form.reorderStockLevel.trim()) {
        payload.append("reorder_stock_level", form.reorderStockLevel);
      } else if (!isNew) {
        payload.append("reorder_stock_level", "0");
      }
      if (!isNew) {
        payload.append("last_cost", form.lastCost);
        payload.append("last_sale_price", form.lastSalePrice);
      }
      payload.append("isactive", form.isactive ? "true" : "false");
      if (form.imageFile) {
        payload.append("image", form.imageFile);
      }

      const response = await fetch(
        isNew ? data.api.products : data.api.productDetail.replace("{id}", productId),
        {
          method: isNew ? "POST" : "PATCH",
          headers: {
            "X-CSRFToken": data.csrfToken
          },
          body: payload
        }
      );

      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save product.");
      }

      if (!isNew) {
        showSuccess("Product updated.");
        navigateAfterDelay(`/inventory/products/${productId}/`);
        // saving intentionally stays true here until navigateAfterDelay's
        // redirect fires -- see SavingOverlay.
      } else if (mode === "addAnother") {
        showSuccess("Product saved. Form cleared for a new entry.");
        setTimeout(() => {
          resetForm();
          setSaving(false);
        }, SUCCESS_NAVIGATE_DELAY_MS);
        // saving intentionally stays true here until the timeout above fires
        // -- see SavingOverlay -- so the toast gets the same display window
        // as the other save actions instead of the page going interactive
        // (and the form resetting) instantly underneath it.
      } else if (mode === "addUnit") {
        const saved = await response.json();
        showSuccess("Product saved.");
        navigateAfterDelay(`${data.routes.addStockUnit}?product=${saved.id}`);
        // saving intentionally stays true here until navigateAfterDelay's
        // redirect fires -- see SavingOverlay.
      } else {
        showSuccess("Product saved.");
        navigateAfterDelay(data.routes.inventory);
        // saving intentionally stays true here until navigateAfterDelay's
        // redirect fires -- see SavingOverlay.
      }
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
          <AddProductHeader
            isNew={isNew}
            productId={productId}
            saving={saving || productLoading}
            onReset={resetForm}
            onSave={() => saveProduct("default")}
            onSaveAnother={() => saveProduct("addAnother")}
            onSaveAddUnit={() => saveProduct("addUnit")}
          />
          {loadError ? (
            <div className="mb-4 rounded-lg border border-[rgb(var(--bim-red-rgb)/60%)] bg-red-500/10 px-4 py-3 text-sm font-semibold text-[var(--tone-red-text)]">
              {loadError}
            </div>
          ) : null}

          {productLoading ? (
            <div className="rounded-panel border border-nexus-line bg-nexus-panel p-6 text-sm text-zinc-500">
              Loading product...
            </div>
          ) : (
          <FormSection icon="box" title="Product Information" subtitle="Core catalogue fields that define this product.">
            <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_260px]">
              <div className="grid gap-5">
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
                {isNew ? null : (
                  <>
                    <Field label="Last Cost ($)">
                      <TextInput type="number" value={form.lastCost} onChange={(value) => updateField("lastCost", value)} />
                    </Field>
                    <Field label="Last Sale Price ($)">
                      <TextInput type="number" value={form.lastSalePrice} onChange={(value) => updateField("lastSalePrice", value)} />
                    </Field>
                  </>
                )}
                <Field label="Low Stock Alert">
                  <TextInput value={form.reorderStockLevel} onChange={(value) => updateField("reorderStockLevel", value)} placeholder="When available stock is at or below this number, BIM Nexus shows low stock alerts" />
                  {selectedGroup ? (
                    <span className="mt-2 block text-xs text-zinc-500">Ignored while this product is in a group: the group's alert applies.</span>
                  ) : null}
                </Field>
              </div>

              <div>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={handleImageInputChange}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handleImageInputChange}
                />
                <div
                  className="relative aspect-square w-full overflow-hidden rounded-lg border border-dashed border-nexus-line bg-nexus-page"
                  onDrop={handleImageDrop}
                  onDragOver={handleImageDragOver}
                >
                  {form.imageFile || existingImageUrl ? (
                    <>
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="block h-full w-full"
                        aria-label="Replace image"
                      >
                        <img src={imagePreviewUrl || existingImageUrl} alt="Product preview" className="h-full w-full object-contain" />
                      </button>
                      {form.imageFile ? (
                        <button
                          type="button"
                          onClick={clearImageFile}
                          className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full border border-nexus-line bg-nexus-panel text-zinc-200 hover:bg-nexus-panel2"
                          aria-label="Remove image"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="grid h-full w-full place-items-center text-center text-xs text-zinc-500 hover:border-[var(--bim-orange-focus)] hover:text-zinc-300"
                    >
                      <span className="max-w-full break-words px-2">
                        <Package className="mx-auto mb-2 h-6 w-6 text-zinc-500" />
                        Drop image
                        <br />
                        or click to upload
                      </span>
                    </button>
                  )}
                </div>
                <div className="mt-3">
                  <p className="text-sm font-bold text-white">Product Image</p>
                  <p className="mt-2 text-xs text-zinc-400">
                    Upload a photo or icon for this product. Used in listings, detail views, and reports.
                  </p>
                  <p className="mt-2 text-xs text-zinc-500">PNG, JPG - max 5MB</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="inline-flex h-9 items-center gap-2 rounded-md border border-nexus-line px-3 text-xs font-semibold text-zinc-200 hover:bg-nexus-panel"
                    >
                      <Package className="h-4 w-4" />
                      Upload Image
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="inline-flex h-9 items-center gap-2 rounded-md border border-nexus-line px-3 text-xs font-semibold text-zinc-200 hover:bg-nexus-panel"
                    >
                      <Camera className="h-4 w-4" />
                      Take Photo
                    </button>
                  </div>
                  {form.imageFile ? (
                    <button type="button" onClick={clearImageFile} className="mt-3 text-xs font-semibold text-[var(--bim-orange-text)] hover:text-white">
                      Remove image
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </FormSection>
          )}
        </div>

        {productLoading ? null : (
          <AddProductPreview
            form={form}
            selectedCategory={selectedCategory}
            selectedBrand={selectedBrand}
            selectedGroup={selectedGroup}
            skuPreview={skuPreview}
            requiredDone={requiredDone}
            requiredTotal={requiredTotal}
            requiredProgress={requiredProgress}
            imagePreviewUrl={imagePreviewUrl || existingImageUrl}
          />
        )}
      </div>
    </Shell>
  );
}

function AddProductHeader({ isNew = true, productId, saving, onReset, onSave, onSaveAnother, onSaveAddUnit }) {
  return (
    <header className="mb-5 border-b border-nexus-line pb-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div>
        <h1 className="bim-page-title">{isNew ? "Add Product" : "Edit Product"}</h1>
        <p className="bim-page-description">
          {isNew ? "Create a new product definition for the catalogue." : "Update the catalogue details for this product."}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {!isNew ? (
          <Button as="a" href={`/inventory/products/${productId}/`} variant="secondary">
            Cancel
          </Button>
        ) : null}
        <Button onClick={onReset} type="button" variant="secondary">
          <RotateCcw className="h-4 w-4" />
          Reset
        </Button>
        {isNew ? (
          <Button
            disabled={saving}
            onClick={onSaveAddUnit}
            type="button"
            variant="secondary"
            title="Save the product, then add physical stock units already on hand"
          >
            <Icon name={workflowMeta.add_stock_unit.icon} className="h-4 w-4" />
            Save & Add Unit
          </Button>
        ) : null}
        {isNew ? (
          <Button disabled={saving} onClick={onSaveAnother} type="button" variant="secondary">
            <Plus className="h-4 w-4" />
            Save & Add Another
          </Button>
        ) : null}
        <Button disabled={saving} onClick={onSave} type="button" variant="primary">
          <Save className="h-4 w-4" />
          {isNew ? "Save Product" : "Save Changes"}
        </Button>
      </div>
      </div>
    </header>
  );
}

function AddProductPreview({
  form,
  selectedCategory,
  selectedBrand,
  selectedGroup,
  skuPreview,
  requiredDone,
  requiredTotal,
  requiredProgress,
  imagePreviewUrl
}) {
  const missing = [
    ["Product Name", form.descript],
    ["Category", selectedCategory?.name],
    ["Brand", selectedBrand?.brandname],
    ["Model", form.modelName]
  ];
  const optionalFields = [
    ["Barcode", form.barcode],
    ["Group", selectedGroup?.name],
    ["Low Stock Alert", form.reorderStockLevel],
    ["Product Image", form.imageFile]
  ];

  return (
    <aside className="space-y-4 xl:sticky xl:top-20 xl:h-fit">
      <section className="rounded-panel border border-nexus-line bg-nexus-panel">
      <div className="border-b border-nexus-line px-4 py-4">
        <h2 className="bim-section-title">Live Preview</h2>
      </div>
      <div className="space-y-5 p-4">
        <div className="flex gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-zinc-800 text-zinc-500">
            {imagePreviewUrl ? (
              <img src={imagePreviewUrl} alt="Product preview" className="h-full w-full object-contain" />
            ) : (
              <Package className="h-5 w-5" />
            )}
          </span>
          <div>
            <h3 className="font-bold italic text-zinc-400">{form.descript || "Product Name"}</h3>
            <p className="text-sm text-zinc-500">-</p>
          </div>
        </div>

        <div className="rounded-panel border border-nexus-line bg-nexus-panel2 p-3">
          <p className="text-xs font-semibold text-zinc-400">SKU</p>
          <p className="mt-2 text-sm italic text-zinc-500">
            {skuPreview === "auto-generate" ? "Full Category, Brand & Model" : skuPreview}
          </p>
          <p className="mt-2 text-xs text-zinc-600">Auto-generated from Category + Brand + Model.</p>
        </div>

        <dl className="space-y-3 text-sm">
          <DetailRow label="Category" value={selectedCategory?.name || "-"} />
          <DetailRow label="Brand" value={selectedBrand?.brandname || "-"} />
          <DetailRow label="Model" value={form.modelName || "-"} />
          <DetailRow label="Group" value={selectedGroup?.name || "-"} />
          <DetailRow label="Tracking Method" value="Serial Number Tracking" strong />
        </dl>

        <div className="border-t border-nexus-line pt-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-zinc-400">Required fields</span>
            <span className="font-bold text-[var(--bim-orange-text)]">{requiredProgress}%</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-zinc-800">
            <div className="h-1.5 rounded-full bg-nexus-orange" style={{ width: `${requiredProgress}%` }} />
          </div>
        </div>

        <div className="space-y-2 border-t border-nexus-line pt-4">
          <h3 className="bim-label">Required</h3>
          {missing.map(([label, done]) => (
            <p key={label} className={`flex items-center gap-1.5 text-sm ${done ? "text-zinc-300" : "text-zinc-600"}`}>
              {done ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Circle className="h-3.5 w-3.5 shrink-0" />}
              {label}
            </p>
          ))}
        </div>
        <div className="space-y-2 border-t border-nexus-line pt-4">
          <h3 className="bim-label">Optional</h3>
          {optionalFields.map(([label, done]) => (
            <p key={label} className={`flex items-center gap-1.5 text-sm ${done ? "text-zinc-300" : "text-zinc-600"}`}>
              {done ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Circle className="h-3.5 w-3.5 shrink-0" />}
              {label}
            </p>
          ))}
        </div>
      </div>
      </section>
    </aside>
  );
}
