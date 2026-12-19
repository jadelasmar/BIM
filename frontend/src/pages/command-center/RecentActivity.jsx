import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight } from "../../constants/icons";
import { formatDate } from "../../utils/formatters";
import { Status } from "../../components/common/display";
import { RecordNumberLink, ClickableRow } from "../../components/common/links";
import { ClientMarkers } from "../../components/common/ClientMarkers";

const RECENT_ACTIVITY_PAGE_SIZE = 8;
// Scroll-near-bottom threshold, in pixels, that triggers fetching the next
// (older) page -- see RecentActivity's onScroll handler below.
const RECENT_ACTIVITY_SCROLL_THRESHOLD = 120;
// Workflow types shown in the type filter, matching recent_stock_activity()'s
// "type" values (apps/stock/selectors.py) -- "All" is added at render time.
const RECENT_ACTIVITY_TYPES = [
  "Receiving",
  "Delivery",
  "Reservation",
  "Assignment",
  "Repair",
  "Client Return",
  "Removal"
];

export function RecentActivity({ items, endpoint }) {
  const [rows, setRows] = useState(items);
  const [hasMore, setHasMore] = useState(items.length >= RECENT_ACTIVITY_PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);
  const [typeFilter, setTypeFilter] = useState("All");
  const loadingRef = useRef(false);

  useEffect(() => {
    setRows(items);
    setHasMore(items.length >= RECENT_ACTIVITY_PAGE_SIZE);
  }, [items]);

  const loadMore = useCallback(async () => {
    if (!endpoint || loadingRef.current || !hasMore) return;
    loadingRef.current = true;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        offset: String(rows.length),
        limit: String(RECENT_ACTIVITY_PAGE_SIZE)
      });
      const response = await fetch(`${endpoint}?${params.toString()}`, {
        headers: { Accept: "application/json" }
      });
      if (!response.ok) {
        setHasMore(false);
        return;
      }
      const data = await response.json();
      setRows((current) => [...current, ...(data.results || [])]);
      setHasMore(Boolean(data.hasMore));
    } catch {
      setHasMore(false);
    } finally {
      loadingRef.current = false;
      setLoadingMore(false);
    }
  }, [endpoint, hasMore, rows.length]);

  function handleScroll(event) {
    const el = event.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < RECENT_ACTIVITY_SCROLL_THRESHOLD) {
      loadMore();
    }
  }

  // Client-side filter over whatever pages have been fetched so far -- no
  // per-filter-change API call, per the feature's own scoping. Since a
  // filtered view can be shorter than the scrollable area (and so never
  // fire the onScroll handler above), the explicit "Load more" button below
  // is the fallback way to keep fetching older rows regardless of filter.
  const visibleRows = typeFilter === "All" ? rows : rows.filter((item) => item.type === typeFilter);

  return (
    <section className="overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h2 className="bim-section-title">Recent Activity</h2>
        <select
          aria-label="Filter Recent Activity by workflow type"
          className="h-9 rounded-md border border-nexus-line bg-nexus-panel2 px-3 text-xs font-semibold text-zinc-300 outline-none"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
        >
          <option value="All">All types</option>
          {RECENT_ACTIVITY_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
      </div>
      <div className="max-h-[26rem] overflow-auto" onScroll={handleScroll}>
        <table className="min-w-full text-left text-sm">
          <thead className="sticky top-0 z-10 bg-nexus-panel2 text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">Reference</th>
              <th className="px-4 py-3 font-medium">Activity</th>
              <th className="px-4 py-3 font-medium">Product / Record</th>
              <th className="px-4 py-3 font-medium">Client / Supplier</th>
              <th className="px-4 py-3 font-medium">Performed by</th>
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.length ? (
              visibleRows.map((item, index) => {
                const rowClass = `border-t border-nexus-line ${item.href ? "hover:bg-nexus-panel2" : "hover:bg-nexus-panel2/60"}`;
                const content = (
                  <>
                    <td className="px-4 py-4 font-mono text-xs text-[var(--bim-orange-text)]">
                      {item.href && item.reference ? <RecordNumberLink href={item.href}>{item.reference}</RecordNumberLink> : item.reference || "-"}
                    </td>
                    <td className="px-4 py-4 font-semibold text-white">{item.type || "-"}</td>
                    <td className="px-4 py-4 text-zinc-400">{item.related || "-"}</td>
                    <td className="px-4 py-4 text-zinc-400">{item.party || "-"} <ClientMarkers id={item.client_id} /></td>
                    <td className="px-4 py-4 text-zinc-400">{item.user || "-"}</td>
                    <td className="px-4 py-4 text-zinc-400">{formatDate(item.date)}</td>
                    <td className="px-4 py-4">
                      <span className="inline-flex items-center gap-2">
                        <Status status={item.status || "-"} statusClass={item.status_class} />
                        {item.href ? <ChevronRight className="h-4 w-4 text-zinc-600" /> : null}
                      </span>
                    </td>
                  </>
                );

                return (
                  <ClickableRow key={`${item.reference}-${item.type}-${index}`} href={item.href} className={rowClass}>
                    {content}
                  </ClickableRow>
                );
              })
            ) : (
              <tr className="border-t border-nexus-line">
                <td className="px-4 py-8 text-center text-sm text-zinc-500" colSpan="7">
                  {rows.length
                    ? `No ${typeFilter} activity in the rows loaded so far.`
                    : "No activity recorded yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {loadingMore ? (
          <p className="border-t border-nexus-line px-4 py-3 text-center text-xs text-zinc-500">Loading more...</p>
        ) : hasMore ? (
          <button
            type="button"
            onClick={loadMore}
            className="block w-full border-t border-nexus-line px-4 py-3 text-center text-xs font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
          >
            Load more
          </button>
        ) : rows.length > 0 ? (
          <p className="border-t border-nexus-line px-4 py-3 text-center text-xs text-zinc-600">No more activity to show.</p>
        ) : null}
      </div>
    </section>
  );
}
