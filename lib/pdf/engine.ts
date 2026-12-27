import { PDFDocument, degrees, type PDFPage } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

import {
  A4_SIZE,
  BLANK_SOURCE_ID,
  SOURCE_COLORS,
  type CompressionEstimate,
  type ExportOptions,
  type ExportResult,
  type PageAnnotation,
  type PageItem,
  type PdfSource,
  type SourceColor,
} from "./types";

let workerInitialized = false;

/**
 * Resolve the PDF.js worker relative to the current document base URI so it works
 * at root domains, GitHub Pages subpaths (/repo-name/), Cloudflare Pages, and Electron.
 */
export function ensurePdfWorker(): void {
  if (workerInitialized || typeof window === "undefined") return;
  try {
    const base = document.baseURI || window.location.href;
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", base).href;
  } catch {
    pdfjs.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.mjs";
  }
  workerInitialized = true;
}

export function getSourceColor(colorIndex: number): SourceColor {
  const safeIndex =
    ((colorIndex % SOURCE_COLORS.length) + SOURCE_COLORS.length) %
    SOURCE_COLORS.length;
  return SOURCE_COLORS[safeIndex];
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function stripPdfExtension(name: string): string {
  return name.trim().replace(/\.pdf$/i, "");
}

export function safeFileName(name: string, fallback = "編排完成"): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ");
  const base = stripPdfExtension(cleaned) || fallback;
  return `${base}.pdf`;
}

export function suggestOutputName(documents: PdfSource[]): string {
  if (documents.length === 0) return "編排完成.pdf";
  const firstBase = stripPdfExtension(documents[0].name) || "文件";
  if (documents.length === 1) return safeFileName(`${firstBase}_已編輯`);
  return safeFileName(`${firstBase}_等${documents.length}份合併`);
}

export function reorder<T>(items: T[], from: number, to: number): T[] {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= items.length ||
    to >= items.length
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function normalizeRotation(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

/**
 * Parse human page ranges such as "1-3, 5, 8-10" (supports full-width punctuation).
 * Returns 0-based page indices sorted ascending without duplicates.
 */
export function parsePageRange(
  input: string,
  totalPages: number,
): {
  indices: number[];
  invalidTokens: string[];
} {
  const normalized = input
    .trim()
    .replace(/[，、；;]/g, ",")
    .replace(/[～~—–－]/g, "-");

  if (!normalized || totalPages <= 0) {
    return { indices: [], invalidTokens: [] };
  }

  const indexSet = new Set<number>();
  const invalidTokens: string[] = [];

  for (const rawToken of normalized.split(",")) {
    const token = rawToken.trim();
    if (!token) continue;

    if (token.includes("-")) {
      const parts = token.split("-").map((part) => part.trim());
      if (parts.length !== 2) {
        invalidTokens.push(token);
        continue;
      }
      const start = Number.parseInt(parts[0], 10);
      const end = Number.parseInt(parts[1], 10);
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        String(start) !== parts[0] ||
        String(end) !== parts[1]
      ) {
        invalidTokens.push(token);
        continue;
      }
      const low = Math.max(1, Math.min(start, end));
      const high = Math.min(totalPages, Math.max(start, end));
      if (low > totalPages || high < 1) {
        invalidTokens.push(token);
        continue;
      }
      for (let page = low; page <= high; page += 1) {
        indexSet.add(page - 1);
      }
    } else {
      const page = Number.parseInt(token, 10);
      if (
        !Number.isFinite(page) ||
        String(page) !== token ||
        page < 1 ||
        page > totalPages
      ) {
        invalidTokens.push(token);
        continue;
      }
      indexSet.add(page - 1);
    }
  }

  return {
    indices: Array.from(indexSet).sort((a, b) => a - b),
    invalidTokens,
  };
}

/**
 * Draw all page annotations onto a 2D canvas representing the page in `currentRotation`
 * upright orientation (canvasWidth x canvasHeight).
 * Handles annotations created at any previous `baseRotation` cleanly so ink rotates with paper.
 */
export function drawAnnotationsOnContext(
  ctx: CanvasRenderingContext2D,
  annotations: PageAnnotation[],
  canvasWidth: number,
  canvasHeight: number,
  currentRotation: number,
): void {
  if (!annotations.length) return;

  for (const ann of annotations) {
    const delta = normalizeRotation(currentRotation - ann.baseRotation);
    ctx.save();

    let boxW = canvasWidth;
    let boxH = canvasHeight;

    if (delta === 90) {
      ctx.translate(canvasWidth, 0);
      ctx.rotate(Math.PI / 2);
      boxW = canvasHeight;
      boxH = canvasWidth;
    } else if (delta === 180) {
      ctx.translate(canvasWidth, canvasHeight);
      ctx.rotate(Math.PI);
    } else if (delta === 270) {
      ctx.translate(0, canvasHeight);
      ctx.rotate(-Math.PI / 2);
      boxW = canvasHeight;
      boxH = canvasWidth;
    }

    if (ann.kind === "stroke") {
      if (ann.points.length > 0) {
        ctx.strokeStyle = ann.color;
        ctx.fillStyle = ann.color;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        const strokePx = Math.max(1.5, ann.widthRatio * boxW);
        ctx.lineWidth = strokePx;

        if (ann.points.length === 1) {
          ctx.beginPath();
          ctx.arc(
            ann.points[0].x * boxW,
            ann.points[0].y * boxH,
            strokePx / 2,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(ann.points[0].x * boxW, ann.points[0].y * boxH);
          for (let i = 1; i < ann.points.length - 1; i += 1) {
            const p0 = ann.points[i];
            const p1 = ann.points[i + 1];
            const midX = ((p0.x + p1.x) / 2) * boxW;
            const midY = ((p0.y + p1.y) / 2) * boxH;
            ctx.quadraticCurveTo(p0.x * boxW, p0.y * boxH, midX, midY);
          }
          const last = ann.points[ann.points.length - 1];
          ctx.lineTo(last.x * boxW, last.y * boxH);
          ctx.stroke();
        }
      }
    } else if (ann.kind === "text") {
      const content = ann.text.trimEnd();
      if (content) {
        const fontSize = Math.max(10, ann.fontSizeRatio * boxW);
        const lineHeight = fontSize * 1.28;
        ctx.fillStyle = ann.color;
        ctx.textBaseline = "top";
        ctx.font = `600 ${fontSize}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif`;

        const lines = content.split(/\r?\n/);
        const startX = ann.x * boxW;
        const startY = ann.y * boxH;
        lines.forEach((line, idx) => {
          ctx.fillText(line, startX, startY + idx * lineHeight);
        });
      }
    }

    ctx.restore();
  }
}

async function canvasToUint8Array(
  canvas: HTMLCanvasElement,
  mimeType: "image/png" | "image/jpeg",
  quality?: number,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error("Canvas encoding failed"));
          return;
        }
        try {
          resolve(new Uint8Array(await blob.arrayBuffer()));
        } catch (err) {
          reject(err);
        }
      },
      mimeType,
      quality,
    );
  });
}

async function renderAnnotationsOverlayPng(
  item: PageItem,
): Promise<Uint8Array | null> {
  const annotations = item.annotations;
  if (!annotations || annotations.length === 0) return null;

  const rotated90 = normalizeRotation(item.rotation) % 180 !== 0;
  const visW = rotated90 ? item.height : item.width;
  const visH = rotated90 ? item.width : item.height;
  const longest = Math.max(visW, visH, 1);
  const scale = Math.min(2.6, 1800 / longest);

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(visW * scale));
  canvas.height = Math.max(1, Math.round(visH * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  drawAnnotationsOnContext(
    ctx,
    annotations,
    canvas.width,
    canvas.height,
    item.rotation,
  );
  return canvasToUint8Array(canvas, "image/png");
}

function overlayImageOnPdfPage(
  pdfPage: PDFPage,
  embeddedPng: Awaited<ReturnType<PDFDocument["embedPng"]>>,
  totalRotation: number,
): void {
  const box = pdfPage.getCropBox() || pdfPage.getMediaBox();
  const x0 = box.x;
  const y0 = box.y;
  const w = box.width;
  const h = box.height;
  const rot = normalizeRotation(totalRotation);

  if (rot === 0) {
    pdfPage.drawImage(embeddedPng, {
      x: x0,
      y: y0,
      width: w,
      height: h,
      rotate: degrees(0),
    });
  } else if (rot === 90) {
    pdfPage.drawImage(embeddedPng, {
      x: x0 + w,
      y: y0,
      width: h,
      height: w,
      rotate: degrees(90),
    });
  } else if (rot === 180) {
    pdfPage.drawImage(embeddedPng, {
      x: x0 + w,
      y: y0 + h,
      width: w,
      height: h,
      rotate: degrees(180),
    });
  } else {
    pdfPage.drawImage(embeddedPng, {
      x: x0,
      y: y0 + h,
      width: h,
      height: w,
      rotate: degrees(-90),
    });
  }
}

export async function renderPdfThumbnail(
  page: pdfjs.PDFPageProxy,
  maxWidth = 360,
): Promise<{ url: string; width: number; height: number }> {
  const natural = page.getViewport({ scale: 1 });
  const scale = Math.min(1.1, maxWidth / Math.max(natural.width, 1));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  await page.render({ canvas, viewport }).promise;
  return {
    url: canvas.toDataURL("image/jpeg", 0.82),
    width: natural.width,
    height: natural.height,
  };
}

export async function renderHighResPage(
  source: PdfSource,
  sourcePageIndex: number,
  maxDimension = 1280,
): Promise<string> {
  ensurePdfWorker();
  const task = pdfjs.getDocument({ data: source.bytes.slice() });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(sourcePageIndex + 1);
    const natural = page.getViewport({ scale: 1 });
    const longest = Math.max(natural.width, natural.height, 1);
    const scale = Math.min(2.4, maxDimension / longest);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    await page.render({ canvas, viewport }).promise;
    page.cleanup();
    return canvas.toDataURL("image/png");
  } finally {
    await task.destroy();
  }
}

export function createBlankPageThumbnail(
  width = A4_SIZE.width,
  height = A4_SIZE.height,
): string {
  if (typeof document === "undefined") return "";
  const ratio = height / width;
  const w = 240;
  const h = Math.round(w * ratio);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.setLineDash([]);
    ctx.fillStyle = "#94a3b8";
    ctx.font = '600 16px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("空白頁", w / 2, h / 2);
  }
  return canvas.toDataURL("image/png");
}

export function createBlankPageItem(reference?: PageItem): PageItem {
  const width = reference?.width ?? A4_SIZE.width;
  const height = reference?.height ?? A4_SIZE.height;
  return {
    id: crypto.randomUUID(),
    kind: "blank",
    sourceId: BLANK_SOURCE_ID,
    sourcePageIndex: -1,
    rotation: 0,
    thumbnail: createBlankPageThumbnail(width, height),
    width,
    height,
    annotations: [],
  };
}

export async function loadPdfFile(
  file: File,
  colorIndex: number,
  onPageProgress?: (pageIndex: number, totalPages: number) => void,
): Promise<{ source: PdfSource; pages: PageItem[] }> {
  ensurePdfWorker();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data: bytes.slice() });

  try {
    const pdf = await task.promise;
    const sourceId = crypto.randomUUID();
    const thumbnails: string[] = [];
    const pages: PageItem[] = [];

    for (let index = 1; index <= pdf.numPages; index += 1) {
      onPageProgress?.(index, pdf.numPages);
      const page = await pdf.getPage(index);
      const preview = await renderPdfThumbnail(page);
      thumbnails.push(preview.url);
      pages.push({
        id: crypto.randomUUID(),
        kind: "pdf",
        sourceId,
        sourcePageIndex: index - 1,
        rotation: 0,
        thumbnail: preview.url,
        width: preview.width,
        height: preview.height,
        annotations: [],
      });
      page.cleanup();
    }

    const source: PdfSource = {
      id: sourceId,
      name: file.name,
      size: file.size,
      bytes,
      pageCount: pdf.numPages,
      thumbnails,
      colorIndex,
    };

    return { source, pages };
  } finally {
    await task.destroy();
  }
}

/**
 * Standard lossless vector export (with crisp PNG overlay for annotated pages).
 */
async function buildLosslessPdfBytes(
  targetPages: PageItem[],
  sourceById: Map<string, PdfSource>,
  onStatus?: (message: string) => void,
): Promise<Uint8Array> {
  const output = await PDFDocument.create();
  const loaded = new Map<string, PDFDocument>();

  for (let idx = 0; idx < targetPages.length; idx += 1) {
    const item = targetPages[idx];
    onStatus?.(`正在整理第 ${idx + 1} / ${targetPages.length} 頁…`);

    if (item.kind === "blank") {
      const rotated = normalizeRotation(item.rotation) % 180 !== 0;
      const w = rotated ? item.height : item.width;
      const h = rotated ? item.width : item.height;
      const blankPage = output.addPage([w, h]);
      const overlayPng = await renderAnnotationsOverlayPng(item);
      if (overlayPng) {
        const embedded = await output.embedPng(overlayPng);
        blankPage.drawImage(embedded, { x: 0, y: 0, width: w, height: h });
      }
      continue;
    }

    const source = sourceById.get(item.sourceId);
    if (!source) continue;

    let sourcePdf = loaded.get(source.id);
    if (!sourcePdf) {
      sourcePdf = await PDFDocument.load(source.bytes.slice(), {
        ignoreEncryption: true,
      });
      loaded.set(source.id, sourcePdf);
    }

    const [copied] = await output.copyPages(sourcePdf, [item.sourcePageIndex]);
    const originalAngle = copied.getRotation().angle;
    const totalRot = normalizeRotation(originalAngle + item.rotation);
    copied.setRotation(degrees(totalRot));

    const overlayPng = await renderAnnotationsOverlayPng(item);
    if (overlayPng) {
      const embedded = await output.embedPng(overlayPng);
      overlayImageOnPdfPage(copied, embedded, totalRot);
    }

    output.addPage(copied);
  }

  const data = await output.save({ useObjectStreams: true });
  return new Uint8Array(data);
}

type RasterizedPageCanvas = {
  canvas: HTMLCanvasElement;
  pdfWidth: number;
  pdfHeight: number;
};

/**
 * Render all target pages (including annotations & rotations) onto canvases at a given scale.
 */
async function renderPagesToCanvases(
  targetPages: PageItem[],
  sourceById: Map<string, PdfSource>,
  scale: number,
  onStatus?: (message: string) => void,
): Promise<RasterizedPageCanvas[]> {
  ensurePdfWorker();
  const pdfjsDocs = new Map<
    string,
    { task: pdfjs.PDFDocumentLoadingTask; doc: pdfjs.PDFDocumentProxy }
  >();
  const results: RasterizedPageCanvas[] = [];

  try {
    for (let idx = 0; idx < targetPages.length; idx += 1) {
      const item = targetPages[idx];
      onStatus?.(`正在壓縮渲染第 ${idx + 1} / ${targetPages.length} 頁…`);

      const rot = normalizeRotation(item.rotation);
      const rotated90 = rot % 180 !== 0;
      const pdfWidth = rotated90 ? item.height : item.width;
      const pdfHeight = rotated90 ? item.width : item.height;

      const canvas = document.createElement("canvas");

      if (item.kind === "blank") {
        canvas.width = Math.max(1, Math.round(pdfWidth * scale));
        canvas.height = Math.max(1, Math.round(pdfHeight * scale));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          if (item.annotations?.length) {
            drawAnnotationsOnContext(
              ctx,
              item.annotations,
              canvas.width,
              canvas.height,
              item.rotation,
            );
          }
        }
        results.push({ canvas, pdfWidth, pdfHeight });
        continue;
      }

      const source = sourceById.get(item.sourceId);
      if (!source) continue;

      let entry = pdfjsDocs.get(source.id);
      if (!entry) {
        const task = pdfjs.getDocument({ data: source.bytes.slice() });
        const doc = await task.promise;
        entry = { task, doc };
        pdfjsDocs.set(source.id, entry);
      }

      const page = await entry.doc.getPage(item.sourcePageIndex + 1);
      const viewport = page.getViewport({
        scale,
        rotation: normalizeRotation(page.rotate + rot),
      });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      await page.render({ canvas, viewport }).promise;
      page.cleanup();

      if (ctx && item.annotations?.length) {
        drawAnnotationsOnContext(
          ctx,
          item.annotations,
          canvas.width,
          canvas.height,
          item.rotation,
        );
      }

      results.push({ canvas, pdfWidth, pdfHeight });
    }
  } finally {
    for (const { task } of pdfjsDocs.values()) {
      await task.destroy();
    }
  }

  return results;
}

async function encodeCanvasesToPdfBytes(
  canvases: RasterizedPageCanvas[],
  jpegQuality: number,
): Promise<Uint8Array> {
  const output = await PDFDocument.create();
  for (const item of canvases) {
    const jpegBytes = await canvasToUint8Array(
      item.canvas,
      "image/jpeg",
      jpegQuality,
    );
    const embedded = await output.embedJpg(jpegBytes);
    const page = output.addPage([item.pdfWidth, item.pdfHeight]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: item.pdfWidth,
      height: item.pdfHeight,
    });
  }
  const data = await output.save({ useObjectStreams: true });
  return new Uint8Array(data);
}

const MAX_SIZE_SCALE_TIERS = [1.5, 1.2, 0.92, 0.72, 0.55] as const;
const MAX_SIZE_QUALITY_STEPS = [0.8, 0.66, 0.52, 0.38, 0.26] as const;
const BALANCED_SPEC = { scale: 1.45, quality: 0.72 } as const;
const COMPACT_SPEC = { scale: 1.05, quality: 0.52 } as const;

export function computeVisualQualityPercent(
  scale: number,
  jpegQuality: number,
): number {
  const resScore = Math.min(1, scale / 1.5);
  const combined = (jpegQuality * 0.55 + resScore * 0.45) * 100;
  return Math.max(20, Math.min(96, Math.round(combined)));
}

function describeQuality(percent: number): string {
  if (percent >= 98) return "原始無損";
  if (percent >= 80) return "高畫質";
  if (percent >= 65) return "清晰平衡";
  if (percent >= 48) return "中等壓縮";
  return "極致壓縮";
}

export type CompressionBenchmark = {
  baselineBytes: number;
  pageCount: number;
  balancedBytes: number;
  compactBytes: number;
  tiers: Array<{
    scale: number;
    entries: Array<{ quality: number; estimatedBytes: number }>;
  }>;
};

function downscaleCanvas(
  source: HTMLCanvasElement,
  ratio: number,
): HTMLCanvasElement {
  if (ratio >= 0.999) return source;
  const target = document.createElement("canvas");
  target.width = Math.max(1, Math.round(source.width * ratio));
  target.height = Math.max(1, Math.round(source.height * ratio));
  const ctx = target.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, target.width, target.height);
  }
  return target;
}

/**
 * Computes exact baseline PDF size and samples up to 3 representative pages
 * to produce instant, accurate size & quality projections for all compression modes.
 */
export async function createCompressionBenchmark(
  targetPages: PageItem[],
  sourceById: Map<string, PdfSource>,
): Promise<CompressionBenchmark> {
  const losslessBytes = await buildLosslessPdfBytes(targetPages, sourceById);
  const baselineBytes = losslessBytes.byteLength;
  const pageCount = targetPages.length;

  // Pick up to 3 representative pages (first, middle, last)
  const sampleIndices = new Set<number>([0]);
  if (pageCount > 2) sampleIndices.add(Math.floor(pageCount / 2));
  if (pageCount > 1) sampleIndices.add(pageCount - 1);
  const samplePages = Array.from(sampleIndices).map((idx) => targetPages[idx]);

  const baseScale = MAX_SIZE_SCALE_TIERS[0];
  const baseCanvases = await renderPagesToCanvases(
    samplePages,
    sourceById,
    baseScale,
  );

  // Measure projected total PDF size for any (scale, jpegQuality)
  const pdfOverhead = 4096 + pageCount * 420;
  const measurePair = async (scale: number, quality: number): Promise<number> => {
    const ratio = scale / baseScale;
    let totalSampleJpeg = 0;
    for (const item of baseCanvases) {
      const scaled = downscaleCanvas(item.canvas, ratio);
      const jpeg = await canvasToUint8Array(scaled, "image/jpeg", quality);
      totalSampleJpeg += jpeg.byteLength;
    }
    const avgPerPage = totalSampleJpeg / Math.max(1, baseCanvases.length);
    return Math.round(avgPerPage * pageCount + pdfOverhead);
  };

  const balancedBytes = await measurePair(
    BALANCED_SPEC.scale,
    BALANCED_SPEC.quality,
  );
  const compactBytes = await measurePair(
    COMPACT_SPEC.scale,
    COMPACT_SPEC.quality,
  );

  const tiers: CompressionBenchmark["tiers"] = [];
  for (const scale of MAX_SIZE_SCALE_TIERS) {
    const entries: Array<{ quality: number; estimatedBytes: number }> = [];
    for (const quality of MAX_SIZE_QUALITY_STEPS) {
      const estimatedBytes = await measurePair(scale, quality);
      entries.push({ quality, estimatedBytes });
    }
    tiers.push({ scale, entries });
  }

  return {
    baselineBytes,
    pageCount,
    balancedBytes,
    compactBytes,
    tiers,
  };
}

export function estimateFromBenchmark(
  benchmark: CompressionBenchmark,
  options: ExportOptions,
): CompressionEstimate {
  const { baselineBytes, pageCount } = benchmark;
  const { compressionMode, maxSizeMB } = options;

  if (compressionMode === "none") {
    return {
      baselineBytes,
      estimatedBytes: baselineBytes,
      fromQuality: 100,
      toQuality: 100,
      qualityLabel: "原始無損",
      detailText: "保留原始文字向量與完整解析度，不進行有損壓縮",
      willCompress: false,
      canMeetTarget: true,
      pageCount,
    };
  }

  if (compressionMode === "balanced") {
    const willCompress = benchmark.balancedBytes < baselineBytes;
    const toQuality = willCompress
      ? computeVisualQualityPercent(BALANCED_SPEC.scale, BALANCED_SPEC.quality)
      : 100;
    return {
      baselineBytes,
      estimatedBytes: willCompress ? benchmark.balancedBytes : baselineBytes,
      fromQuality: 100,
      toQuality,
      qualityLabel: describeQuality(toQuality),
      detailText: willCompress
        ? `解析度 ${BALANCED_SPEC.scale}× · JPEG 品質 ${Math.round(BALANCED_SPEC.quality * 100)}%`
        : "目前檔案已很精簡，匯出將自動保留原始無損畫質",
      willCompress,
      canMeetTarget: true,
      pageCount,
    };
  }

  if (compressionMode === "compact") {
    const willCompress = benchmark.compactBytes < baselineBytes;
    const toQuality = willCompress
      ? computeVisualQualityPercent(COMPACT_SPEC.scale, COMPACT_SPEC.quality)
      : 100;
    return {
      baselineBytes,
      estimatedBytes: willCompress ? benchmark.compactBytes : baselineBytes,
      fromQuality: 100,
      toQuality,
      qualityLabel: describeQuality(toQuality),
      detailText: willCompress
        ? `解析度 ${COMPACT_SPEC.scale}× · JPEG 品質 ${Math.round(COMPACT_SPEC.quality * 100)}%`
        : "目前檔案已非常小，匯出將自動保留原始無損畫質",
      willCompress,
      canMeetTarget: true,
      pageCount,
    };
  }

  // compressionMode === "maxSize"
  const targetMaxBytes = Math.max(
    50 * 1024,
    Math.round((maxSizeMB ?? 2) * 1024 * 1024),
  );

  if (baselineBytes <= targetMaxBytes) {
    return {
      baselineBytes,
      estimatedBytes: baselineBytes,
      fromQuality: 100,
      toQuality: 100,
      qualityLabel: "原始無損",
      detailText: `原檔已小於 ${maxSizeMB ?? 2} MB 上限，無需降低畫質`,
      willCompress: false,
      canMeetTarget: true,
      pageCount,
    };
  }

  let smallestBytes = baselineBytes;
  let smallestScale = MAX_SIZE_SCALE_TIERS[MAX_SIZE_SCALE_TIERS.length - 1] as number;
  let smallestQuality = MAX_SIZE_QUALITY_STEPS[MAX_SIZE_QUALITY_STEPS.length - 1] as number;

  for (const tier of benchmark.tiers) {
    const lowestEntry = tier.entries[tier.entries.length - 1];
    if (lowestEntry.estimatedBytes < smallestBytes) {
      smallestBytes = lowestEntry.estimatedBytes;
      smallestScale = tier.scale;
      smallestQuality = lowestEntry.quality;
    }

    if (lowestEntry.estimatedBytes <= targetMaxBytes) {
      let chosen = lowestEntry;
      for (const entry of tier.entries) {
        if (entry.estimatedBytes <= targetMaxBytes) {
          chosen = entry;
          break;
        }
      }
      const toQuality = computeVisualQualityPercent(tier.scale, chosen.quality);
      return {
        baselineBytes,
        estimatedBytes: chosen.estimatedBytes,
        fromQuality: 100,
        toQuality,
        qualityLabel: describeQuality(toQuality),
        detailText: `預估採用解析度 ${tier.scale}× · JPEG 品質 ${Math.round(chosen.quality * 100)}%`,
        willCompress: true,
        canMeetTarget: true,
        pageCount,
      };
    }
  }

  const willCompress = smallestBytes < baselineBytes;
  const toQuality = willCompress
    ? computeVisualQualityPercent(smallestScale, smallestQuality)
    : 100;
  return {
    baselineBytes,
    estimatedBytes: smallestBytes,
    fromQuality: 100,
    toQuality,
    qualityLabel: describeQuality(toQuality),
    detailText: `頁數較多，最低約壓至 ${formatBytes(smallestBytes)}（解析度 ${smallestScale}× · JPEG ${Math.round(smallestQuality * 100)}%）`,
    willCompress,
    canMeetTarget: false,
    pageCount,
  };
}

/**
 * Unified PDF export supporting lossless vector output, preset compression,
 * and automatic max-size targeting (in MB).
 */
export async function exportPagesToPdf(
  targetPages: PageItem[],
  sourceById: Map<string, PdfSource>,
  options: ExportOptions = { compressionMode: "none" },
  onStatus?: (message: string) => void,
): Promise<ExportResult> {
  const { compressionMode, maxSizeMB } = options;

  if (compressionMode === "none") {
    const bytes = await buildLosslessPdfBytes(targetPages, sourceById, onStatus);
    return { bytes, compressed: false };
  }

  // Always compute baseline size first for comparison & smart bypass
  const losslessBytes = await buildLosslessPdfBytes(
    targetPages,
    sourceById,
    onStatus,
  );
  const originalBytes = losslessBytes.byteLength;

  if (compressionMode === "balanced") {
    const canvases = await renderPagesToCanvases(
      targetPages,
      sourceById,
      BALANCED_SPEC.scale,
      onStatus,
    );
    onStatus?.("正在封裝壓縮後的 PDF…");
    const compressedBytes = await encodeCanvasesToPdfBytes(
      canvases,
      BALANCED_SPEC.quality,
    );
    if (compressedBytes.byteLength < originalBytes) {
      return {
        bytes: compressedBytes,
        compressed: true,
        originalBytes,
      };
    }
    return { bytes: losslessBytes, compressed: false, originalBytes };
  }

  if (compressionMode === "compact") {
    const canvases = await renderPagesToCanvases(
      targetPages,
      sourceById,
      COMPACT_SPEC.scale,
      onStatus,
    );
    onStatus?.("正在封裝高壓縮 PDF…");
    const compressedBytes = await encodeCanvasesToPdfBytes(
      canvases,
      COMPACT_SPEC.quality,
    );
    if (compressedBytes.byteLength < originalBytes) {
      return {
        bytes: compressedBytes,
        compressed: true,
        originalBytes,
      };
    }
    return { bytes: losslessBytes, compressed: false, originalBytes };
  }

  // compressionMode === "maxSize"
  const targetMaxBytes = Math.max(
    50 * 1024,
    Math.round((maxSizeMB ?? 2) * 1024 * 1024),
  );

  // If lossless is already under the limit, keep full vector quality!
  if (originalBytes <= targetMaxBytes) {
    return {
      bytes: losslessBytes,
      compressed: false,
      originalBytes,
      hitTargetLimit: true,
    };
  }

  // Adaptive search: start from sharper resolution and step down only when needed
  const scaleTiers = MAX_SIZE_SCALE_TIERS;
  const qualitySteps = MAX_SIZE_QUALITY_STEPS;

  let smallestBytes = losslessBytes;

  for (let tierIdx = 0; tierIdx < scaleTiers.length; tierIdx += 1) {
    const scale = scaleTiers[tierIdx];
    onStatus?.(
      `正在壓縮至 ${maxSizeMB ?? 2} MB 以內（畫質階段 ${tierIdx + 1}/${scaleTiers.length}）…`,
    );
    const canvases = await renderPagesToCanvases(
      targetPages,
      sourceById,
      scale,
    );

    // Quick check at lowest quality for this scale: if even that exceeds limit, drop scale immediately
    const lowBytes = await encodeCanvasesToPdfBytes(
      canvases,
      qualitySteps[qualitySteps.length - 1],
    );
    if (lowBytes.byteLength < smallestBytes.byteLength) {
      smallestBytes = lowBytes;
    }

    if (lowBytes.byteLength <= targetMaxBytes) {
      // Find the highest quality at this scale that still fits within targetMaxBytes
      let bestForTier = lowBytes;
      for (let qIdx = 0; qIdx < qualitySteps.length - 1; qIdx += 1) {
        const candidate = await encodeCanvasesToPdfBytes(
          canvases,
          qualitySteps[qIdx],
        );
        if (candidate.byteLength <= targetMaxBytes) {
          bestForTier = candidate;
          break;
        }
      }
      return {
        bytes: bestForTier,
        compressed: true,
        originalBytes,
        hitTargetLimit: true,
      };
    }
  }

  return {
    bytes: smallestBytes,
    compressed: smallestBytes.byteLength < originalBytes,
    originalBytes,
    hitTargetLimit: smallestBytes.byteLength <= targetMaxBytes,
  };
}

export function triggerPdfDownload(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFileName(filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
