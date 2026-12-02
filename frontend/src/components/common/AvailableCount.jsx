import { formatCount } from "../../utils/formatters";

// "3 available", plus the in-stock total (available + reserved + issued +
// repair) when it differs.
export function stockCountText(available, total) {
  const text = `${formatCount(available)} available`;
  return total === undefined || total === available ? text : `${text} · ${formatCount(total)} in stock`;
}

// The one way a product's stock is shown where it is picked from a list (global
// search, unit and product pickers). Zero is muted, never hidden.
export function AvailableCount({ available, total, className = "" }) {
  return (
    <span
      className={`whitespace-nowrap font-sans text-xs font-semibold ${
        available ? "text-[var(--tone-green-text)]" : "text-zinc-400"
      } ${className}`}
    >
      {stockCountText(available, total)}
    </span>
  );
}
