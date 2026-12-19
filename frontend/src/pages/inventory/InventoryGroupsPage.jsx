import { useEffect, useState } from "react";
import { ChevronRight, Save } from "../../constants/icons";
import Icon from "../../components/common/Icon";
import { Button, EmptyState, SearchBar, useToast } from "../../components/ui";
import { workflowMeta } from "../../constants/uiRegistry";
import { RecordHistory } from "../../components/common/RecordHistory";
import { Field, TextInput } from "../../components/common/forms";
import { Shell } from "../../components/layout/Shell";
import { firstApiError } from "../../utils/apiErrors";
import { ProductStatus } from "./productDisplay";

// Inventory > Groups: interchangeable products counted and alerted on as one.
// Groups are created from a product's Group field; here they are renamed, given
// a Low Stock Alert, deactivated, and their members and merged stock are shown.
export function InventoryGroupsPage({ data }) {
  const canEdit = Boolean(data.permissions?.canEditProductGroup);
  const [groups, setGroups] = useState([]);
  const [query, setQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  // ?open=<id> (from a product page or search) opens that group.
  const [openIds, setOpenIds] = useState(() => {
    const id = Number(new URLSearchParams(window.location.search).get("open"));
    return new Set(id ? [id] : []);
  });

  useEffect(() => {
    const controller = new AbortController();

    async function loadGroups() {
      setError("");
      try {
        const response = await fetch(`${data.api.productGroups}?all=1`, { signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          throw new Error("Viewing product groups requires group access.");
        }
        if (!response.ok) throw new Error("Could not load product groups.");
        setGroups(await response.json());
      } catch (loadError) {
        if (loadError.name !== "AbortError") setError(loadError.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadGroups();
    return () => controller.abort();
  }, [data.api.productGroups, reloadKey]);

  const needle = query.trim().toLowerCase();
  const visibleGroups = groups.filter(
    (group) =>
      (showInactive || group.isactive) &&
      (!needle ||
        group.name.toLowerCase().includes(needle) ||
        group.members.some(
          (member) => member.display_name.toLowerCase().includes(needle) || member.sku.toLowerCase().includes(needle)
        ))
  );
  const inactiveCount = groups.filter((group) => !group.isactive).length;

  function toggleOpen(groupId) {
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <a href={data.routes.inventory} className="mb-2 inline-flex text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]">
            Back to Inventory
          </a>
          <h1 className="bim-page-title">Product Groups</h1>
          <p className="bim-page-description">
            Interchangeable products share one merged stock count and one Low Stock Alert. Units and records stay on the real product.
          </p>
        </div>
      </header>

      <section className="rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            inputClassName="placeholder:text-zinc-500"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search groups by name or member product..."
          />
          {inactiveCount ? (
            <label className="inline-flex items-center gap-2 text-sm text-zinc-400">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(event) => setShowInactive(event.target.checked)}
                className="h-4 w-4 rounded border-nexus-line bg-nexus-page"
              />
              Show inactive ({inactiveCount})
            </label>
          ) : null}
          <span className="text-xs text-zinc-500">{groups.filter((group) => group.isactive).length} active</span>
        </div>
      </section>

      <div className="mt-4 space-y-3">
        {loading ? (
          <p className="rounded-panel border border-nexus-line bg-nexus-panel px-4 py-6 text-sm text-zinc-500">Loading groups...</p>
        ) : error ? (
          <p className="rounded-panel border border-nexus-line bg-nexus-panel px-4 py-6 text-sm text-[var(--tone-red-text)]">{error}</p>
        ) : visibleGroups.length ? (
          visibleGroups.map((group) => (
            <ProductGroupCard
              key={group.id}
              data={data}
              group={group}
              open={openIds.has(group.id)}
              onToggle={() => toggleOpen(group.id)}
              canEdit={canEdit}
              onChanged={() => setReloadKey((current) => current + 1)}
            />
          ))
        ) : (
          <EmptyState
            className="rounded-panel border border-nexus-line bg-nexus-panel"
            title={groups.length ? "No group matches this search." : "No product groups yet."}
            description={
              groups.length
                ? "Try another name or product."
                : "Open a product, choose Edit Product, and use its Group field to create a group."
            }
          />
        )}
      </div>
    </Shell>
  );
}

function ProductGroupCard({ data, group, open, onToggle, canEdit, onChanged }) {
  const { showSuccess, showError } = useToast();
  const [name, setName] = useState(group.name);
  const [alertLevel, setAlertLevel] = useState(String(group.low_stock_alert));
  const [saving, setSaving] = useState(false);
  const [showEmpty, setShowEmpty] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  useEffect(() => {
    setName(group.name);
    setAlertLevel(String(group.low_stock_alert));
  }, [group.name, group.low_stock_alert]);

  const stock = group.stock;
  const members = group.members || [];
  const emptyMembers = members.filter((member) => member.total_units === 0);
  const shownMembers = showEmpty ? members : members.filter((member) => member.total_units > 0);
  const changed = name.trim() !== group.name || alertLevel.trim() !== String(group.low_stock_alert);

  async function save(body, message) {
    setSaving(true);
    try {
      const response = await fetch(`${data.api.productGroups}${group.id}/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRFToken": data.csrfToken },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        throw new Error(firstApiError(details) || "Could not save the group.");
      }
      showSuccess(message);
      setHistoryKey((current) => current + 1);
      onChanged();
    } catch (saveError) {
      showError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  function saveDetails() {
    const level = alertLevel.trim();
    if (!name.trim()) {
      showError("Group name is required.");
      return;
    }
    if (!/^\d+$/.test(level)) {
      showError("Low Stock Alert must be a whole number, 0 or more.");
      return;
    }
    save({ name: name.trim(), low_stock_alert: Number(level) }, "Group saved.");
  }

  function deactivate() {
    const count = members.length;
    const confirmed = window.confirm(
      `Deactivate ${group.name}? ${count ? `Its ${count} ${count === 1 ? "product leaves" : "products leave"} the group and ${count === 1 ? "goes" : "go"} back to ${count === 1 ? "its" : "their"} own Low Stock Alert. ` : ""}Units and records are not affected.`
    );
    if (confirmed) save({ isactive: false }, "Group deactivated.");
  }

  return (
    <article className={`overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel ${group.isactive ? "" : "opacity-75"}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-4 text-left hover:bg-nexus-panel2"
      >
        <ChevronRight className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-zinc-800 text-[var(--bim-orange-text)]">
          <Icon name={workflowMeta.product_groups.icon} className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-white">{group.name}</span>
          <span className="mt-1 block truncate text-xs text-zinc-500">
            {group.isactive
              ? `${members.length} ${members.length === 1 ? "product" : "products"} - Low Stock Alert ${group.low_stock_alert}`
              : "Deactivated"}
          </span>
        </span>
        {stock ? (
          <span className="hidden shrink-0 text-right text-xs text-zinc-400 sm:block">
            <span className="block text-sm font-semibold text-white">{stock.available_units} available</span>
            {stock.total_units} in stock
          </span>
        ) : null}
        <ProductStatus product={{ isactive: group.isactive, is_low_stock: group.is_low_stock, is_out_of_stock: group.is_out_of_stock }} />
      </button>

      {open ? (
        <div className="space-y-5 border-t border-nexus-line p-4">
          {group.isactive ? (
            <>
              <div>
                <h3 className="bim-label">Members</h3>
                {shownMembers.length ? (
                  <ul className="mt-2 divide-y divide-nexus-line rounded-md border border-nexus-line">
                    {shownMembers.map((member) => (
                      <li key={member.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                        <span className="min-w-0">
                          <a href={`/inventory/products/${member.id}/`} className="font-semibold text-white hover:text-[var(--bim-orange-hover)]">
                            {member.display_name}
                          </a>
                          <span className="ml-2 font-mono text-xs text-zinc-500">{member.sku}</span>
                        </span>
                        <span className="text-xs text-zinc-400">
                          {member.available_units} available - {member.reserved_units} reserved - {member.total_units} in stock
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-zinc-500">{members.length ? "No member has stock." : "No products in this group."}</p>
                )}
                {emptyMembers.length ? (
                  <button
                    type="button"
                    onClick={() => setShowEmpty((current) => !current)}
                    className="mt-2 text-xs font-semibold text-[var(--bim-orange-text)] hover:text-white"
                  >
                    {showEmpty ? "Hide empty" : `Show empty (${emptyMembers.length})`}
                  </button>
                ) : null}
              </div>

              {canEdit ? (
                <div>
                  <h3 className="bim-label">Group details</h3>
                  <div className="mt-2 grid gap-4 md:grid-cols-2">
                    <Field label="Group Name">
                      <TextInput value={name} onChange={setName} placeholder="Group name" />
                    </Field>
                    <Field label="Low Stock Alert">
                      <TextInput value={alertLevel} onChange={setAlertLevel} placeholder="0 turns the alert off" />
                    </Field>
                  </div>
                  <p className="mt-2 text-xs text-zinc-500">
                    The group is low on stock when its merged available count is at or below this number. Members' own alerts are ignored.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <Button type="button" variant="primary" loading={saving} disabled={!changed || saving} onClick={saveDetails}>
                      <Save className="h-4 w-4" />
                      Save Group
                    </Button>
                    <Button type="button" variant="outline" disabled={saving} onClick={deactivate}>
                      Deactivate
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          ) : canEdit ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-zinc-400">This group is deactivated and has no members. Reactivate it to use it again.</p>
              <Button type="button" variant="outline" loading={saving} onClick={() => save({ isactive: true }, "Group reactivated.")}>
                Reactivate
              </Button>
            </div>
          ) : null}

          <RecordHistory data={data} type="product_group" id={group.id} refreshKey={historyKey} />
        </div>
      ) : null}
    </article>
  );
}
