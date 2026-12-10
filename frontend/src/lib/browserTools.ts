import JSZip from "jszip";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { pdfjsLib } from "./pdfSetup";

export interface BrowserResult {
  blob: Blob;
  filename: string;
  mediaType: string;
  preview: Record<string, unknown>;
}

export interface PageOp {
  pageIndex: number; // 0-based
  rotation: number; // 0, 90, 180, 270
}

export interface OverlayItem {
  id: string;
  kind: "text" | "rect" | "circle" | "highlight" | "underline" | "signature" | "comment" | "image";
  page: number; // 1-based
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized from top
  w: number; // 0..1
  h: number; // 0..1
  text?: string;
  color?: string;
  fontSize?: number;
  opacity?: number;
  dataUrl?: string;
}

const stem = (name: string) => name.replace(/\.[^.]+$/, "") || "document";

function hexToRgb(hex: string) {
  const clean = (hex || "#0b7a75").replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0");
  const n = parseInt(full.slice(0, 6), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export function parsePageRanges(spec: string, totalPages: number): number[] {
  const raw = spec.trim();
  if (!raw) return Array.from({ length: totalPages }, (_, i) => i);
  const indices: number[] = [];
  for (const part of raw.split(",")) {
    const s = part.trim();
    if (!s) continue;
    const m = /^(\d+)\s*-\s*(\d+)$/.exec(s);
    if (m) {
      const a = Math.max(1, Math.min(totalPages, parseInt(m[1], 10)));
      const b = Math.max(1, Math.min(totalPages, parseInt(m[2], 10)));
      const step = a <= b ? 1 : -1;
      for (let p = a; step > 0 ? p <= b : p >= b; p += step) indices.push(p - 1);
    } else if (/^\d+$/.test(s)) {
      const p = parseInt(s, 10);
      if (p >= 1 && p <= totalPages) indices.push(p - 1);
    }
  }
  return indices;
}

async function loadPdfLib(file: File): Promise<PDFDocument> {
  const buf = await file.arrayBuffer();
  return PDFDocument.load(buf, { ignoreEncryption: false });
}

async function imageFileToPngOrJpgBytes(file: File): Promise<{ kind: "jpg" | "png"; bytes: Uint8Array }> {
  const lower = file.name.toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
    if (buf[0] === 0xff && buf[1] === 0xd8) return { kind: "jpg", bytes: buf };
  }
  if (lower.endsWith(".png")) {
    if (buf[0] === 0x89 && buf[1] === 0x50) return { kind: "png", bytes: buf };
  }
  // Canvas normalization fallback
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0);
  const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), "image/png"));
  return { kind: "png", bytes: new Uint8Array(await blob.arrayBuffer()) };
}

function wrapTextLines(text: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r\n/g, "\n").split("\n")) {
    if (!para.trim()) {
      out.push("");
      continue;
    }
    const words = para.split(/\s+/);
    let line = "";
    for (const w of words) {
      if ((line + " " + w).trim().length > maxChars) {
        if (line) out.push(line);
        line = w;
      } else {
        line = line ? `${line} ${w}` : w;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

// WinAnsi safe sanitizer for pdf-lib standard fonts
function safeWinAnsi(str: string): string {
  return str.replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");
}

async function renderParagraphsToPdf(
  blocks: Array<{ text: string; size: number; bold?: boolean; indent?: number; spaceAfter?: number; color?: [number, number, number] }>,
  pageSize: "A4" | "Letter" = "A4",
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  const dims: [number, number] = pageSize === "Letter" ? [612, 792] : [595.28, 841.89];
  const margin = 50;
  let page = doc.addPage(dims);
  let y = dims[1] - margin;

  for (const blk of blocks) {
    const font = blk.bold ? boldFont : regular;
    const indent = blk.indent ?? 0;
    const usableW = dims[0] - margin * 2 - indent;
    const approxCharW = blk.size * 0.52;
    const maxChars = Math.max(20, Math.floor(usableW / approxCharW));
    const lines = wrapTextLines(safeWinAnsi(blk.text), maxChars);
    const lineH = blk.size * 1.42;

    for (const ln of lines) {
      if (y - lineH < margin) {
        page = doc.addPage(dims);
        y = dims[1] - margin;
      }
      if (ln) {
        const [r, g, b] = blk.color ?? [0.1, 0.12, 0.16];
        page.drawText(ln, {
          x: margin + indent,
          y: y - blk.size,
          size: blk.size,
          font,
          color: rgb(r, g, b),
        });
      }
      y -= lineH;
    }
    y -= blk.spaceAfter ?? 6;
  }
  return doc.save();
}

export async function runBrowserTool(
  toolId: string,
  files: File[],
  options: Record<string, unknown>,
): Promise<BrowserResult> {
  // 1. Merge PDF
  if (toolId === "merge-pdf") {
    if (files.length < 2) throw new Error("Select at least 2 PDF files to merge.");
    const merged = await PDFDocument.create();
    let totalPages = 0;
    for (const f of files) {
      const src = await loadPdfLib(f);
      const copied = await merged.copyPages(src, src.getPageIndices());
      for (const p of copied) merged.addPage(p);
      totalPages += copied.length;
    }
    const bytes = await merged.save();
    return {
      blob: new Blob([bytes], { type: "application/pdf" }),
      filename: "merged.pdf",
      mediaType: "application/pdf",
      preview: { files: files.length, pages: totalPages },
    };
  }

  // 2. Split PDF
  if (toolId === "split-pdf") {
    const file = files[0];
    if (!file) throw new Error("Choose a PDF file.");
    const src = await loadPdfLib(file);
    const total = src.getPageCount();
    const mode = String(options.mode ?? "single");

    if (mode === "ranges") {
      const rangesText = String(options.ranges ?? "1-" + total);
      const groups = rangesText.split(";").map((s) => s.trim()).filter(Boolean);
      if (groups.length <= 1) {
        const idx = parsePageRanges(rangesText, total);
        if (idx.length === 0) throw new Error("No valid page numbers in range.");
        const out = await PDFDocument.create();
        const copied = await out.copyPages(src, idx);
        copied.forEach((p) => out.addPage(p));
        const bytes = await out.save();
        return {
          blob: new Blob([bytes], { type: "application/pdf" }),
          filename: `${stem(file.name)}_split.pdf`,
          mediaType: "application/pdf",
          preview: { pages: copied.length, groups: 1 },
        };
      }
      const zip = new JSZip();
      for (let g = 0; g < groups.length; g++) {
        const idx = parsePageRanges(groups[g], total);
        if (idx.length === 0) continue;
        const out = await PDFDocument.create();
        const copied = await out.copyPages(src, idx);
        copied.forEach((p) => out.addPage(p));
        zip.file(`${stem(file.name)}_part_${g + 1}.pdf`, await out.save());
      }
      const zblob = await zip.generateAsync({ type: "blob" });
      return {
        blob: zblob,
        filename: `${stem(file.name)}_split.zip`,
        mediaType: "application/zip",
        preview: { groups: groups.length, total_pages: total },
      };
    }

    // Single pages into ZIP
    const zip = new JSZip();
    for (let i = 0; i < total; i++) {
      const out = await PDFDocument.create();
      const [p] = await out.copyPages(src, [i]);
      out.addPage(p);
      zip.file(`${stem(file.name)}_page_${String(i + 1).padStart(3, "0")}.pdf`, await out.save());
    }
    const zblob = await zip.generateAsync({ type: "blob" });
    return {
      blob: zblob,
      filename: `${stem(file.name)}_pages.zip`,
      mediaType: "application/zip",
      preview: { pages: total, files_created: total },
    };
  }

  // 3. Organize / Delete / Extract / Rotate / Reorder / Duplicate / Reverse pages
  if (
    ["organize-pdf", "delete-pages", "extract-pages", "rotate-pdf", "reorder-pages", "duplicate-pages", "reverse-pages"].includes(toolId)
  ) {
    const file = files[0];
    if (!file) throw new Error("Choose a PDF file.");
    const src = await loadPdfLib(file);
    const total = src.getPageCount();
    let ops: PageOp[] = Array.isArray(options.pageOps) ? (options.pageOps as PageOp[]) : [];

    if (toolId === "reverse-pages") {
      ops = Array.from({ length: total }, (_, i) => ({ pageIndex: total - 1 - i, rotation: 0 }));
    } else if (toolId === "rotate-pdf" && ops.length === 0) {
      const angle = Number(options.angle ?? 90);
      const selected = parsePageRanges(String(options.pages ?? ""), total);
      const selSet = new Set(selected);
      ops = Array.from({ length: total }, (_, i) => ({
        pageIndex: i,
        rotation: selSet.has(i) ? angle : 0,
      }));
    } else if (toolId === "delete-pages" && ops.length === 0) {
      const toRemove = new Set(parsePageRanges(String(options.pages ?? ""), total));
      if (toRemove.size === 0) throw new Error("Select at least one page to delete.");
      ops = Array.from({ length: total }, (_, i) => ({ pageIndex: i, rotation: 0 })).filter((o) => !toRemove.has(o.pageIndex));
    } else if (toolId === "extract-pages" && ops.length === 0) {
      const toKeep = parsePageRanges(String(options.pages ?? ""), total);
      if (toKeep.length === 0) throw new Error("Select at least one page to extract.");
      ops = toKeep.map((i) => ({ pageIndex: i, rotation: 0 }));
    } else if (toolId === "duplicate-pages" && ops.length === 0) {
      const dupSet = new Set(parsePageRanges(String(options.pages ?? "1"), total));
      const copies = Math.max(1, Math.min(5, Number(options.copies ?? 1)));
      ops = [];
      for (let i = 0; i < total; i++) {
        ops.push({ pageIndex: i, rotation: 0 });
        if (dupSet.has(i)) {
          for (let c = 0; c < copies; c++) ops.push({ pageIndex: i, rotation: 0 });
        }
      }
    } else if (toolId === "reorder-pages" && ops.length === 0 && options.order) {
      const seq = parsePageRanges(String(options.order), total);
      if (seq.length === 0) throw new Error("Enter a valid page sequence (e.g. 3,1,2).");
      ops = seq.map((i) => ({ pageIndex: i, rotation: 0 }));
    }

    if (ops.length === 0) throw new Error("No pages left in output.");
    const out = await PDFDocument.create();
    const indices = ops.map((o) => o.pageIndex);
    const copied = await out.copyPages(src, indices);
    copied.forEach((p, idx) => {
      const rot = ops[idx].rotation || 0;
      if (rot !== 0) {
        const cur = p.getRotation().angle;
        p.setRotation(degrees((cur + rot) % 360));
      }
      out.addPage(p);
    });
    const bytes = await out.save();
    return {
      blob: new Blob([bytes], { type: "application/pdf" }),
      filename: `${stem(file.name)}_${toolId.replace("-pdf", "").replace("-pages", "")}.pdf`,
      mediaType: "application/pdf",
      preview: { pages: out.getPageCount(), source_pages: total },
    };
  }

  // 4. Insert pages
  if (toolId === "insert-pages") {
    if (files.length < 2) throw new Error("Upload a base PDF and at least one PDF to insert.");
    const baseDoc = await loadPdfLib(files[0]);
    const insertDoc = await loadPdfLib(files[1]);
    const out = await PDFDocument.create();
    const afterPage = Math.max(0, Math.min(baseDoc.getPageCount(), Number(options.afterPage ?? baseDoc.getPageCount())));

    const basePages = await out.copyPages(baseDoc, baseDoc.getPageIndices());
    const insPages = await out.copyPages(insertDoc, insertDoc.getPageIndices());

    for (let i = 0; i < afterPage; i++) out.addPage(basePages[i]);
    for (const ip of insPages) out.addPage(ip);
    for (let i = afterPage; i < basePages.length; i++) out.addPage(basePages[i]);

    const bytes = await out.save();
    return {
      blob: new Blob([bytes], { type: "application/pdf" }),
      filename: `${stem(files[0].name)}_inserted.pdf`,
      mediaType: "application/pdf",
      preview: { pages: out.getPageCount(), inserted_pages: insPages.length, after_page: afterPage },
    };
  }

  // 5. Images to PDF (jpg-to-pdf, png-to-pdf, images-to-pdf)
  if (["jpg-to-pdf", "png-to-pdf", "images-to-pdf"].includes(toolId)) {
    if (files.length === 0) throw new Error("Choose at least one image.");
    const doc = await PDFDocument.create();
    const pageSize = String(options.pageSize ?? "fit");
    const margin = Number(options.margin ?? 20);

    for (const f of files) {
      const { kind, bytes } = await imageFileToPngOrJpgBytes(f);
      const embedded = kind === "jpg" ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
      const iw = embedded.width;
      const ih = embedded.height;

      let pw = iw;
      let ph = ih;
      if (pageSize === "A4") [pw, ph] = iw > ih ? [841.89, 595.28] : [595.28, 841.89];
      else if (pageSize === "Letter") [pw, ph] = iw > ih ? [792, 612] : [612, 792];

      const page = doc.addPage([pw, ph]);
      if (pageSize === "fit") {
        page.drawImage(embedded, { x: 0, y: 0, width: pw, height: ph });
      } else {
        const availW = pw - margin * 2;
        const availH = ph - margin * 2;
        const scale = Math.min(availW / iw, availH / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        page.drawImage(embedded, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
      }
    }
    const bytes = await doc.save();
    return {
      blob: new Blob([bytes], { type: "application/pdf" }),
      filename: `${stem(files[0].name)}.pdf`,
      mediaType: "application/pdf",
      preview: { pages: doc.getPageCount(), images: files.length },
    };
  }

  // 6. Text to PDF
  if (toolId === "text-to-pdf") {
    const rawText = files[0] ? await files[0].text() : String(options.text ?? "");
    if (!rawText.trim()) throw new Error("Provide a .txt file or enter text.");
    const fontSize = Math.max(8, Math.min(20, Number(options.fontSize ?? 11)));
    const pageSize = (options.pageSize === "Letter" ? "Letter" : "A4") as "A4" | "Letter";
    const bytes = await renderParagraphsToPdf([{ text: rawText, size: fontSize, spaceAfter: 0 }], pageSize);
    return {
      blob: new Blob([bytes], { type: "application/pdf" }),
      filename: `${files[0] ? stem(files[0].name) : "text"}.pdf`,
      mediaType: "application/pdf",
      preview: { characters: rawText.length },
    };
  }

  // 7. Markdown / HTML to PDF
  if (toolId === "markdown-to-pdf" || toolId === "html-to-pdf") {
    const rawInput = files[0] ? await files[0].text() : String(options.text ?? "");
    if (!rawInput.trim()) throw new Error("Provide a file or paste content.");
    const rawHtml = toolId === "markdown-to-pdf" ? (marked.parse(rawInput) as string) : rawInput;
    const cleanHtml = DOMPurify.sanitize(rawHtml);
    const parser = new DOMParser();
    const dom = parser.parseFromString(cleanHtml, "text/html");
    const blocks: Array<{ text: string; size: number; bold?: boolean; indent?: number; spaceAfter?: number; color?: [number, number, number] }> = [];

    const walk = (node: Element) => {
      const tag = node.tagName.toLowerCase();
      if (tag === "h1") blocks.push({ text: node.textContent || "", size: 20, bold: true, spaceAfter: 10, color: [0.05, 0.2, 0.25] });
      else if (tag === "h2") blocks.push({ text: node.textContent || "", size: 16, bold: true, spaceAfter: 8 });
      else if (tag === "h3" || tag === "h4") blocks.push({ text: node.textContent || "", size: 13, bold: true, spaceAfter: 6 });
      else if (tag === "li") blocks.push({ text: "• " + (node.textContent || "").trim(), size: 11, indent: 14, spaceAfter: 4 });
      else if (tag === "pre" || tag === "blockquote") blocks.push({ text: node.textContent || "", size: 10, indent: 16, spaceAfter: 8, color: [0.25, 0.3, 0.36] });
      else if (tag === "p" || tag === "tr") {
        const txt = (node.textContent || "").trim();
        if (txt) blocks.push({ text: txt, size: 11, spaceAfter: 7 });
      } else {
        for (const child of Array.from(node.children)) walk(child);
      }
    };
    walk(dom.body);
    if (blocks.length === 0) blocks.push({ text: dom.body.textContent || rawInput, size: 11, spaceAfter: 6 });
    const bytes = await renderParagraphsToPdf(blocks, options.pageSize === "Letter" ? "Letter" : "A4");
    return {
      blob: new Blob([bytes], { type: "application/pdf" }),
      filename: `${files[0] ? stem(files[0].name) : "document"}.pdf`,
      mediaType: "application/pdf",
      preview: { blocks: blocks.length },
    };
  }

  // 8. PDF to JPG / PNG
  if (toolId === "pdf-to-jpg" || toolId === "pdf-to-png") {
    const file = files[0];
    if (!file) throw new Error("Choose a PDF file.");
    const scale = Number(options.scale ?? 2);
    const quality = Number(options.quality ?? 0.9);
    const mime = toolId === "pdf-to-jpg" ? "image/jpeg" : "image/png";
    const ext = toolId === "pdf-to-jpg" ? "jpg" : "png";

    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjsLib.getDocument({ data }).promise;
    const zip = new JSZip();
    const images: Array<{ page: number; dataUrl: string; filename: string }> = [];

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext("2d")!;
      await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
      const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), mime, quality));
      const fname = `${stem(file.name)}_page_${String(p).padStart(3, "0")}.${ext}`;
      zip.file(fname, await blob.arrayBuffer());
      if (p <= 12) images.push({ page: p, dataUrl: canvas.toDataURL(mime, 0.75), filename: fname });
    }

    if (pdf.numPages === 1) {
      const firstFile = Object.values(zip.files)[0];
      const oneBlob = await firstFile.async("blob");
      return {
        blob: oneBlob,
        filename: `${stem(file.name)}_page_001.${ext}`,
        mediaType: mime,
        preview: { pages: 1, images },
      };
    }

    const zblob = await zip.generateAsync({ type: "blob" });
    return {
      blob: zblob,
      filename: `${stem(file.name)}_${ext}.zip`,
      mediaType: "application/zip",
      preview: { pages: pdf.numPages, images },
    };
  }

  // 9. Edit tools (add-text, highlight-pdf, draw-comment, sign-pdf, add-watermark, page-numbers, header-footer)
  if (["add-text", "highlight-pdf", "draw-comment", "sign-pdf", "add-watermark", "page-numbers", "header-footer"].includes(toolId)) {
    const file = files[0];
    if (!file) throw new Error("Choose a PDF file.");
    const doc = await loadPdfLib(file);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const pages = doc.getPages();
    const total = pages.length;

    if (toolId === "add-watermark") {
      const wmText = String(options.text ?? "CONFIDENTIAL");
      const size = Number(options.fontSize ?? 44);
      const opacity = Number(options.opacity ?? 0.25);
      const angle = Number(options.angle ?? 45);
      const color = hexToRgb(String(options.color ?? "#0b7a75"));
      for (const p of pages) {
        const { width, height } = p.getSize();
        const tw = bold.widthOfTextAtSize(safeWinAnsi(wmText), size);
        p.drawText(safeWinAnsi(wmText), {
          x: width / 2 - tw / 2.6,
          y: height / 2 - size / 2,
          size,
          font: bold,
          color,
          opacity,
          rotate: degrees(angle),
        });
      }
    } else if (toolId === "page-numbers") {
      const fmt = String(options.format ?? "Page {page} of {total}");
      const pos = String(options.position ?? "bottom-center");
      const startNum = Number(options.start ?? 1);
      const fontSize = Number(options.fontSize ?? 11);
      const margin = Number(options.margin ?? 26);

      pages.forEach((p, idx) => {
        const { width, height } = p.getSize();
        const label = safeWinAnsi(
          fmt.replace(/\{page\}/g, String(idx + startNum)).replace(/\{total\}/g, String(total + startNum - 1)),
        );
        const tw = font.widthOfTextAtSize(label, fontSize);
        const x = pos.endsWith("left") ? margin : pos.endsWith("right") ? width - margin - tw : (width - tw) / 2;
        const y = pos.startsWith("top") ? height - margin - fontSize : margin;
        p.drawText(label, { x, y, size: fontSize, font, color: rgb(0.2, 0.22, 0.26) });
      });
    } else if (toolId === "header-footer") {
      const header = String(options.header ?? "");
      const footer = String(options.footer ?? "");
      const fontSize = Number(options.fontSize ?? 10);
      const margin = 26;
      const today = new Date().toISOString().slice(0, 10);
      const sub = (s: string, pno: number) =>
        safeWinAnsi(s.replace(/\{page\}/g, String(pno)).replace(/\{total\}/g, String(total)).replace(/\{date\}/g, today));

      pages.forEach((p, idx) => {
        const { width, height } = p.getSize();
        if (header.trim()) {
          const txt = sub(header, idx + 1);
          const tw = font.widthOfTextAtSize(txt, fontSize);
          p.drawText(txt, { x: (width - tw) / 2, y: height - margin - fontSize, size: fontSize, font, color: rgb(0.25, 0.28, 0.32) });
        }
        if (footer.trim()) {
          const txt = sub(footer, idx + 1);
          const tw = font.widthOfTextAtSize(txt, fontSize);
          p.drawText(txt, { x: (width - tw) / 2, y: margin, size: fontSize, font, color: rgb(0.25, 0.28, 0.32) });
        }
      });
    } else {
      // Overlay items (add-text, highlight-pdf, draw-comment, sign-pdf)
      const overlays = (options.overlays as OverlayItem[]) ?? [];
      const drawings = (options.drawings as Record<string, string>) ?? {};

      for (const item of overlays) {
        const p = pages[item.page - 1];
        if (!p) continue;
        const { width, height } = p.getSize();
        const px = item.x * width;
        const pyTop = item.y * height;
        const pw = item.w * width;
        const ph = item.h * height;
        const pyBottom = height - pyTop - ph;
        const col = hexToRgb(item.color ?? "#0b7a75");

        if (item.kind === "text" || item.kind === "comment") {
          const fs = item.fontSize ?? 14;
          if (item.kind === "comment") {
            p.drawRectangle({ x: px, y: pyBottom, width: Math.max(90, pw), height: Math.max(28, ph), color: rgb(1, 0.96, 0.65), borderColor: rgb(0.85, 0.72, 0.1), borderWidth: 1 });
          }
          p.drawText(safeWinAnsi(item.text || "Note"), {
            x: px + 4,
            y: height - pyTop - fs - 2,
            size: fs,
            font,
            color: item.kind === "comment" ? rgb(0.15, 0.15, 0.15) : col,
          });
        } else if (item.kind === "rect") {
          p.drawRectangle({ x: px, y: pyBottom, width: pw, height: ph, borderColor: col, borderWidth: 2, opacity: item.opacity ?? 0.9 });
        } else if (item.kind === "circle") {
          p.drawEllipse({ x: px + pw / 2, y: pyBottom + ph / 2, xScale: pw / 2, yScale: ph / 2, borderColor: col, borderWidth: 2 });
        } else if (item.kind === "highlight") {
          p.drawRectangle({ x: px, y: pyBottom, width: pw, height: ph, color: col, opacity: item.opacity ?? 0.35 });
        } else if (item.kind === "underline") {
          p.drawLine({ start: { x: px, y: pyBottom }, end: { x: px + pw, y: pyBottom }, thickness: 2, color: col });
        } else if ((item.kind === "signature" || item.kind === "image") && item.dataUrl) {
          const base64 = item.dataUrl.split(",")[1];
          const rawBytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const img = item.dataUrl.includes("image/jpeg") ? await doc.embedJpg(rawBytes) : await doc.embedPng(rawBytes);
          p.drawImage(img, { x: px, y: pyBottom, width: pw, height: ph });
        }
      }

      // Freehand drawings keyed by 1-based page string -> PNG dataUrl
      for (const [pageKey, dataUrl] of Object.entries(drawings)) {
        const p = pages[Number(pageKey) - 1];
        if (!p || !dataUrl) continue;
        const base64 = dataUrl.split(",")[1];
        if (!base64) continue;
        const rawBytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const img = await doc.embedPng(rawBytes);
        const { width, height } = p.getSize();
        p.drawImage(img, { x: 0, y: 0, width, height });
      }
    }

    const bytes = await doc.save();
    return {
      blob: new Blob([bytes], { type: "application/pdf" }),
      filename: `${stem(file.name)}_edited.pdf`,
      mediaType: "application/pdf",
      preview: { pages: total },
    };
  }

  // 10. Document Info
  if (toolId === "document-info") {
    const file = files[0];
    if (!file) throw new Error("Choose a PDF file.");
    const raw = new Uint8Array(await file.arrayBuffer());
    const libDoc = await PDFDocument.load(raw, { ignoreEncryption: true });
    const jsDoc = await pdfjsLib.getDocument({ data: raw.slice() }).promise;
    const meta = await jsDoc.getMetadata().catch(() => ({ info: {}, metadata: null }));
    const pagesDim = libDoc.getPages().map((p, idx) => {
      const { width, height } = p.getSize();
      return {
        page: idx + 1,
        width_pt: Math.round(width * 10) / 10,
        height_pt: Math.round(height * 10) / 10,
        width_mm: Math.round((width * 25.4) / 72),
        height_mm: Math.round((height * 25.4) / 72),
        rotation: p.getRotation().angle,
      };
    });
    const infoReport = {
      filename: file.name,
      size_bytes: file.size,
      pages: libDoc.getPageCount(),
      encrypted: libDoc.isEncrypted,
      title: libDoc.getTitle() || (meta.info as Record<string, string>)?.Title || "",
      author: libDoc.getAuthor() || (meta.info as Record<string, string>)?.Author || "",
      subject: libDoc.getSubject() || "",
      creator: libDoc.getCreator() || "",
      producer: libDoc.getProducer() || "",
      pdf_version: (meta.info as Record<string, string>)?.PDFFormatVersion || "1.x",
      dimensions: pagesDim.slice(0, 20),
    };
    const jsonBlob = new Blob([JSON.stringify(infoReport, null, 2)], { type: "application/json" });
    return {
      blob: jsonBlob,
      filename: `${stem(file.name)}_info.json`,
      mediaType: "application/json",
      preview: infoReport,
    };
  }

  throw new Error(`Unsupported browser tool: ${toolId}`);
}
