import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import type { Tool } from "../data/tools";
import { useApp } from "../store/app";
import { useI18n } from "../i18n";

export function ToolCard({ tool }: { tool: Tool }) {
  const { favorites, toggleFavorite, pushRecent } = useApp();
  const { t } = useI18n();
  const fav = favorites.includes(tool.id);
  const Icon = tool.icon;
  return (
    <div className="group relative">
      <Link
        to={`/tool/${tool.id}`}
        onClick={() => pushRecent(tool.id)}
        className="flex h-full flex-col gap-3 rounded-xl border border-line bg-surface p-4 transition duration-150 hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-[0_6px_18px_-8px_rgb(var(--accent)/0.35)]"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sunk text-accent transition group-hover:bg-accent group-hover:text-accent-ink">
          <Icon size={18} strokeWidth={1.9} />
        </span>
        <span className="pr-6">
          <span className="block font-display text-[15px] font-semibold leading-tight">{tool.name}</span>
          <span className="mt-1 block text-[13px] leading-snug text-mute">{tool.desc}</span>
        </span>
        <span className="mt-auto flex items-center justify-between pt-1 text-[11.5px] text-mute">
          <span title={tool.runs === "browser" ? "Processed in your browser; the file is never uploaded." : "Uploaded over HTTPS, processed, then deleted."}>
            {tool.runs === "browser" ? t("tag.browser") : t("tag.server")}
          </span>
          <span className="rounded-full bg-sunk px-2 py-0.5 text-[11px] font-medium text-accent">{t("tag.ready")}</span>
        </span>
      </Link>
      <button
        type="button"
        onClick={() => toggleFavorite(tool.id)}
        aria-pressed={fav}
        aria-label={fav ? `Remove ${tool.name} from favorites` : `Add ${tool.name} to favorites`}
        className={`absolute right-2.5 top-2.5 rounded-md p-1.5 transition ${fav ? "text-accent" : "text-mute opacity-0 focus-visible:opacity-100 group-hover:opacity-100"} hover:bg-sunk`}
      >
        <Star size={15} fill={fav ? "currentColor" : "none"} />
      </button>
    </div>
  );
}
