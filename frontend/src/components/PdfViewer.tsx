import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Trash2, ZoomIn, ZoomOut } from "lucide-react";
import { pdfjsLib } from "../lib/pdfSetup";
import type { OverlayItem } from "../lib/browserTools";

interface PdfViewerProps {
  source: File | Blob;
  mode?: "view" | "box" | "draw";
  overlays?: OverlayItem[];
  onAddBox?: (box: { page: number; x: number; y: number; w: number; h: number }) => void;
  onRemoveOverlay?: (id: string) => void;
  drawColor?: string;
  drawWidth?: number;
  drawings?: Record<number, string>;
  onSaveDrawing?: (page: number, dataUrl: string) => void;
  onPageCount?: (count: number) => void;
}

export function PdfViewer({
  source,
  mode = "view",
  overlays = [],
  onAddBox,
  onRemoveOverlay,
  drawColor = "#0b7a75",
  drawWidth = 3,
  drawings = {},
  onSaveDrawing,
  onPageCount,
}: PdfViewerProps) {
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1.1);
  const [error, setError] = useState("");
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurr, setDragCurr] = useState<{ x: number; y: number } | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError("");
    setPage(1);
    (async () => {
      try {
        const bytes = new Uint8Array(await source.arrayBuffer());
        const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
        if (cancelled) return;
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        onPageCount?.(doc.numPages);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not preview PDF.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source]);

  useEffect(() => {
    let cancelled = false;
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || page < 1 || page > doc.numPages) return;

    (async () => {
      try {
        const p = await doc.getPage(page);
        if (cancelled) return;
        const vp = p.getViewport({ scale });
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        await p.render({ canvasContext: ctx, canvas, viewport: vp }).promise;

        // Sync freehand canvas size & restore any saved drawing for this page
        const dCanvas = drawCanvasRef.current;
        if (dCanvas) {
          dCanvas.width = canvas.width;
          dCanvas.height = canvas.height;
          const dctx = dCanvas.getContext("2d");
          if (dctx) {
            dctx.clearRect(0, 0, dCanvas.width, dCanvas.height);
            const saved = drawings[page];
            if (saved) {
              const img = new Image();
              img.onload = () => dctx.drawImage(img, 0, 0, dCanvas.width, dCanvas.height);
              img.src = saved;
            }
          }
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to render page.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [numPages, page, scale, drawings]);

  const relPos = (e: React.PointerEvent<HTMLElement>) => {
    const el = wrapRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode === "box") {
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = relPos(e);
      setDragStart(pt);
      setDragCurr(pt);
    } else if (mode === "draw" && drawCanvasRef.current) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const dc = drawCanvasRef.current;
      const r = dc.getBoundingClientRect();
      const ctx = dc.getContext("2d");
      if (!ctx) return;
      ctx.strokeStyle = drawColor;
      ctx.lineWidth = drawWidth;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(((e.clientX - r.left) / r.width) * dc.width, ((e.clientY - r.top) / r.height) * dc.height);
      setIsDrawing(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode === "box" && dragStart) {
      setDragCurr(relPos(e));
    } else if (mode === "draw" && isDrawing && drawCanvasRef.current) {
      const dc = drawCanvasRef.current;
      const r = dc.getBoundingClientRect();
      const ctx = dc.getContext("2d");
      if (!ctx) return;
      ctx.lineTo(((e.clientX - r.left) / r.width) * dc.width, ((e.clientY - r.top) / r.height) * dc.height);
      ctx.stroke();
    }
  };

  const handlePointerUp = () => {
    if (mode === "box" && dragStart && dragCurr) {
      const x = Math.min(dragStart.x, dragCurr.x);
      const y = Math.min(dragStart.y, dragCurr.y);
      const w = Math.abs(dragCurr.x - dragStart.x);
      const h = Math.abs(dragCurr.y - dragStart.y);
      // Allow click placement with sensible default box if drag was tiny
      onAddBox?.({
        page,
        x,
        y,
        w: w < 0.02 ? 0.22 : w,
        h: h < 0.02 ? 0.06 : h,
      });
      setDragStart(null);
      setDragCurr(null);
    } else if (mode === "draw" && isDrawing && drawCanvasRef.current) {
      setIsDrawing(false);
      onSaveDrawing?.(page, drawCanvasRef.current.toDataURL("image/png"));
    }
  };

  if (error) {
    return <div className="rounded-xl border border-line bg-surface p-4 text-sm text-mute">{error}</div>;
  }

  const pageOverlays = overlays.filter((o) => o.page === page);

  return (
    <div className="rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2 text-sm">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            aria-label="Previous page"
            className="rounded-lg border border-line p-1.5 disabled:opacity-40 hover:bg-sunk"
          >
            <ChevronLeft size={15} />
          </button>
          <span className="px-2 text-xs text-mute">
            Page <strong className="text-ink">{page}</strong> of {numPages || "?"}
          </span>
          <button
            type="button"
            disabled={page >= numPages}
            onClick={() => setPage((p) => Math.min(numPages, p + 1))}
            aria-label="Next page"
            className="rounded-lg border border-line p-1.5 disabled:opacity-40 hover:bg-sunk"
          >
            <ChevronRight size={15} />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.6, +(s - 0.15).toFixed(2)))}
            aria-label="Zoom out"
            className="rounded-lg border border-line p-1.5 hover:bg-sunk"
          >
            <ZoomOut size={15} />
          </button>
          <span className="w-12 text-center text-xs text-mute">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.2, +(s + 0.15).toFixed(2)))}
            aria-label="Zoom in"
            className="rounded-lg border border-line p-1.5 hover:bg-sunk"
          >
            <ZoomIn size={15} />
          </button>
        </div>
      </div>

      <div className="flex max-h-[620px] justify-center overflow-auto bg-sunk/60 p-4">
        <div
          ref={wrapRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className={`relative inline-block shadow-md ${mode !== "view" ? "cursor-crosshair select-none touch-none" : ""}`}
        >
          <canvas ref={canvasRef} className="block max-w-full bg-white" />
          <canvas
            ref={drawCanvasRef}
            className={`pointer-events-none absolute inset-0 h-full w-full ${mode === "draw" ? "" : "opacity-95"}`}
          />

          {pageOverlays.map((ov) => (
            <div
              key={ov.id}
              style={{
                left: `${ov.x * 100}%`,
                top: `${ov.y * 100}%`,
                width: `${ov.w * 100}%`,
                height: `${ov.h * 100}%`,
                borderColor: ov.color || "#0b7a75",
                backgroundColor:
                  ov.kind === "highlight"
                    ? `${ov.color || "#facc15"}55`
                    : ov.kind === "comment"
                      ? "#fef08acc"
                      : ov.kind === "rect" && ov.color === "#000000"
                        ? "#000000bb"
                        : "transparent",
              }}
              className="group absolute flex items-center justify-center border-2 text-xs font-medium text-ink"
            >
              {ov.kind === "signature" && ov.dataUrl && (
                <img src={ov.dataUrl} alt="Signature" className="h-full w-full object-contain" />
              )}
              {(ov.kind === "text" || ov.kind === "comment") && (
                <span className="truncate px-1" style={{ color: ov.kind === "comment" ? "#111" : ov.color }}>
                  {ov.text}
                </span>
              )}
              {onRemoveOverlay && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveOverlay(ov.id);
                  }}
                  aria-label="Remove item"
                  className="absolute -right-2 -top-2 hidden rounded-full bg-red-600 p-1 text-white shadow group-hover:block"
                >
                  <Trash2 size={10} />
                </button>
              )}
            </div>
          ))}

          {dragStart && dragCurr && (
            <div
              style={{
                left: `${Math.min(dragStart.x, dragCurr.x) * 100}%`,
                top: `${Math.min(dragStart.y, dragCurr.y) * 100}%`,
                width: `${Math.abs(dragCurr.x - dragStart.x) * 100}%`,
                height: `${Math.abs(dragCurr.y - dragStart.y) * 100}%`,
              }}
              className="pointer-events-none absolute border-2 border-dashed border-accent bg-accent/15"
            />
          )}
        </div>
      </div>
    </div>
  );
}
