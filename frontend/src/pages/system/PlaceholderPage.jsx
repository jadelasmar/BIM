import { Shell } from "../../components/layout/Shell";

export function PlaceholderPage({ data, title }) {
  return (
    <Shell data={data}>
      <header className="mb-5 border-b border-nexus-line pb-4">
        <h1 className="bim-page-title">{title}</h1>
      </header>

      <section className="rounded-panel border border-nexus-line bg-nexus-panel p-6">
        <p className="text-sm text-zinc-400">This module will be implemented in a later phase.</p>
      </section>
    </Shell>
  );
}
