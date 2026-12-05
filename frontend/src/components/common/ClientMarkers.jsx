import { CLIENT_MARKERS, clientFlags } from "../../utils/clientMarkers";
import Badge from "../ui/Badge";

// The Silverlight / Closed / Blacklisted badges of one client: pass the client
// when its flags are at hand, else its id. Renders nothing for a plain client.
export function ClientMarkers({ client, id, className = "" }) {
  const flags = client || clientFlags(id);
  const shown = CLIENT_MARKERS.filter((marker) => flags[marker.field]);
  if (!shown.length) return null;
  return (
    <span className={`inline-flex flex-wrap gap-1 align-middle ${className}`.trim()}>
      {shown.map((marker) => (
        <Badge key={marker.field} tone={marker.tone} className="whitespace-nowrap py-0.5 font-sans text-[11px]">
          {marker.label}
        </Badge>
      ))}
    </span>
  );
}
