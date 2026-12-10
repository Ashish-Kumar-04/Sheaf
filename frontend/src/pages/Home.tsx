import { Hero } from "../components/Hero";
import { ToolCard } from "../components/ToolCard";
import { CATEGORIES, TOOLS, toolById } from "../data/tools";
import { useApp } from "../store/app";
import { useI18n } from "../i18n";
import type { Tool } from "../data/tools";

function Row({ title, tools }: { title: string; tools: Tool[] }) {
  if (tools.length === 0) return null;
  return (
    <section className="mt-12">
      <h2 className="mb-4 font-display text-xl font-semibold">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{tools.map((x) => <ToolCard key={x.id} tool={x} />)}</div>
    </section>
  );
}

export default function Home() {
  const { favorites, recents } = useApp();
  const { t } = useI18n();
  const pick = (ids: string[]) => ids.map(toolById).filter((x): x is Tool => !!x);
  return (
    <>
      <Hero />
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Row title={t("section.recent")} tools={pick(recents).slice(0, 4)} />
        <Row title={t("section.favorites")} tools={pick(favorites)} />
        <Row title={t("section.popular")} tools={TOOLS.filter((x) => x.popular).slice(0, 8)} />
        <div className="mt-16 space-y-14">
          {CATEGORIES.map((c) => (
            <section key={c.id} id={c.id} className="grid gap-5 border-t border-line pt-8 lg:grid-cols-[220px_1fr] lg:gap-10">
              <div className="lg:sticky lg:top-24 lg:self-start">
                <h2 className="font-display text-2xl font-semibold">{c.name}</h2>
                <p className="mt-2 text-sm leading-relaxed text-mute">{c.blurb}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {TOOLS.filter((x) => x.category === c.id).map((x) => <ToolCard key={x.id} tool={x} />)}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
