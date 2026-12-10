import { useCallback, useEffect, useMemo, useState } from "react";
import { useDropzone } from "react-dropzone";
import { Link, useParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileText,
  Loader2,
  Monitor,
  Play,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { toolById } from "../data/tools";
import { useApp } from "../store/app";
import { recordBrowserHistory, runServerTool } from "../lib/api";
import { runBrowserTool, type OverlayItem } from "../lib/browserTools";
import { PdfViewer } from "../components/PdfViewer";
import { PageGrid, type GridPage } from "../components/PageGrid";
import { SignaturePad } from "../components/SignaturePad";

const MIME_MAP: Record<string, string[]> = {
  pdf: ["application/pdf"],
  doc: ["application/msword"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xls: ["application/vnd.ms-excel"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ppt: ["application/vnd.ms-powerpoint"],
  pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  png: ["image/png"],
  txt: ["text/plain"],
  md: ["text/markdown", "text/plain"],
  html: ["text/html"],
  htm: ["text/html"],
};

const MULTI_FILE_TOOLS = new Set([
  "merge-pdf",
  "images-to-pdf",
  "jpg-to-pdf",
  "png-to-pdf",
  "insert-pages",
  "batch-process",
]);

const PAGE_GRID_TOOLS = new Set([
  "organize-pdf",
  "delete-pages",
  "extract-pages",
  "rotate-pdf",
  "reorder-pages",
  "duplicate-pages",
]);

const INTERACTIVE_VIEWER_TOOLS = new Set([
  "add-text",
  "highlight-pdf",
  "draw-comment",
  "sign-pdf",
  "redact-pdf",
]);

const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ToolPage() {
  const { id = "" } = useParams();
  const tool = toolById(id);
  const tray = useApp((s) => s.tray);
  const pushRecent = useApp((s) => s.pushRecent);

  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{
    blob: Blob;
    filename: string;
    mediaType: string;
    preview: Record<string, unknown>;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  // Tool-specific options state
  const [gridPages, setGridPages] = useState<GridPage[]>([]);
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  const [drawings, setDrawings] = useState<Record<number, string>>({});

  const [splitMode, setSplitMode] = useState<"single" | "ranges">("single");
  const [pageRangeText, setPageRangeText] = useState("");
  const [rotateAngle, setRotateAngle] = useState(90);
  const [dupCopies, setDupCopies] = useState(1);
  const [insertAfter, setInsertAfter] = useState(0);

  const [compressLevel, setCompressLevel] = useState("medium");
  const [resizeSize, setResizeSize] = useState("A4");
  const [resizeOrient, setResizeOrient] = useState("auto");
  const [customW, setCustomW] = useState(210);
  const [customH, setCustomH] = useState(297);
  const [imgMaxDim, setImgMaxDim] = useState(1400);
  const [imgQuality, setImgQuality] = useState(72);
  const [grayMode, setGrayMode] = useState("full");

  const [imgPageSize, setImgPageSize] = useState("fit");
  const [rawTextInput, setRawTextInput] = useState("");
  const [webpageUrl, setWebpageUrl] = useState("");
  const [excelOrient, setExcelOrient] = useState("landscape");
  const [pdfImgScale, setPdfImgScale] = useState(2);

  // Edit / Watermark / Numbers / Header-Footer
  const [wmText, setWmText] = useState("CONFIDENTIAL");
  const [wmOpacity, setWmOpacity] = useState(0.25);
  const [wmAngle, setWmAngle] = useState(45);
  const [wmSize, setWmSize] = useState(44);
  const [wmColor, setWmColor] = useState("#0b7a75");
  const [pgNumFmt, setPgNumFmt] = useState("Page {page} of {total}");
  const [pgNumPos, setPgNumPos] = useState("bottom-center");
  const [pgNumStart, setPgNumStart] = useState(1);
  const [headerText, setHeaderText] = useState("");
  const [footerText, setFooterText] = useState("Page {page} of {total}");

  // Interactive overlay editor controls
  const [overlayKind, setOverlayKind] = useState<OverlayItem["kind"]>("text");
  const [overlayText, setOverlayText] = useState("Approved");
  const [overlayColor, setOverlayColor] = useState("#0b7a75");
  const [overlayFontSize, setOverlayFontSize] = useState(14);
  const [drawMode, setDrawMode] = useState<"draw" | "comment">("draw");
  const [drawWidth, setDrawWidth] = useState(3);
  const [signatureDataUrl, setSignatureDataUrl] = useState("");

  // Security
  const [password, setPassword] = useState("");
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowCopy, setAllowCopy] = useState(false);
  const [redactTerms, setRedactTerms] = useState("");
  const [redactPatterns, setRedactPatterns] = useState<string[]>([]);
  const [wmQuery, setWmQuery] = useState("");

  // Smart tools
  const [ocrLang, setOcrLang] = useState("en");
  const [forceOcr, setForceOcr] = useState(false);
  const [tableFmt, setTableFmt] = useState("csv");
  const [batchOp, setBatchOp] = useState("compress-pdf");
  const [sumSentences, setSumSentences] = useState(6);
  const [sumApiKey, setSumApiKey] = useState("");

  // Reset state and preload matching tray files when switching tool
  useEffect(() => {
    if (!tool) return;
    pushRecent(tool.id);
    const matching = tray.filter((f) => tool.accepts.includes(f.name.split(".").pop()?.toLowerCase() ?? ""));
    setFiles(MULTI_FILE_TOOLS.has(tool.id) ? matching : matching.slice(0, 1));
    setResult(null);
    setError("");
    setGridPages([]);
    setOverlays([]);
    setDrawings({});
    if (tool.id === "highlight-pdf") {
      setOverlayKind("highlight");
      setOverlayColor("#facc15");
    } else if (tool.id === "sign-pdf") {
      setOverlayKind("signature");
    } else if (tool.id === "add-text") {
      setOverlayKind("text");
      setOverlayColor("#0b7a75");
    } else if (tool.id === "redact-pdf") {
      setOverlayKind("rect");
      setOverlayColor("#000000");
    } else if (tool.id === "draw-comment") {
      setOverlayKind("comment");
    }
  }, [tool?.id]);

  const acceptObj = useMemo(() => {
    if (!tool || tool.accepts.length === 0) return undefined;
    const out: Record<string, string[]> = {};
    for (const ext of tool.accepts) {
      const mimes = MIME_MAP[ext] ?? ["application/octet-stream"];
      for (const m of mimes) {
        out[m] = [...(out[m] ?? []), `.${ext}`];
      }
    }
    return out;
  }, [tool]);

  const onDrop = useCallback(
    (accepted: File[]) => {
      if (!tool || accepted.length === 0) return;
      setError("");
      setResult(null);
      if (MULTI_FILE_TOOLS.has(tool.id)) setFiles((prev) => [...prev, ...accepted]);
      else setFiles([accepted[0]]);
    },
    [tool],
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept: acceptObj,
    multiple: tool ? MULTI_FILE_TOOLS.has(tool.id) : false,
    onDrop,
  });

  if (!tool) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
        <h1 className="font-display text-3xl font-bold">Tool not found</h1>
        <p className="mt-3 text-mute">
          There is no tool called “{id}”. Search for it from the top bar or{" "}
          <Link className="text-accent underline" to="/">
            browse all tools
          </Link>
          .
        </p>
      </div>
    );
  }

  const Icon = tool.icon;
  const allowTextArea = ["text-to-pdf", "markdown-to-pdf", "html-to-pdf"].includes(tool.id);
  const isUrlTool = tool.id === "webpage-to-pdf";
  const primaryPdf = files[0] && files[0].name.toLowerCase().endsWith(".pdf") ? files[0] : null;

  const moveFile = (idx: number, delta: number) => {
    const t = idx + delta;
    if (t < 0 || t >= files.length) return;
    const copy = [...files];
    const [item] = copy.splice(idx, 1);
    copy.splice(t, 0, item);
    setFiles(copy);
  };

  const handleAddBox = (box: { page: number; x: number; y: number; w: number; h: number }) => {
    if (tool.id === "sign-pdf" && !signatureDataUrl) {
      setError("Draw, type, or upload a signature first, then click/drag on the PDF page to place it.");
      return;
    }
    setError("");
    const kind =
      tool.id === "redact-pdf"
        ? "rect"
        : tool.id === "sign-pdf"
          ? "signature"
          : tool.id === "draw-comment"
            ? "comment"
            : overlayKind;
    setOverlays((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        page: box.page,
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
        text: overlayText,
        color: tool.id === "redact-pdf" ? "#000000" : overlayColor,
        fontSize: overlayFontSize,
        dataUrl: tool.id === "sign-pdf" ? signatureDataUrl : undefined,
      },
    ]);
  };

  const buildOptions = (): Record<string, unknown> => {
    switch (tool.id) {
      case "split-pdf":
        return { mode: splitMode, ranges: pageRangeText };
      case "organize-pdf":
        return { pageOps: gridPages.map((p) => ({ pageIndex: p.pageIndex, rotation: p.rotation })) };
      case "reorder-pages":
        return pageRangeText.trim()
          ? { order: pageRangeText }
          : { pageOps: gridPages.map((p) => ({ pageIndex: p.pageIndex, rotation: p.rotation })) };
      case "delete-pages": {
        const selected = gridPages.filter((p) => p.selected);
        if (selected.length > 0 && !pageRangeText.trim()) {
          const keep = gridPages.filter((p) => !p.selected);
          return { pageOps: keep.map((p) => ({ pageIndex: p.pageIndex, rotation: p.rotation })) };
        }
        return { pages: pageRangeText };
      }
      case "extract-pages": {
        const selected = gridPages.filter((p) => p.selected);
        if (selected.length > 0 && !pageRangeText.trim()) {
          return { pageOps: selected.map((p) => ({ pageIndex: p.pageIndex, rotation: p.rotation })) };
        }
        return { pages: pageRangeText };
      }
      case "rotate-pdf": {
        const selected = gridPages.filter((p) => p.selected);
        if (selected.length > 0 && !pageRangeText.trim()) {
          return {
            pageOps: gridPages.map((p) => ({
              pageIndex: p.pageIndex,
              rotation: p.selected ? rotateAngle : 0,
            })),
          };
        }
        return { angle: rotateAngle, pages: pageRangeText };
      }
      case "duplicate-pages": {
        const selectedIdx = gridPages.filter((p) => p.selected).map((p) => p.pageIndex + 1);
        return { pages: pageRangeText.trim() || selectedIdx.join(",") || "1", copies: dupCopies };
      }
      case "insert-pages":
        return { afterPage: insertAfter };
      case "jpg-to-pdf":
      case "png-to-pdf":
      case "images-to-pdf":
        return { pageSize: imgPageSize };
      case "text-to-pdf":
      case "markdown-to-pdf":
      case "html-to-pdf":
        return { text: rawTextInput };
      case "pdf-to-jpg":
      case "pdf-to-png":
        return { scale: pdfImgScale };
      case "add-watermark":
        return { text: wmText, opacity: wmOpacity, angle: wmAngle, fontSize: wmSize, color: wmColor };
      case "page-numbers":
        return { format: pgNumFmt, position: pgNumPos, start: pgNumStart };
      case "header-footer":
        return { header: headerText, footer: footerText };
      case "add-text":
      case "highlight-pdf":
      case "draw-comment":
      case "sign-pdf":
        return { overlays, drawings };
      case "compress-pdf":
        return { level: compressLevel };
      case "resize-pdf":
        return { page_size: resizeSize, orientation: resizeOrient, custom_width_mm: customW, custom_height_mm: customH };
      case "optimize-images":
        return { max_dim: imgMaxDim, quality: imgQuality };
      case "grayscale-pdf":
        return { mode: grayMode };
      case "excel-to-pdf":
        return { orientation: excelOrient };
      case "webpage-to-pdf":
        return { url: webpageUrl };
      case "protect-pdf":
        return { password, allow_print: allowPrint, allow_copy: allowCopy };
      case "unlock-pdf":
        return { password };
      case "redact-pdf":
        return {
          terms: redactTerms.split(",").map((s) => s.trim()).filter(Boolean),
          patterns: redactPatterns,
          boxes: overlays.map((o) => ({ page: o.page, x: o.x, y: o.y, w: o.w, h: o.h })),
        };
      case "remove-watermark":
        return { text_query: wmQuery, remove_annotations: true };
      case "ocr-pdf":
      case "image-to-text":
        return { lang: ocrLang, force_ocr: forceOcr };
      case "searchable-pdf":
        return { lang: ocrLang };
      case "extract-tables":
        return { format: tableFmt };
      case "batch-process":
        return { operation: batchOp, level: compressLevel, password, page_size: resizeSize };
      case "summarize":
        return { max_sentences: sumSentences, api_key: sumApiKey };
      default:
        return {};
    }
  };

  const handleRun = async () => {
    setError("");
    setResult(null);
    if (!isUrlTool && !allowTextArea && files.length === 0) {
      setError("Add at least one file to run this tool.");
      return;
    }
    if (allowTextArea && files.length === 0 && !rawTextInput.trim()) {
      setError("Upload a file or paste content below.");
      return;
    }
    if (isUrlTool && !webpageUrl.trim()) {
      setError("Enter a public http/https webpage URL.");
      return;
    }

    setBusy(true);
    try {
      const opts = buildOptions();
      if (tool.runs === "browser") {
        const res = await runBrowserTool(tool.id, files, opts);
        setResult(res);
        await recordBrowserHistory({
          tool_id: tool.id,
          input_names: files.map((f) => f.name),
          output_name: res.filename,
          output_size: res.blob.size,
        });
      } else {
        const { job, blob } = await runServerTool(tool.id, files, opts);
        setResult({
          blob,
          filename: job.filename,
          mediaType: job.media_type,
          preview: job.preview,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Processing failed.");
    } finally {
      setBusy(false);
    }
  };

  const previewText =
    (result?.preview?.text_preview as string) ||
    (result?.preview?.markdown_preview as string) ||
    (result?.preview?.html_preview as string) ||
    (result?.preview?.summary as string) ||
    "";

  const previewImages = (result?.preview?.images as Array<{ page: number; dataUrl: string; filename: string }>) || [];
  const previewTables = (result?.preview?.tables_preview as Array<{ page: number; table_index: number; rows: string[][] }>) || [];

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-mute hover:text-ink">
        <ArrowLeft size={14} /> All tools
      </Link>

      <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-sunk text-accent">
            <Icon size={24} />
          </span>
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{tool.name}</h1>
            <p className="mt-1 text-base text-mute">{tool.desc}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-mute">
          {tool.runs === "browser" ? (
            <>
              <Monitor size={14} className="text-accent" /> On your device (never uploaded)
            </>
          ) : (
            <>
              <Cpu size={14} className="text-accent" /> Secure server (deleted on download)
            </>
          )}
        </div>
      </div>

      {/* Input Area */}
      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {!isUrlTool && (
            <div
              {...getRootProps()}
              className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                isDragActive ? "border-accent bg-accent/5" : "border-line bg-surface hover:border-accent/60"
              }`}
            >
              <input {...getInputProps()} aria-label={`Upload files for ${tool.name}`} />
              <UploadCloud size={26} className="mx-auto text-accent" />
              <p className="mt-2 font-display text-base font-semibold">
                {isDragActive ? "Release to add files" : `Drop ${tool.accepts.map((x) => `.${x}`).join(", ")} here or click to browse`}
              </p>
              <p className="mt-1 text-xs text-mute">
                {MULTI_FILE_TOOLS.has(tool.id) ? "Multiple files supported (reorder below)." : "Select one file."}
              </p>
            </div>
          )}

          {isUrlTool && (
            <div className="rounded-2xl border border-line bg-surface p-5">
              <label className="block text-sm font-medium">Public webpage URL</label>
              <input
                type="url"
                value={webpageUrl}
                onChange={(e) => setWebpageUrl(e.target.value)}
                placeholder="https://example.com/article"
                className="mt-2 h-11 w-full rounded-xl border border-line bg-bg px-3 text-sm outline-none focus:border-accent"
              />
              <p className="mt-2 text-xs text-mute">Private/local network addresses are blocked for security.</p>
            </div>
          )}

          {allowTextArea && (
            <div className="rounded-2xl border border-line bg-surface p-4">
              <label className="block text-sm font-medium">Or paste / write content directly</label>
              <textarea
                rows={7}
                value={rawTextInput}
                onChange={(e) => setRawTextInput(e.target.value)}
                placeholder={
                  tool.id === "markdown-to-pdf"
                    ? "# Heading\n\nWrite **Markdown** here..."
                    : tool.id === "html-to-pdf"
                      ? "<h1>Title</h1><p>Paragraph here...</p>"
                      : "Type or paste plain text here..."
                }
                className="mt-2 w-full rounded-xl border border-line bg-bg p-3 font-mono text-xs outline-none focus:border-accent"
              />
            </div>
          )}

          {/* Selected files list */}
          {files.length > 0 && (
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="mb-2 flex items-center justify-between text-xs text-mute">
                <span>
                  {files.length} file{files.length > 1 ? "s" : ""} ready
                </span>
                <div className="flex gap-3">
                  <button type="button" onClick={open} className="text-accent hover:underline">
                    Add more
                  </button>
                  <button type="button" onClick={() => { setFiles([]); setResult(null); }} className="hover:text-ink hover:underline">
                    Clear
                  </button>
                </div>
              </div>
              <ul className="space-y-2">
                {files.map((f, idx) => (
                  <li key={`${f.name}-${f.size}-${idx}`} className="flex items-center gap-2 rounded-lg border border-line bg-bg px-3 py-2 text-sm">
                    <FileText size={15} className="shrink-0 text-accent" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className="text-xs text-mute">{fmtSize(f.size)}</span>
                    {MULTI_FILE_TOOLS.has(tool.id) && files.length > 1 && (
                      <>
                        <button type="button" onClick={() => moveFile(idx, -1)} disabled={idx === 0} className="rounded p-1 hover:bg-sunk disabled:opacity-30">
                          <ArrowUp size={13} />
                        </button>
                        <button type="button" onClick={() => moveFile(idx, 1)} disabled={idx === files.length - 1} className="rounded p-1 hover:bg-sunk disabled:opacity-30">
                          <ArrowDown size={13} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((_, j) => j !== idx))}
                      aria-label={`Remove ${f.name}`}
                      className="rounded p-1 text-mute hover:bg-sunk hover:text-red-500"
                    >
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Interactive Page Grid */}
          {primaryPdf && PAGE_GRID_TOOLS.has(tool.id) && (
            <div className="space-y-2">
              <p className="text-xs text-mute">
                {tool.id === "organize-pdf" || tool.id === "reorder-pages"
                  ? "Reorder, rotate, duplicate, or remove pages visually below."
                  : "Click pages below to select them, or type ranges in the options panel."}
              </p>
              <PageGrid
                file={primaryPdf}
                mode={tool.id === "organize-pdf" || tool.id === "reorder-pages" ? "organize" : "select"}
                pages={gridPages}
                onChange={setGridPages}
              />
            </div>
          )}

          {/* Interactive PDF Viewer */}
          {primaryPdf && !PAGE_GRID_TOOLS.has(tool.id) && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-mute">
                {INTERACTIVE_VIEWER_TOOLS.has(tool.id)
                  ? tool.id === "draw-comment" && drawMode === "draw"
                    ? "Draw directly on the page below."
                    : "Click or drag on the page below to place items."
                  : "Document preview"}
              </p>
              <PdfViewer
                source={primaryPdf}
                mode={
                  !INTERACTIVE_VIEWER_TOOLS.has(tool.id)
                    ? "view"
                    : tool.id === "draw-comment" && drawMode === "draw"
                      ? "draw"
                      : "box"
                }
                overlays={overlays}
                onAddBox={handleAddBox}
                onRemoveOverlay={(oid) => setOverlays((prev) => prev.filter((x) => x.id !== oid))}
                drawColor={overlayColor}
                drawWidth={drawWidth}
                drawings={drawings}
                onSaveDrawing={(pg, url) => setDrawings((prev) => ({ ...prev, [pg]: url }))}
              />
            </div>
          )}
        </div>

        {/* Right Options & Action Column */}
        <aside className="space-y-5">
          <div className="rounded-2xl border border-line bg-surface p-5 space-y-4">
            <h2 className="font-display text-lg font-semibold">Options</h2>

            {tool.id === "split-pdf" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Split mode</span>
                  <select value={splitMode} onChange={(e) => setSplitMode(e.target.value as "single" | "ranges")} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                    <option value="single">Every page as separate PDF (ZIP)</option>
                    <option value="ranges">Custom page ranges</option>
                  </select>
                </label>
                {splitMode === "ranges" && (
                  <label className="block">
                    <span className="text-xs text-mute">Ranges (separate multiple outputs with ;)</span>
                    <input type="text" value={pageRangeText} onChange={(e) => setPageRangeText(e.target.value)} placeholder="1-3; 4-6" className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                  </label>
                )}
              </div>
            )}

            {["delete-pages", "extract-pages", "rotate-pdf", "duplicate-pages", "reorder-pages"].includes(tool.id) && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">
                    {tool.id === "reorder-pages" ? "Custom page order (optional, e.g. 3,1,2)" : "Page numbers / ranges (optional if selected visually)"}
                  </span>
                  <input type="text" value={pageRangeText} onChange={(e) => setPageRangeText(e.target.value)} placeholder={tool.id === "reorder-pages" ? "3,1,2" : "1, 3-5"} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                </label>
                {tool.id === "rotate-pdf" && (
                  <label className="block">
                    <span className="text-xs text-mute">Rotation angle</span>
                    <select value={rotateAngle} onChange={(e) => setRotateAngle(Number(e.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                      <option value={90}>90° clockwise</option>
                      <option value={180}>180°</option>
                      <option value={270}>270° (90° counter-clockwise)</option>
                    </select>
                  </label>
                )}
                {tool.id === "duplicate-pages" && (
                  <label className="block">
                    <span className="text-xs text-mute">Extra copies per selected page</span>
                    <input type="number" min={1} max={5} value={dupCopies} onChange={(e) => setDupCopies(Number(e.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                  </label>
                )}
              </div>
            )}

            {tool.id === "insert-pages" && (
              <label className="block text-sm">
                <span className="text-xs text-mute">Insert 2nd PDF after page # (0 = beginning)</span>
                <input type="number" min={0} value={insertAfter} onChange={(e) => setInsertAfter(Number(e.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
              </label>
            )}

            {tool.id === "compress-pdf" && (
              <label className="block text-sm">
                <span className="text-xs text-mute">Compression level</span>
                <select value={compressLevel} onChange={(e) => setCompressLevel(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                  <option value="low">Low (lossless stream optimization)</option>
                  <option value="medium">Medium (balanced size & quality)</option>
                  <option value="high">High (strong image downsampling)</option>
                </select>
              </label>
            )}

            {tool.id === "resize-pdf" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Paper size</span>
                  <select value={resizeSize} onChange={(e) => setResizeSize(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                    {["A4", "Letter", "Legal", "A3", "A5", "Custom"].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                {resizeSize === "Custom" && (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-xs text-mute">Width (mm)</span>
                      <input type="number" value={customW} onChange={(e) => setCustomW(Number(e.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2" />
                    </label>
                    <label className="block">
                      <span className="text-xs text-mute">Height (mm)</span>
                      <input type="number" value={customH} onChange={(e) => setCustomH(Number(e.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2" />
                    </label>
                  </div>
                )}
                <label className="block">
                  <span className="text-xs text-mute">Orientation</span>
                  <select value={resizeOrient} onChange={(e) => setResizeOrient(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                    <option value="auto">Auto (keep page orientation)</option>
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </label>
              </div>
            )}

            {tool.id === "optimize-images" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Max image dimension: {imgMaxDim}px</span>
                  <input type="range" min={400} max={2400} step={100} value={imgMaxDim} onChange={(e) => setImgMaxDim(Number(e.target.value))} className="mt-1 w-full" />
                </label>
                <label className="block">
                  <span className="text-xs text-mute">JPEG quality: {imgQuality}%</span>
                  <input type="range" min={30} max={95} step={5} value={imgQuality} onChange={(e) => setImgQuality(Number(e.target.value))} className="mt-1 w-full" />
                </label>
              </div>
            )}

            {tool.id === "grayscale-pdf" && (
              <label className="block text-sm">
                <span className="text-xs text-mute">Mode</span>
                <select value={grayMode} onChange={(e) => setGrayMode(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                  <option value="full">Full document grayscale (vector + images)</option>
                  <option value="images_only">Embedded images only (keep vector text)</option>
                </select>
              </label>
            )}

            {["jpg-to-pdf", "png-to-pdf", "images-to-pdf"].includes(tool.id) && (
              <label className="block text-sm">
                <span className="text-xs text-mute">Page sizing</span>
                <select value={imgPageSize} onChange={(e) => setImgPageSize(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                  <option value="fit">Fit page to each image</option>
                  <option value="A4">A4 (with margin)</option>
                  <option value="Letter">Letter (with margin)</option>
                </select>
              </label>
            )}

            {tool.id === "excel-to-pdf" && (
              <label className="block text-sm">
                <span className="text-xs text-mute">Orientation</span>
                <select value={excelOrient} onChange={(e) => setExcelOrient(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                  <option value="landscape">Landscape (recommended for tables)</option>
                  <option value="portrait">Portrait</option>
                </select>
              </label>
            )}

            {["pdf-to-jpg", "pdf-to-png"].includes(tool.id) && (
              <label className="block text-sm">
                <span className="text-xs text-mute">Render resolution</span>
                <select value={pdfImgScale} onChange={(e) => setPdfImgScale(Number(e.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                  <option value={1}>Standard (1x / 72 DPI)</option>
                  <option value={1.5}>Medium (1.5x / 108 DPI)</option>
                  <option value={2}>High (2x / 144 DPI)</option>
                  <option value={3}>Ultra (3x / 216 DPI)</option>
                </select>
              </label>
            )}

            {tool.id === "add-watermark" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Watermark text</span>
                  <input type="text" value={wmText} onChange={(e) => setWmText(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-xs text-mute">Opacity ({Math.round(wmOpacity * 100)}%)</span>
                    <input type="range" min={0.08} max={0.8} step={0.05} value={wmOpacity} onChange={(e) => setWmOpacity(Number(e.target.value))} className="mt-1 w-full" />
                  </label>
                  <label className="block">
                    <span className="text-xs text-mute">Angle ({wmAngle}°)</span>
                    <input type="range" min={-60} max={60} step={5} value={wmAngle} onChange={(e) => setWmAngle(Number(e.target.value))} className="mt-1 w-full" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-xs text-mute">Font size</span>
                    <input type="number" min={14} max={120} value={wmSize} onChange={(e) => setWmSize(Number(e.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2" />
                  </label>
                  <label className="block">
                    <span className="text-xs text-mute">Color</span>
                    <input type="color" value={wmColor} onChange={(e) => setWmColor(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg p-1" />
                  </label>
                </div>
              </div>
            )}

            {tool.id === "page-numbers" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Format</span>
                  <select value={pgNumFmt} onChange={(e) => setPgNumFmt(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                    <option value="Page {page} of {total}">Page 1 of N</option>
                    <option value="{page} / {total}">1 / N</option>
                    <option value="{page}">1</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs text-mute">Position</span>
                  <select value={pgNumPos} onChange={(e) => setPgNumPos(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                    <option value="bottom-center">Bottom center</option>
                    <option value="bottom-right">Bottom right</option>
                    <option value="bottom-left">Bottom left</option>
                    <option value="top-center">Top center</option>
                    <option value="top-right">Top right</option>
                    <option value="top-left">Top left</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs text-mute">Starting number</span>
                  <input type="number" min={1} value={pgNumStart} onChange={(e) => setPgNumStart(Number(e.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                </label>
              </div>
            )}

            {tool.id === "header-footer" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Header text (supports &#123;page&#125;, &#123;total&#125;, &#123;date&#125;)</span>
                  <input type="text" value={headerText} onChange={(e) => setHeaderText(e.target.value)} placeholder="Internal Draft — {date}" className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                </label>
                <label className="block">
                  <span className="text-xs text-mute">Footer text</span>
                  <input type="text" value={footerText} onChange={(e) => setFooterText(e.target.value)} placeholder="Page {page} of {total}" className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                </label>
              </div>
            )}

            {tool.id === "add-text" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Placement tool</span>
                  <select value={overlayKind} onChange={(e) => setOverlayKind(e.target.value as OverlayItem["kind"])} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                    <option value="text">Text label</option>
                    <option value="rect">Rectangle outline</option>
                    <option value="circle">Circle / ellipse</option>
                  </select>
                </label>
                {overlayKind === "text" && (
                  <>
                    <label className="block">
                      <span className="text-xs text-mute">Text to place</span>
                      <input type="text" value={overlayText} onChange={(e) => setOverlayText(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                    </label>
                    <label className="block">
                      <span className="text-xs text-mute">Font size</span>
                      <input type="number" min={8} max={48} value={overlayFontSize} onChange={(e) => setOverlayFontSize(Number(e.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                    </label>
                  </>
                )}
                <label className="block">
                  <span className="text-xs text-mute">Color</span>
                  <input type="color" value={overlayColor} onChange={(e) => setOverlayColor(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg p-1" />
                </label>
                <p className="text-xs text-mute">{overlays.length} item(s) placed on document.</p>
              </div>
            )}

            {tool.id === "highlight-pdf" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Markup style</span>
                  <select value={overlayKind} onChange={(e) => setOverlayKind(e.target.value as OverlayItem["kind"])} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                    <option value="highlight">Highlight area</option>
                    <option value="underline">Underline</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs text-mute">Color</span>
                  <input type="color" value={overlayColor} onChange={(e) => setOverlayColor(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg p-1" />
                </label>
                <p className="text-xs text-mute">{overlays.length} markup(s) placed.</p>
              </div>
            )}

            {tool.id === "draw-comment" && (
              <div className="space-y-3 text-sm">
                <div className="flex gap-1.5 text-xs">
                  <button type="button" onClick={() => setDrawMode("draw")} className={`flex-1 rounded-lg py-1.5 font-medium ${drawMode === "draw" ? "bg-accent text-accent-ink" : "bg-bg text-mute"}`}>
                    Freehand pen
                  </button>
                  <button type="button" onClick={() => setDrawMode("comment")} className={`flex-1 rounded-lg py-1.5 font-medium ${drawMode === "comment" ? "bg-accent text-accent-ink" : "bg-bg text-mute"}`}>
                    Sticky note
                  </button>
                </div>
                {drawMode === "draw" ? (
                  <>
                    <label className="block">
                      <span className="text-xs text-mute">Stroke width ({drawWidth}px)</span>
                      <input type="range" min={1} max={10} value={drawWidth} onChange={(e) => setDrawWidth(Number(e.target.value))} className="mt-1 w-full" />
                    </label>
                    <label className="block">
                      <span className="text-xs text-mute">Pen color</span>
                      <input type="color" value={overlayColor} onChange={(e) => setOverlayColor(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg p-1" />
                    </label>
                  </>
                ) : (
                  <label className="block">
                    <span className="text-xs text-mute">Comment text (then click page)</span>
                    <input type="text" value={overlayText} onChange={(e) => setOverlayText(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                  </label>
                )}
              </div>
            )}

            {tool.id === "sign-pdf" && (
              <div className="space-y-3 text-sm">
                <SignaturePad value={signatureDataUrl} onChange={setSignatureDataUrl} />
                <p className="text-xs text-mute">
                  {signatureDataUrl ? "Now click or drag on the PDF page to place your signature." : "Create your signature above first."}
                </p>
              </div>
            )}

            {tool.id === "protect-pdf" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Password (AES-256 encryption)</span>
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={allowPrint} onChange={(e) => setAllowPrint(e.target.checked)} /> Allow printing
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} /> Allow copying text/images
                </label>
              </div>
            )}

            {tool.id === "unlock-pdf" && (
              <label className="block text-sm">
                <span className="text-xs text-mute">Current PDF password</span>
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
              </label>
            )}

            {tool.id === "redact-pdf" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Terms to permanently redact (comma-separated)</span>
                  <input type="text" value={redactTerms} onChange={(e) => setRedactTerms(e.target.value)} placeholder="Confidential, John Doe" className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                </label>
                <div>
                  <span className="text-xs text-mute">Auto-detect sensitive patterns</span>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-xs">
                    {[
                      ["email", "Emails"],
                      ["phone", "Phone numbers"],
                      ["ssn", "SSN"],
                      ["card", "Card numbers"],
                    ].map(([k, lbl]) => (
                      <label key={k} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={redactPatterns.includes(k)}
                          onChange={(e) =>
                            setRedactPatterns((prev) => (e.target.checked ? [...prev, k] : prev.filter((x) => x !== k)))
                          }
                        />
                        {lbl}
                      </label>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-mute">You can also drag boxes directly on the preview. ({overlays.length} visual box(es) marked)</p>
              </div>
            )}

            {tool.id === "remove-watermark" && (
              <label className="block text-sm">
                <span className="text-xs text-mute">Watermark text to remove (optional)</span>
                <input type="text" value={wmQuery} onChange={(e) => setWmQuery(e.target.value)} placeholder="DRAFT or CONFIDENTIAL" className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
              </label>
            )}

            {["ocr-pdf", "image-to-text", "searchable-pdf"].includes(tool.id) && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Document language</span>
                  <select value={ocrLang} onChange={(e) => setOcrLang(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                    <option value="en">English</option>
                    <option value="hi">Hindi / Devanagari</option>
                  </select>
                </label>
                {tool.id === "ocr-pdf" && (
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={forceOcr} onChange={(e) => setForceOcr(e.target.checked)} /> Force OCR even on pages with text
                  </label>
                )}
              </div>
            )}

            {tool.id === "extract-tables" && (
              <label className="block text-sm">
                <span className="text-xs text-mute">Export format</span>
                <select value={tableFmt} onChange={(e) => setTableFmt(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                  <option value="csv">CSV (or ZIP if multiple tables)</option>
                  <option value="xlsx">Excel (.xlsx)</option>
                  <option value="json">JSON</option>
                </select>
              </label>
            )}

            {tool.id === "batch-process" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Operation to run on all PDFs</span>
                  <select value={batchOp} onChange={(e) => setBatchOp(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                    <option value="compress-pdf">Compress PDFs</option>
                    <option value="grayscale-pdf">Convert to Grayscale</option>
                    <option value="remove-metadata">Remove Metadata</option>
                    <option value="flatten-pdf">Flatten Annotations/Forms</option>
                    <option value="resize-pdf">Resize to A4/Letter</option>
                    <option value="optimize-images">Optimize Images</option>
                    <option value="protect-pdf">Protect with Password</option>
                    <option value="pdf-to-text">Extract Text (.txt)</option>
                  </select>
                </label>
                {batchOp === "protect-pdf" && (
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password for all PDFs" className="h-9 w-full rounded-lg border border-line bg-bg px-3" />
                )}
                {batchOp === "resize-pdf" && (
                  <select value={resizeSize} onChange={(e) => setResizeSize(e.target.value)} className="h-9 w-full rounded-lg border border-line bg-bg px-2.5">
                    {["A4", "Letter", "Legal"].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                )}
              </div>
            )}

            {tool.id === "summarize" && (
              <div className="space-y-3 text-sm">
                <label className="block">
                  <span className="text-xs text-mute">Summary length: {sumSentences} sentences</span>
                  <input type="range" min={3} max={12} value={sumSentences} onChange={(e) => setSumSentences(Number(e.target.value))} className="mt-1 w-full" />
                </label>
                <label className="block">
                  <span className="text-xs text-mute">Optional AI API key (leave blank for built-in local summarizer)</span>
                  <input type="password" value={sumApiKey} onChange={(e) => setSumApiKey(e.target.value)} placeholder="Optional bearer key" className="mt-1 h-9 w-full rounded-lg border border-line bg-bg px-3" />
                </label>
              </div>
            )}

            {![
              "split-pdf", "delete-pages", "extract-pages", "rotate-pdf", "duplicate-pages", "reorder-pages",
              "insert-pages", "compress-pdf", "resize-pdf", "optimize-images", "grayscale-pdf",
              "jpg-to-pdf", "png-to-pdf", "images-to-pdf", "excel-to-pdf", "pdf-to-jpg", "pdf-to-png",
              "add-watermark", "page-numbers", "header-footer", "add-text", "highlight-pdf", "draw-comment",
              "sign-pdf", "protect-pdf", "unlock-pdf", "redact-pdf", "remove-watermark", "ocr-pdf",
              "image-to-text", "searchable-pdf", "extract-tables", "batch-process", "summarize",
            ].includes(tool.id) && (
              <p className="text-xs text-mute">Ready to run with default settings.</p>
            )}

            {error && (
              <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={handleRun}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent font-display text-sm font-semibold text-accent-ink transition hover:brightness-110 disabled:opacity-60"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Play size={15} />}
              {busy ? "Processing…" : `Run ${tool.name}`}
            </button>
          </div>
        </aside>
      </div>

      {/* Result Card & Output Previews */}
      {result && (
        <section className="mt-8 rounded-2xl border border-accent/40 bg-surface p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 size={24} className="text-accent" />
              <div>
                <h2 className="font-display text-xl font-bold">Done — {result.filename}</h2>
                <p className="text-xs text-mute">
                  Output size: {fmtSize(result.blob.size)}
                  {typeof result.preview.saved_percent === "number" && ` (${result.preview.saved_percent}% smaller)`}
                  {typeof result.preview.pages === "number" && ` · ${result.preview.pages} page(s)`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => downloadBlob(result.blob, result.filename)}
              className="flex h-10 items-center gap-2 rounded-xl bg-accent px-5 font-display text-sm font-semibold text-accent-ink hover:brightness-110"
            >
              <Download size={16} /> Download
            </button>
          </div>

          {/* Structured Preview Info */}
          {Object.keys(result.preview).length > 0 && !previewText && previewImages.length === 0 && previewTables.length === 0 && (
            <pre className="max-h-72 overflow-auto rounded-xl border border-line bg-bg p-4 text-xs">
              {JSON.stringify(result.preview, null, 2)}
            </pre>
          )}

          {/* Text / Markdown / Summary Preview */}
          {previewText && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-mute">
                  Preview {result.preview.mode ? `(${String(result.preview.mode)})` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(previewText);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                >
                  <Copy size={12} /> {copied ? "Copied" : "Copy text"}
                </button>
              </div>
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-bg p-4 text-xs leading-relaxed">
                {previewText}
              </pre>
            </div>
          )}

          {/* Rendered Image Gallery (pdf-to-jpg / pdf-to-png) */}
          {previewImages.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {previewImages.map((img) => (
                <div key={img.page} className="rounded-xl border border-line bg-bg p-2 text-center">
                  <img src={img.dataUrl} alt={`Page ${img.page}`} className="mx-auto max-h-44 rounded object-contain" />
                  <a href={img.dataUrl} download={img.filename} className="mt-2 inline-block text-xs font-medium text-accent hover:underline">
                    Page {img.page}
                  </a>
                </div>
              ))}
            </div>
          )}

          {/* Table Preview (extract-tables / pdf-to-csv) */}
          {previewTables.length > 0 && (
            <div className="space-y-4">
              {previewTables.map((tbl) => (
                <div key={`${tbl.page}-${tbl.table_index}`} className="overflow-auto rounded-xl border border-line bg-bg">
                  <p className="border-b border-line px-3 py-1.5 text-xs font-medium text-mute">
                    Page {tbl.page} — Table {tbl.table_index}
                  </p>
                  <table className="w-full text-left text-xs">
                    <tbody>
                      {tbl.rows.slice(0, 20).map((row, rIdx) => (
                        <tr key={rIdx} className={rIdx === 0 ? "bg-sunk font-semibold" : "border-t border-line"}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="px-3 py-1.5">{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}

          {/* PDF Output Preview */}
          {result.mediaType === "application/pdf" && (
            <div>
              <p className="mb-2 text-xs font-medium text-mute">Output preview</p>
              <PdfViewer source={result.blob} mode="view" />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
