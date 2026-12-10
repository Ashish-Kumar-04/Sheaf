import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { searchTools } from "../data/tools";
import { useApp } from "../store/app";
import { useI18n } from "../i18n";

export function ToolSearch() {
  const [q, setQ] = useState(""); const [open, setOpen] = useState(false); const [i, setI] = useState(0);
  const nav = useNavigate(); const ref = useRef<HTMLDivElement>(null); const inputRef = useRef<HTMLInputElement>(null);
  const pushRecent = useApp((s) => s.pushRecent); const { t } = useI18n();
  const results = searchTools(q).slice(0, 7);

  useEffect(() => {
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "/" && document.activeElement?.tagName !== "INPUT") { e.preventDefault(); inputRef.current?.focus(); } };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, []);

  const go = (id: string) => { pushRecent(id); setOpen(false); setQ(""); nav(`/tool/${id}`); };

  return (
    <div ref={ref} className="relative w-full">
      <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 focus-within:border-accent">
        <Search size={16} className="text-mute" aria-hidden />
        <input
          ref={inputRef} value={q} role="combobox" aria-expanded={open && q !== ""} aria-controls="tool-results" aria-label="Search tools"
          onChange={(e) => { setQ(e.target.value); setOpen(true); setI(0); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(x + 1, results.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
            else if (e.key === "Enter" && results[i]) go(results[i].id);
            else if (e.key === "Escape") setOpen(false);
          }}
          placeholder={t("search.placeholder")}
          className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-mute"
        />
        <kbd className="hidden rounded border border-line px-1.5 text-[11px] text-mute sm:block">/</kbd>
      </div>
      {open && q.trim() !== "" && (
        <ul id="tool-results" role="listbox" className="absolute left-0 right-0 top-12 z-30 overflow-hidden rounded-xl border border-line bg-surface shadow-xl">
          {results.length === 0 && <li className="px-4 py-3 text-sm text-mute">{t("search.none")}</li>}
          {results.map((r, idx) => (
            <li key={r.id} role="option" aria-selected={idx === i}>
              <button type="button" onMouseEnter={() => setI(idx)} onClick={() => go(r.id)}
                className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm ${idx === i ? "bg-sunk" : ""}`}>
                <r.icon size={16} className="text-accent" />
                <span className="font-medium">{r.name}</span>
                <span className="truncate text-mute">{r.desc}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
