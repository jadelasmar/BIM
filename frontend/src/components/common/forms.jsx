import { RefreshCw } from "../../constants/icons";
import Icon from "./Icon";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "../ui";

export function FormSection({ icon, title, subtitle, children }) {
  return (
    <Card className="mb-5 min-w-0 p-4 sm:p-5">
      <CardHeader className="flex items-start gap-3 px-0 py-0 pb-5">
        <span className="rounded-lg bg-[rgb(var(--bim-orange-rgb)/10%)] p-2 text-[var(--bim-orange-text)]">
          <Icon name={icon} className="h-5 w-5" />
        </span>
        <div>
          <CardTitle className="normal-case tracking-normal text-white">{title}</CardTitle>
          <CardDescription>{subtitle}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="pt-5">{children}</CardContent>
    </Card>
  );
}

export function Field({ label, required = false, children }) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-white">
        {label}
        {required ? <span className="text-[var(--bim-orange-text)]">*</span> : null}
      </span>
      <span className="mt-2 block">{children}</span>
    </label>
  );
}

export function TextInput({ value, onChange, placeholder, disabled = false, type = "text" }) {
  return (
    <Input
      type={type}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange?.(event.target.value)}
      placeholder={placeholder}
      className=""
    />
  );
}

export function CompactField({ label, children }) {
  return (
    <label className="grid gap-1.5 text-xs font-semibold text-zinc-500">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function SelectInput({ value, onChange, options, placeholder, disabled = false }) {
  return (
    <select
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-10 w-full rounded-md border border-nexus-line bg-nexus-page px-3 text-sm text-zinc-200 outline-none disabled:bg-zinc-800/80 disabled:text-zinc-500"
    >
      <option value="">{placeholder}</option>
      {options.map(([optionValue, optionLabel]) => (
        <option key={optionValue} value={optionValue}>
          {optionLabel}
        </option>
      ))}
    </select>
  );
}

// Blocks all page interaction (Save button, Cancel link, sidebar nav,
// topbar search, everything) from the moment a save starts until the
// post-success navigation actually fires. Callers must keep their `saving`
// state true all the way through navigateAfterDelay's timeout on the
// success path -- only clear it early on a caught error -- otherwise this
// overlay disappears before the redirect happens and the page is briefly
// interactive again, reopening the double-submit window this exists to close.
export function SavingOverlay({ active, message = "Saving..." }) {
  if (!active) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[55] flex items-center justify-center bg-black/50 backdrop-blur-[1px]"
    >
      <div className="flex items-center gap-3 rounded-panel border border-nexus-line bg-nexus-panel px-5 py-3 text-sm font-semibold text-zinc-200 shadow-2xl">
        <RefreshCw className="h-4 w-4 animate-spin text-[var(--bim-orange-text)]" aria-hidden="true" />
        {message}
      </div>
    </div>
  );
}
