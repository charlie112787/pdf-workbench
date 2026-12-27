export type PageKind = "pdf" | "blank";

export type StrokeAnnotation = {
  id: string;
  kind: "stroke";
  /** Normalized points [0..1] in the page visual coordinate box at `baseRotation` */
  points: Array<{ x: number; y: number }>;
  color: string;
  /** Stroke width as a fraction of visual page width (e.g. 0.004) */
  widthRatio: number;
  baseRotation: number;
};

export type TextAnnotation = {
  id: string;
  kind: "text";
  /** Normalized top-left anchor [0..1] in the page visual coordinate box at `baseRotation` */
  x: number;
  y: number;
  text: string;
  color: string;
  /** Font size as a fraction of visual page width (e.g. 0.032) */
  fontSizeRatio: number;
  baseRotation: number;
};

export type PageAnnotation = StrokeAnnotation | TextAnnotation;

export type PdfSource = {
  id: string;
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
  thumbnails: string[];
  colorIndex: number;
};

export type PageItem = {
  id: string;
  kind: PageKind;
  sourceId: string;
  sourcePageIndex: number;
  rotation: number;
  thumbnail: string;
  width: number;
  height: number;
  annotations?: PageAnnotation[];
};

export type ProjectSnapshot = {
  documents: PdfSource[];
  pages: PageItem[];
};

export type ImportProgress = {
  active: boolean;
  currentFile: string;
  fileIndex: number;
  totalFiles: number;
  pageIndex: number;
  totalPages: number;
};

export type CompressionMode = "none" | "balanced" | "compact" | "maxSize";

export type ExportOptions = {
  compressionMode: CompressionMode;
  /** Target max size in MB (used when compressionMode === "maxSize") */
  maxSizeMB?: number;
};

export type ExportResult = {
  bytes: Uint8Array;
  compressed: boolean;
  originalBytes?: number;
  hitTargetLimit?: boolean;
};

export type CompressionEstimate = {
  /** Exact size (bytes) of the lossless baseline PDF */
  baselineBytes: number;
  /** Projected output size (bytes) under current options */
  estimatedBytes: number;
  /** Quality before compression (always 100) */
  fromQuality: number;
  /** Projected visual quality percentage after compression (0..100) */
  toQuality: number;
  /** Short human-readable label for target quality */
  qualityLabel: string;
  /** Detailed technical breakdown (e.g. resolution scale + JPEG quality) */
  detailText: string;
  /** Whether compression will actually reduce size or stay lossless */
  willCompress: boolean;
  /** In maxSize mode, whether the projected output fits under target limit */
  canMeetTarget: boolean;
  /** Number of pages included in this estimate */
  pageCount: number;
};

export type SourceColor = {
  dot: string;
  bg: string;
  text: string;
  border: string;
};

export const SOURCE_COLORS: SourceColor[] = [
  { dot: "#3158d4", bg: "#eef2ff", text: "#2445a9", border: "#c7d5fe" },
  { dot: "#0f9488", bg: "#ecfdf5", text: "#0d746a", border: "#a7f3d0" },
  { dot: "#d97706", bg: "#fffbeb", text: "#b45309", border: "#fde68a" },
  { dot: "#9333ea", bg: "#faf5ff", text: "#7e22ce", border: "#e9d5ff" },
  { dot: "#e11d48", bg: "#fff1f2", text: "#be123c", border: "#fecdd3" },
  { dot: "#0284c7", bg: "#f0f9ff", text: "#0369a1", border: "#bae6fd" },
];

export const ANNOTATION_COLORS = [
  { label: "墨黑", value: "#111827" },
  { label: "深藍", value: "#1d4ed8" },
  { label: "朱紅", value: "#dc2626" },
  { label: "翠綠", value: "#15803d" },
  { label: "亮橘", value: "#ea580c" },
];

export const BLANK_SOURCE_ID = "__blank__";

export const A4_SIZE = { width: 595.28, height: 841.89 };
