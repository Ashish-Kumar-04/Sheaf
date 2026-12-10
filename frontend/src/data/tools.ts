import {
  Combine, Scissors, LayoutGrid, Trash2, FileOutput, RotateCw, ArrowDownUp, Copy, FilePlus2, FlipVertical2,
  Minimize2, Scaling, Wrench, Layers, EyeOff, Image, Contrast, Archive, FileText, FileSpreadsheet, Presentation,
  Globe, Code2, FileType, FileImage, Table, Lock, LockOpen, Droplets, Eraser, PenLine, Hash, PanelTop, Highlighter,
  MessageSquare, Type, ScanText, ScanLine, Search, Info, Files, Sparkles, Languages, Images, Brush, type LucideIcon,
} from "lucide-react";

export type CategoryId = "organize" | "optimize" | "to-pdf" | "from-pdf" | "edit" | "security" | "smart";
/** browser = the file never leaves the device; server = processed on the API and deleted afterwards */
export type Runs = "browser" | "server";

export interface Tool {
  id: string; name: string; desc: string; category: CategoryId; icon: LucideIcon;
  runs: Runs; stage: number; popular?: boolean; keywords?: string;
  /** file extensions the tool accepts, used by the hero dropzone suggestions */
  accepts: string[];
}

export const CATEGORIES: { id: CategoryId; name: string; blurb: string }[] = [
  { id: "organize", name: "Organize PDF", blurb: "Combine, split, and rearrange pages." },
  { id: "optimize", name: "Optimize PDF", blurb: "Make files smaller, cleaner, and easier to share." },
  { id: "to-pdf", name: "Convert to PDF", blurb: "Turn Office files, images, and web content into PDF." },
  { id: "from-pdf", name: "Convert from PDF", blurb: "Get editable Office files, images, and data out of a PDF." },
  { id: "edit", name: "Edit PDF", blurb: "Add text, marks, signatures, and page furniture." },
  { id: "security", name: "PDF Security", blurb: "Protect, unlock, and permanently redact." },
  { id: "smart", name: "OCR & Smart Tools", blurb: "Read scanned pages, pull out tables, and inspect documents." },
];

const P = ["pdf"], IMG = ["jpg", "jpeg", "png"];
const t = (id: string, name: string, desc: string, category: CategoryId, icon: LucideIcon, runs: Runs, stage: number, accepts: string[], extra: Partial<Tool> = {}): Tool =>
  ({ id, name, desc, category, icon, runs, stage, accepts, ...extra });

export const TOOLS: Tool[] = [
  t("merge-pdf", "Merge PDF", "Combine several PDFs into one file.", "organize", Combine, "browser", 4, P, { popular: true, keywords: "combine join" }),
  t("split-pdf", "Split PDF", "Divide a PDF by page ranges or into single pages.", "organize", Scissors, "browser", 4, P, { popular: true, keywords: "divide separate" }),
  t("organize-pdf", "Organize pages", "Drag pages into the order you want.", "organize", LayoutGrid, "browser", 4, P, { keywords: "reorder rearrange sort" }),
  t("delete-pages", "Delete pages", "Remove pages you don't need.", "organize", Trash2, "browser", 4, P),
  t("extract-pages", "Extract pages", "Save selected pages as a new PDF.", "organize", FileOutput, "browser", 4, P),
  t("rotate-pdf", "Rotate PDF", "Turn single pages or the whole document.", "organize", RotateCw, "browser", 4, P, { popular: true }),
  t("reorder-pages", "Reorder pages", "Change the page sequence visually.", "organize", ArrowDownUp, "browser", 4, P),
  t("duplicate-pages", "Duplicate pages", "Copy selected pages in place.", "organize", Copy, "browser", 4, P),
  t("insert-pages", "Insert pages", "Add pages from another PDF at any position.", "organize", FilePlus2, "browser", 4, P),
  t("reverse-pages", "Reverse pages", "Flip the page order front to back.", "organize", FlipVertical2, "browser", 4, P),

  t("compress-pdf", "Compress PDF", "Reduce file size while keeping text readable.", "optimize", Minimize2, "server", 4, P, { popular: true, keywords: "smaller reduce shrink" }),
  t("resize-pdf", "Resize PDF", "Change page dimensions or paper size.", "optimize", Scaling, "server", 4, P),
  t("repair-pdf", "Repair PDF", "Try to recover a damaged file.", "optimize", Wrench, "server", 4, P, { keywords: "fix corrupt broken" }),
  t("flatten-pdf", "Flatten PDF", "Merge annotations and form fields into the page.", "optimize", Layers, "server", 6, P),
  t("remove-metadata", "Remove metadata", "Strip author, dates, and hidden document info.", "optimize", EyeOff, "server", 6, P, { keywords: "privacy clean" }),
  t("optimize-images", "Optimize images", "Shrink embedded images only.", "optimize", Image, "server", 4, P),
  t("grayscale-pdf", "Grayscale PDF", "Convert all colors to grayscale.", "optimize", Contrast, "server", 4, P, { keywords: "black white" }),
  t("pdf-to-pdfa", "PDF to PDF/A", "Best-effort archival conversion with a validation report.", "optimize", Archive, "server", 9, P, { keywords: "archive" }),

  t("word-to-pdf", "Word to PDF", "Convert .doc and .docx files.", "to-pdf", FileText, "server", 5, ["doc", "docx"], { popular: true }),
  t("excel-to-pdf", "Excel to PDF", "Convert .xls and .xlsx files.", "to-pdf", FileSpreadsheet, "server", 5, ["xls", "xlsx"]),
  t("ppt-to-pdf", "PowerPoint to PDF", "Convert .ppt and .pptx files.", "to-pdf", Presentation, "server", 5, ["ppt", "pptx"]),
  t("jpg-to-pdf", "JPG to PDF", "Turn JPG images into a PDF.", "to-pdf", FileImage, "browser", 5, ["jpg", "jpeg"], { popular: true }),
  t("png-to-pdf", "PNG to PDF", "Turn PNG images into a PDF.", "to-pdf", FileImage, "browser", 5, ["png"]),
  t("images-to-pdf", "Images to one PDF", "Put many images into a single PDF.", "to-pdf", Images, "browser", 5, IMG),
  t("webpage-to-pdf", "Webpage to PDF", "Save a public web page as a PDF.", "to-pdf", Globe, "server", 9, []),
  t("html-to-pdf", "HTML to PDF", "Convert an HTML file to PDF.", "to-pdf", Code2, "browser", 5, ["html", "htm"]),
  t("text-to-pdf", "Text to PDF", "Convert plain text to PDF.", "to-pdf", Type, "browser", 5, ["txt"]),
  t("markdown-to-pdf", "Markdown to PDF", "Render Markdown as a formatted PDF.", "to-pdf", FileType, "browser", 5, ["md"]),

  t("pdf-to-word", "PDF to Word", "Get an editable .docx from a PDF.", "from-pdf", FileText, "server", 5, P, { popular: true }),
  t("pdf-to-excel", "PDF to Excel", "Pull tables into an .xlsx workbook.", "from-pdf", FileSpreadsheet, "server", 5, P),
  t("pdf-to-ppt", "PDF to PowerPoint", "Turn pages into slides.", "from-pdf", Presentation, "server", 5, P),
  t("pdf-to-jpg", "PDF to JPG", "Export each page as a JPG image.", "from-pdf", FileImage, "browser", 5, P, { popular: true }),
  t("pdf-to-png", "PDF to PNG", "Export each page as a PNG image.", "from-pdf", FileImage, "browser", 5, P),
  t("pdf-to-text", "PDF to Text", "Extract text as a .txt file.", "from-pdf", Type, "server", 5, P),
  t("pdf-to-html", "PDF to HTML", "Convert a PDF to an HTML page.", "from-pdf", Code2, "server", 5, P),
  t("pdf-to-markdown", "PDF to Markdown", "Extract content as Markdown.", "from-pdf", FileType, "server", 5, P),
  t("pdf-to-csv", "PDF to CSV", "Extract tabular data where tables can be detected.", "from-pdf", Table, "server", 7, P),

  t("add-text", "Add text & shapes", "Place text, images, and shapes on pages.", "edit", Type, "browser", 6, P, { keywords: "annotate editor" }),
  t("highlight-pdf", "Highlight & underline", "Mark up text in a PDF.", "edit", Highlighter, "browser", 6, P),
  t("draw-comment", "Draw & comment", "Sketch freehand and leave comments.", "edit", MessageSquare, "browser", 6, P, { keywords: "annotation notes" }),
  t("sign-pdf", "Sign PDF", "Draw, type, or upload a signature and place it.", "edit", PenLine, "browser", 6, P, { popular: true, keywords: "esign signature" }),
  t("add-watermark", "Add watermark", "Stamp text or an image across pages.", "edit", Droplets, "browser", 6, P),
  t("page-numbers", "Page numbers", "Insert customizable page numbering.", "edit", Hash, "browser", 6, P),
  t("header-footer", "Header & footer", "Add repeating text at the top or bottom.", "edit", PanelTop, "browser", 6, P),

  t("protect-pdf", "Protect PDF", "Lock a PDF with a password.", "security", Lock, "server", 6, P, { popular: true, keywords: "encrypt password" }),
  t("unlock-pdf", "Unlock PDF", "Remove a password you already know.", "security", LockOpen, "server", 6, P, { keywords: "decrypt" }),
  t("redact-pdf", "Redact PDF", "Permanently remove sensitive text and areas.", "security", Brush, "server", 6, P, { keywords: "censor blackout" }),
  t("remove-watermark", "Remove watermark", "For watermarks you have the right to remove.", "security", Eraser, "server", 6, P),

  t("ocr-pdf", "OCR", "Extract text from scans and images (English, Hindi).", "smart", ScanText, "server", 7, [...P, ...IMG], { popular: true, keywords: "scan text recognition hindi" }),
  t("image-to-text", "Image to text", "Read text out of a photo or screenshot.", "smart", ScanLine, "server", 7, IMG),
  t("searchable-pdf", "Searchable PDF", "Make scanned pages searchable and selectable.", "smart", Search, "server", 7, P),
  t("extract-tables", "Extract tables", "Find tables and export them.", "smart", Table, "server", 7, P),
  t("document-info", "Document info", "Page count, size, dimensions, and metadata.", "smart", Info, "browser", 3, P),
  t("batch-process", "Batch processing", "Run one operation on many files.", "smart", Files, "server", 7, P),
  t("summarize", "Smart summary", "Summarize a document. Needs a configured provider.", "smart", Sparkles, "server", 7, P),
  t("detect-language", "Detect language", "Identify the language of a document.", "smart", Languages, "server", 7, P),
];

export const toolById = (id: string) => TOOLS.find((x) => x.id === id);

export function searchTools(q: string): Tool[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  return TOOLS.map((tool) => {
    const hay = `${tool.name} ${tool.desc} ${tool.keywords ?? ""}`.toLowerCase();
    const score = tool.name.toLowerCase().startsWith(s) ? 3 : tool.name.toLowerCase().includes(s) ? 2 : hay.includes(s) ? 1 : 0;
    return { tool, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).map((x) => x.tool);
}

export function suggestForFiles(files: File[]): Tool[] {
  const exts = new Set(files.map((f) => f.name.split(".").pop()?.toLowerCase() ?? ""));
  const seen = TOOLS.filter((x) => x.accepts.some((e) => exts.has(e)));
  return seen.sort((a, b) => Number(!!b.popular) - Number(!!a.popular)).slice(0, 8);
}
