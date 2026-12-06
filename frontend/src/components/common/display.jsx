import { ChevronRight } from "../../constants/icons";
import { Badge } from "../ui";

export function TableMessage({ message, colSpan = 6 }) {
  return (
    <tr>
      <td className="px-4 py-8 text-center text-zinc-500" colSpan={colSpan}>
        {message}
      </td>
    </tr>
  );
}

export function DetailRow({ label, value, highlight = false, strong = false }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3 text-sm">
      <dt className="text-zinc-500">{label}</dt>
      <dd className={`${highlight ? "text-nexus-green" : strong ? "text-white" : "text-zinc-300"} font-semibold`}>
        {value}
      </dd>
    </div>
  );
}

export function Status({ status, statusClass }) {
  return <Badge status={statusClass}>{status}</Badge>;
}

export function PanelHeader({ title, action, actionHref, badge }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <h2 className="bim-section-title">{title}</h2>
      {badge ? <Badge className="rounded-full bg-nexus-orange px-2 py-1 font-bold text-white">{badge}</Badge> : null}
      {action && actionHref ? (
        <a className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]" href={actionHref}>
          {action}
          <ChevronRight className="h-4 w-4" />
        </a>
      ) : action ? (
        <button className="text-xs font-semibold text-[var(--bim-orange-text)]">{action}</button>
      ) : null}
    </div>
  );
}

export function SectionTitle({ title }) {
  return <h2 className="mb-3 bim-section-title">{title}</h2>;
}
