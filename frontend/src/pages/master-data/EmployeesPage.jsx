import { useEffect, useState } from "react";
import { Plus } from "../../constants/icons";
import { Badge, Button, EmptyState, SearchBar } from "../../components/ui";
import { Shell } from "../../components/layout/Shell";
import { TextInput } from "../../components/common/forms";
import { sendClientRequest } from "../../utils/clientRequests";
import { formatCount } from "../../utils/formatters";
import { EmployeeImportPanel } from "./EmployeeImportPanel";
import { useRefocusKey } from "../../hooks/useRefocusKey";

function EmployeeRow({ employee, canEdit, onSave, mergeTargets, onMerge }) {
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeInto, setMergeInto] = useState("");
  const [name, setName] = useState(employee.name);
  const [department, setDepartment] = useState(employee.department);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(changes) {
    setSaving(true);
    setError("");
    try {
      await onSave(employee, changes);
      setEditing(false);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  async function merge() {
    setSaving(true);
    setError("");
    try {
      await onMerge(employee, mergeInto);
      setMerging(false);
    } catch (mergeError) {
      setError(mergeError.message);
    } finally {
      setSaving(false);
    }
  }

  const target = mergeTargets.find((candidate) => String(candidate.id) === String(mergeInto));

  return (
    <li className={`grid gap-3 px-4 py-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_minmax(0,auto)] md:items-start ${employee.isactive ? "" : "opacity-60"}`}>
      <div>
        {editing ? <TextInput value={name} onChange={setName} placeholder="Name" /> : <span className="font-medium text-zinc-100">{employee.name}</span>}
        {error ? <p role="alert" className="mt-1 text-xs text-[var(--tone-red-text)]">{error}</p> : null}
      </div>
      <div className="text-zinc-300">
        <span className="mr-2 text-xs uppercase text-zinc-500 md:hidden">Team</span>
        {editing ? <TextInput value={department} onChange={setDepartment} placeholder="Team" /> : employee.department || "—"}
      </div>
      <div>
        <div className="flex flex-wrap gap-1">
          <Badge tone={employee.isactive ? "success" : "neutral"}>{employee.isactive ? "Active" : "Inactive"}</Badge>
          {employee.from_tasklogger ? <Badge tone="info">Tasklogger</Badge> : null}
        </div>
      </div>
      <div className="md:text-right">
        {canEdit && merging ? (
          <div className="grid gap-2 text-left">
            <label className="grid gap-1 text-xs text-zinc-400">
              Same person as
              <select
                className="h-9 rounded-control border border-nexus-line bg-nexus-page px-2 text-sm text-zinc-200"
                value={mergeInto}
                onChange={(event) => setMergeInto(event.target.value)}
              >
                <option value="">Choose the employee to keep</option>
                {mergeTargets.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                    {candidate.department ? ` (${candidate.department})` : ""}
                  </option>
                ))}
              </select>
            </label>
            {target ? (
              <p className="text-xs text-zinc-400">
                Everything of {employee.name} (reservations, issues, repairs) moves to {target.name}, and {employee.name} is hidden. Nothing is deleted.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2 md:justify-end">
              <Button variant="primary" loading={saving} disabled={!target} onClick={merge}>
                Merge
              </Button>
              <Button variant="outline" disabled={saving} onClick={() => setMerging(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : canEdit ? (
          editing ? (
            <div className="flex flex-wrap gap-2 md:justify-end">
              <Button variant="primary" loading={saving} onClick={() => save({ name, department })}>
                Save
              </Button>
              <Button
                variant="outline"
                disabled={saving}
                onClick={() => {
                  setEditing(false);
                  setName(employee.name);
                  setDepartment(employee.department);
                  setError("");
                }}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 md:justify-end">
              <Button variant="outline" onClick={() => setEditing(true)}>
                Edit
              </Button>
              {employee.isactive && mergeTargets.length ? (
                <Button variant="outline" onClick={() => setMerging(true)}>
                  Merge
                </Button>
              ) : null}
              <Button variant="outline" loading={saving} onClick={() => save({ isactive: !employee.isactive })}>
                {employee.isactive ? "Deactivate" : "Activate"}
              </Button>
            </div>
          )
        ) : null}
      </div>
    </li>
  );
}

function AddEmployeeForm({ onAdd, onClose }) {
  const [name, setName] = useState("");
  const [department, setDepartment] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onAdd({ name, department });
      onClose();
    } catch (addError) {
      setError(addError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-4 flex flex-col gap-3 rounded-panel border border-nexus-line bg-nexus-panel p-3 md:flex-row md:items-end">
      <label className="grid flex-1 gap-1 text-sm text-zinc-300">
        Name
        <TextInput value={name} onChange={setName} placeholder="Full name" />
      </label>
      <label className="grid flex-1 gap-1 text-sm text-zinc-300">
        Team (optional)
        <TextInput value={department} onChange={setDepartment} placeholder="Support, Sales…" />
      </label>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" loading={saving} disabled={!name.trim()}>
          Add
        </Button>
        <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
      </div>
      {error ? <p role="alert" className="text-sm text-[var(--tone-red-text)] md:basis-full">{error}</p> : null}
    </form>
  );
}

// The people stock can be assigned or reserved to. Departments are not listed; the party pickers
// everywhere read from the same list, so a person added or switched off here changes them all.
export function EmployeesPage({ data }) {
  const canManage = Boolean(data.permissions?.canManageEmployees);
  const [records, setRecords] = useState([]);
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get("q") || "");
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [adding, setAdding] = useState(false);
  const refocus = useRefocusKey();

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (showInactive) params.set("include_inactive", "1");
    setLoading(true);
    setError("");
    fetch(`${data.api.employees}?${params}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load employees.");
        return response.json();
      })
      .then(setRecords)
      .catch((loadError) => {
        if (loadError.name !== "AbortError") setError(loadError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [data.api.employees, query, showInactive, reloadKey, refocus]);

  const reload = () => setReloadKey((count) => count + 1);

  async function saveEmployee(employee, changes) {
    await sendClientRequest(data, data.api.employeeDetail.replace("{id}", employee.id), changes, "Could not save.", "PATCH");
    reload();
  }

  async function mergeEmployee(employee, intoId) {
    await sendClientRequest(
      data,
      data.api.employeeMerge.replace("{id}", employee.id),
      { into: Number(intoId) },
      "Could not merge."
    );
    reload();
  }

  async function addEmployee(values) {
    await sendClientRequest(data, data.api.employees, values, "Could not add the employee.");
    reload();
  }

  return (
    <Shell data={data}>
      <header className="mb-5 flex flex-col gap-4 border-b border-nexus-line pb-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="bim-page-title">Employees</h1>
          <p className="bim-page-description">The people stock is assigned or reserved to. Pickers everywhere use this list.</p>
        </div>
        {canManage ? (
          <Button variant="primary" onClick={() => setAdding(true)} disabled={adding}>
            <Plus className="h-4 w-4" />
            Add Employee
          </Button>
        ) : null}
      </header>

      {canManage ? <EmployeeImportPanel data={data} onDone={reload} /> : null}
      {adding ? <AddEmployeeForm onAdd={addEmployee} onClose={() => setAdding(false)} /> : null}

      <section className="mb-4 rounded-panel border border-nexus-line bg-nexus-panel p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchBar
            className="flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search employees by name or team..."
          />
          <label className="flex items-center gap-2 text-sm text-zinc-400">
            <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
            Show inactive
          </label>
          <span className="text-xs text-zinc-500">{formatCount(records.length)} shown</span>
        </div>
      </section>

      {error ? (
        <p role="alert" className="mb-3 text-sm text-[var(--tone-red-text)]">
          {error}
        </p>
      ) : null}

      {!loading && !records.length && !error ? (
        <EmptyState title="No employees yet" description={canManage ? "Add one, or import your team from Tasklogger." : "Nobody matches."} />
      ) : (
        <div className="rounded-panel border border-nexus-line bg-nexus-panel">
          <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_minmax(0,auto)] gap-3 px-4 py-3 text-xs uppercase text-zinc-500 md:grid">
            <span>Name</span>
            <span>Team</span>
            <span>Status</span>
            <span className="text-right">Actions</span>
          </div>
          <ul className="divide-y divide-nexus-line md:border-t md:border-nexus-line">
            {records.map((employee) => (
              <EmployeeRow
                key={employee.id}
                employee={employee}
                canEdit={canManage}
                onSave={saveEmployee}
                mergeTargets={records.filter((candidate) => candidate.isactive && candidate.id !== employee.id)}
                onMerge={mergeEmployee}
              />
            ))}
          </ul>
        </div>
      )}
    </Shell>
  );
}
