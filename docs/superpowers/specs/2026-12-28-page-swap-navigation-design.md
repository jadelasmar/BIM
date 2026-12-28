# Page-swap navigation

Approved 2026-12-28.

**Why:** every click loaded a whole new page, showing a dark gap. The user does not want to see it.

**Approaches considered**
- **Swap the page in place (chosen):** keep the old page on screen, fetch the next page's HTML, read its `bim-nexus-initial-data`, render it. No server or page changes.
- Cross-document view transitions: a few lines, but still a full reload, no Firefox, and the gap may show anyway.
- A routing library: rewrites far more for the same result.

**Behaviour**
- Links, row clicks, the Ctrl K palette, delayed post-save jumps and Back/Forward swap the page. Address bar, bookmarks and refresh work as before. A swapped page starts fresh (remounted, scrolled to top).
- A normal full load happens for: admin, API/export, static, media and account URLs; `download` and `target` links; a response that is not the app (error, expired session); a new build since the tab opened; any failure.
- A thin bar at the top shows when a swap takes longer than a moment.

**Non-goals:** caching pages, restoring scroll position, keeping the sidebar mounted across pages.
