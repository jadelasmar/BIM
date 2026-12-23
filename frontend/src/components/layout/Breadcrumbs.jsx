import { breadcrumbTrail } from "../../utils/breadcrumbTrail";

// Where the person is, from the address. Nothing is shown on the Command Center or a top-level page.
export function Breadcrumbs({ path }) {
  const trail = breadcrumbTrail(path || "/");
  if (trail.length < 2) return null;
  return (
    <nav aria-label="Breadcrumb" className="-mt-2 mb-4 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
      {trail.map((crumb, index) => (
        <span key={crumb.label + index} className="flex items-center gap-1.5">
          {index ? <span aria-hidden="true">›</span> : null}
          {crumb.current ? (
            <span aria-current="page" className="text-zinc-300">
              {crumb.label}
            </span>
          ) : (
            <a href={crumb.href} className="transition-colors hover:text-zinc-200">
              {crumb.label}
            </a>
          )}
        </span>
      ))}
    </nav>
  );
}
