import { Snowflake } from "../../constants/icons";
import { useSnow } from "../../hooks/useSnow";
import { isSnowSeason, setSnowEnabled } from "../../utils/snow";

// Shown only while it is snow season.
export function SnowToggle() {
  const enabled = useSnow();
  if (!isSnowSeason()) return null;
  const label = enabled ? "Turn snow off" : "Turn snow on";

  return (
    <button
      type="button"
      onClick={() => setSnowEnabled(!enabled)}
      aria-label={label}
      aria-pressed={enabled}
      title={label}
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-md border border-nexus-line hover:bg-nexus-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bim-orange-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-nexus-page ${enabled ? "text-zinc-200" : "text-zinc-500"}`}
    >
      <Snowflake className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}
