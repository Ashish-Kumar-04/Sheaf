import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Copy, RotateCw, Trash2 } from "lucide-react";
import { pdfjsLib } from "../lib/pdfSetup";
import type { PageOp } from "../lib/browserTools";

export interface GridPage extends PageOp {
  uid: string;
  thumbUrl: string;
  selected: boolean;
}

interface PageGridProps {
  file: File;
  mode: "organize" | "select";
  pages: GridPage[];
  onChange: (pages: GridPage[]) => void;
}

export function PageGrid({ file, mode, pages, onChange }: PageGridProps) {
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
        const items: GridPage[] = [];
        const maxThumbs = Math.min(doc.numPages, 60);
        for (let p = 1; p <= maxThumbs; p++) {
          if (cancelled) return;
          const page = await doc.getPage(p);
          const vp = page.getViewport({ scale: 0.35 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(vp.width);
          canvas.height = Math.floor(vp.height);
          const ctx = canvas.getContext("2d")!;
          await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
          items.push({
            uid: `${p}-${Math.random().toString(36).slice(2, 7)}`,
            pageIndex: p - 1,
            rotation: 0,
            thumbUrl: canvas.toDataURL("image/jpeg", 0.72),
            selected: false,
          });
        }
        // Remaining pages beyond 60 without thumbnails so huge PDFs stay fast
        for (let p = maxThumbs + 1; p <= doc.numPages; p++) {
          items.push({
            uid: `${p}-fast`,
            pageIndex: p - 1,
            rotation: 0,
            thumbUrl: "",
            selected: false,
          });
        }
        if (!cancelled) onChange(items);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  const move = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= pages.length) return;
    const next = [...pages];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    onChange(next);
  };

  const rotate = (idx: number) => {
    const next = pages.map((p, i) => (i === idx ? { ...p, rotation: (p.rotation + 90) % 360 } : p));
    onChange(next);
  };

  const duplicate = (idx: number) => {
    const p = pages[idx];
    const clone: GridPage = { ...p, uid: `${p.pageIndex}-${Date.now()}-${Math.random()}` };
    const next = [...pages];
    next.splice(idx + 1, 0, clone);
    onChange(next);
  };

  const remove = (idx: number) => {
    if (pages.length <= 1) return;
    onChange(pages.filter((_, i) => i !== idx));
  };

  const toggleSelect = (idx: number) => {
    onChange(pages.map((p, i) => (i === idx ? { ...p, selected: !p.selected } : p)));
  };

  if (loading && pages.length === 0) {
    return <p className="rounded-xl border border-line bg-surface p-5 text-sm text-mute">Rendering page thumbnails…</p>;
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
      {pages.map((p, idx) => (
        <div
          key={p.uid}
          onClick={() => mode === "select" && toggleSelect(idx)}
          className={`group relative flex flex-col rounded-xl border p-2 transition ${
            mode === "select" ? "cursor-pointer" : ""
          } ${p.selected ? "border-accent bg-accent/5 ring-2 ring-accent/30" : "border-line bg-surface"}`}
        >
          <div className="relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg bg-sunk">
            {p.thumbUrl ? (
              <img
                src={p.thumbUrl}
                alt={`Page ${p.pageIndex + 1}`}
                style={{ transform: `rotate(${p.rotation}deg)` }}
                className="max-h-full max-w-full object-contain transition-transform"
              />
            ) : (
              <span className="text-xs text-mute">Page {p.pageIndex + 1}</span>
            )}
            {mode === "select" && p.selected && (
              <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-accent-ink">
                <Check size={12} />
              </span>
            )}
          </div>

          <div className="mt-2 flex items-center justify-between gap-1 text-xs">
            <span className="font-medium text-mute">
              p.{p.pageIndex + 1}
              {p.rotation ? ` (${p.rotation}°)` : ""}
            </span>
            {mode === "organize" && (
              <div className="flex items-center gap-0.5">
                <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0} title="Move left" className="rounded p-1 hover:bg-sunk disabled:opacity-30">
                  <ArrowLeft size={12} />
                </button>
                <button type="button" onClick={() => move(idx, 1)} disabled={idx === pages.length - 1} title="Move right" className="rounded p-1 hover:bg-sunk disabled:opacity-30">
                  <ArrowRight size={12} />
                </button>
                <button type="button" onClick={() => rotate(idx)} title="Rotate 90°" className="rounded p-1 hover:bg-sunk">
                  <RotateCw size={12} />
                </button>
                <button type="button" onClick={() => duplicate(idx)} title="Duplicate" className="rounded p-1 hover:bg-sunk">
                  <Copy size={12} />
                </button>
                <button type="button" onClick={() => remove(idx)} disabled={pages.length <= 1} title="Delete" className="rounded p-1 text-red-500 hover:bg-sunk disabled:opacity-30">
                  <Trash2 size={12} />
                </button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
