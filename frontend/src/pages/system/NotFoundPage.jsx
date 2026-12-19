import { EmptyState } from "../../components/ui";
import { Shell } from "../../components/layout/Shell";

export function NotFoundPage({ data }) {
  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">Page Not Found</h1>
      </header>

      <EmptyState
        className="rounded-panel border border-nexus-line bg-nexus-panel"
        icon="package-x"
        title="This page doesn't exist."
        description="The link may be out of date, or the page may have been moved."
        action={
          <a
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--bim-orange-text)] hover:text-[var(--bim-orange-hover)]"
          >
            Back to Command Center
          </a>
        }
      />
    </Shell>
  );
}
