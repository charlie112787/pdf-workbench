"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  LoaderCircle,
  PenTool,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  drawAnnotationsOnContext,
  normalizeRotation,
  renderHighResPage,
} from "@/lib/pdf/engine";
import {
  ANNOTATION_COLORS,
  type PageAnnotation,
  type PageItem,
  type PdfSource,
  type StrokeAnnotation,
  type TextAnnotation,
} from "@/lib/pdf/types";

type ToolMode = "draw" | "text";

const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;

const PEN_SIZES = [
  { label: "細", ratio: 0.0032 },
  { label: "中", ratio: 0.0062 },
  { label: "粗", ratio: 0.0115 },
];

const TEXT_SIZES = [
  { label: "小", ratio: 0.024 },
  { label: "中", ratio: 0.036 },
  { label: "大", ratio: 0.052 },
];

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

/**
 * Renders the page image rotated upright onto a canvas so drawing & text placement
 * always align 1:1 with what the user sees regardless of rotation.
 */
async function buildUprightImageUrl(
  imgSrc: string,
  rotation: number,
): Promise<string> {
  const rot = normalizeRotation(rotation);
  if (rot === 0) return imgSrc;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const rot90 = rot % 180 !== 0;
      const canvas = document.createElement("canvas");
      canvas.width = rot90 ? img.naturalHeight : img.naturalWidth;
      canvas.height = rot90 ? img.naturalWidth : img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(imgSrc);
        return;
      }
      ctx.save();
      if (rot === 90) {
        ctx.translate(canvas.width, 0);
        ctx.rotate(Math.PI / 2);
      } else if (rot === 180) {
        ctx.translate(canvas.width, canvas.height);
        ctx.rotate(Math.PI);
      } else if (rot === 270) {
        ctx.translate(0, canvas.height);
        ctx.rotate(-Math.PI / 2);
      }
      ctx.drawImage(img, 0, 0);
      ctx.restore();
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(imgSrc);
    img.src = imgSrc;
  });
}

export function PageAnnotateModal({
  page,
  pageIndex,
  source,
  onClose,
  onSave,
}: {
  page: PageItem | null;
  pageIndex: number;
  source: PdfSource | undefined;
  onClose: () => void;
  onSave: (pageId: string, annotations: PageAnnotation[]) => void;
}) {
  const [tool, setTool] = useState<ToolMode>("draw");
  const [color, setColor] = useState(ANNOTATION_COLORS[0].value);
  const [penSizeIdx, setPenSizeIdx] = useState(1);
  const [textSizeIdx, setTextSizeIdx] = useState(1);
  const [draft, setDraft] = useState<PageAnnotation[]>([]);
  const [activeTextId, setActiveTextId] = useState<string | null>(null);
  const [bgEntry, setBgEntry] = useState<{ key: string; url: string } | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoomState, setZoomState] = useState<{ pageId: string | null; value: number }>({
    pageId: null,
    value: 1,
  });

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<StrokeAnnotation | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    active: boolean;
    startZoom: number;
    startDist: number;
    startMidX: number;
    startMidY: number;
    startScrollLeft: number;
    startScrollTop: number;
  }>({
    active: false,
    startZoom: 1,
    startDist: 1,
    startMidX: 0,
    startMidY: 0,
    startScrollLeft: 0,
    startScrollTop: 0,
  });
  const draggingTextRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const pageId = page?.id ?? null;
  const zoom = zoomState.pageId === pageId ? zoomState.value : 1;
  const zoomRef = useRef(1);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  const currentRot = page ? normalizeRotation(page.rotation) : 0;
  const rot90 = currentRot % 180 !== 0;
  const visAspect = page
    ? (rot90 ? page.height : page.width) / Math.max(1, rot90 ? page.width : page.height)
    : 0.707;

  const boardW = Math.round(stageSize.w * zoom);
  const boardH = Math.round(stageSize.h * zoom);

  const bgKey = page
    ? `${page.id}:${currentRot}:${source?.id ?? "blank"}:${page.sourcePageIndex}`
    : null;
  const bgUrl = bgKey && bgEntry?.key === bgKey ? bgEntry.url : null;
  const loadingBg = Boolean(bgKey && bgEntry?.key !== bgKey);

  const setZoomAtPoint = useCallback(
    (nextZoomRaw: number, focalClientX?: number, focalClientY?: number) => {
      if (!pageId) return;
      const wrap = stageWrapRef.current;
      const prevZoom = zoomRef.current;
      const nextZoom = clampZoom(nextZoomRaw);
      if (nextZoom === prevZoom) return;

      let anchorContentX = 0.5;
      let anchorContentY = 0.5;
      let offsetInViewX = 0;
      let offsetInViewY = 0;

      if (wrap) {
        const rect = wrap.getBoundingClientRect();
        offsetInViewX =
          focalClientX !== undefined ? focalClientX - rect.left : rect.width / 2;
        offsetInViewY =
          focalClientY !== undefined ? focalClientY - rect.top : rect.height / 2;
        const prevContentW = Math.max(1, stageSize.w * prevZoom);
        const prevContentH = Math.max(1, stageSize.h * prevZoom);
        anchorContentX = (wrap.scrollLeft + offsetInViewX) / prevContentW;
        anchorContentY = (wrap.scrollTop + offsetInViewY) / prevContentH;
      }

      setZoomState({ pageId, value: nextZoom });

      if (wrap) {
        window.requestAnimationFrame(() => {
          const nextContentW = stageSize.w * nextZoom;
          const nextContentH = stageSize.h * nextZoom;
          wrap.scrollLeft = Math.max(0, anchorContentX * nextContentW - offsetInViewX);
          wrap.scrollTop = Math.max(0, anchorContentY * nextContentH - offsetInViewY);
        });
      }
    },
    [pageId, stageSize.h, stageSize.w],
  );

  // Sync draft when opening a page
  useEffect(() => {
    if (!page) return;
    let cancelled = false;
    void Promise.resolve(page.annotations ?? []).then((initial) => {
      if (!cancelled) {
        setDraft(initial.map((item) => ({ ...item })));
        setActiveTextId(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [page]);

  // Load upright high-res background image (up to 1800px so zoomed drawing stays crisp)
  useEffect(() => {
    if (!page || !bgKey) return;
    let cancelled = false;

    const load = async () => {
      try {
        const rawUrl =
          page.kind === "pdf" && source
            ? await renderHighResPage(source, page.sourcePageIndex, 1800)
            : page.thumbnail;
        const upright = await buildUprightImageUrl(rawUrl, page.rotation);
        if (!cancelled) {
          setBgEntry({ key: bgKey, url: upright });
        }
      } catch {
        const fallback = await buildUprightImageUrl(page.thumbnail, page.rotation);
        if (!cancelled) {
          setBgEntry({ key: bgKey, url: fallback });
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [bgKey, page, source]);

  // Compute fitted 100% board size inside modal stage
  const recomputeStageSize = useCallback(() => {
    const wrap = stageWrapRef.current;
    if (!wrap) return;
    const padX = 24;
    const padY = 24;
    const availW = Math.max(180, wrap.clientWidth - padX);
    const availH = Math.max(180, wrap.clientHeight - padY);

    let w = availW;
    let h = w / visAspect;
    if (h > availH) {
      h = availH;
      w = h * visAspect;
    }
    setStageSize({ w: Math.round(w), h: Math.round(h) });
  }, [visAspect]);

  useEffect(() => {
    if (!pageId) return;
    const frame = window.requestAnimationFrame(recomputeStageSize);
    const wrap = stageWrapRef.current;
    if (!wrap || typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", recomputeStageSize);
      return () => {
        window.cancelAnimationFrame(frame);
        window.removeEventListener("resize", recomputeStageSize);
      };
    }
    const observer = new ResizeObserver(recomputeStageSize);
    observer.observe(wrap);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [pageId, recomputeStageSize]);

  // Desktop wheel zoom on annotate stage
  useEffect(() => {
    const wrap = stageWrapRef.current;
    if (!wrap || !pageId) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * 0.002);
      setZoomAtPoint(zoomRef.current * factor, event.clientX, event.clientY);
    };

    wrap.addEventListener("wheel", handleWheel, { passive: false });
    return () => wrap.removeEventListener("wheel", handleWheel);
  }, [pageId, setZoomAtPoint]);

  // Redraw strokes & rotated/non-editable text onto canvas
  const redrawCanvas = useCallback(
    (extraStroke?: StrokeAnnotation | null) => {
      const canvas = drawCanvasRef.current;
      if (!canvas || boardW <= 0 || boardH <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(boardW * dpr);
      const targetH = Math.round(boardH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, targetW, targetH);

      const canvasItems: PageAnnotation[] = draft.filter((item) => {
        if (item.kind === "stroke") return true;
        return normalizeRotation(currentRot - item.baseRotation) !== 0;
      });
      if (extraStroke) canvasItems.push(extraStroke);

      drawAnnotationsOnContext(ctx, canvasItems, targetW, targetH, currentRot);
    },
    [boardH, boardW, currentRot, draft],
  );

  useEffect(() => {
    redrawCanvas(activeStrokeRef.current);
  }, [redrawCanvas]);

  const getNormalizedPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(
      1,
      Math.max(0, (event.clientX - rect.left) / Math.max(rect.width, 1)),
    );
    const y = Math.min(
      1,
      Math.max(0, (event.clientY - rect.top) / Math.max(rect.height, 1)),
    );
    return { x, y };
  };

  const handleCanvasPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!page) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    // Two-finger pinch-to-zoom + two-finger pan on touch devices
    if (pointersRef.current.size === 2) {
      // Cancel any accidental stroke started by the first finger
      if (activeStrokeRef.current) {
        activeStrokeRef.current = null;
        redrawCanvas(null);
      }
      const pts = Array.from(pointersRef.current.values());
      const wrap = stageWrapRef.current;
      pinchRef.current = {
        active: true,
        startZoom: zoomRef.current,
        startDist: Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
        startMidX: (pts[0].x + pts[1].x) / 2,
        startMidY: (pts[0].y + pts[1].y) / 2,
        startScrollLeft: wrap?.scrollLeft ?? 0,
        startScrollTop: wrap?.scrollTop ?? 0,
      };
      return;
    }

    if (pinchRef.current.active) return;

    if (tool === "text") {
      const pt = getNormalizedPoint(event);
      const newText: TextAnnotation = {
        id: crypto.randomUUID(),
        kind: "text",
        x: Math.min(0.82, Math.max(0.02, pt.x)),
        y: Math.min(0.92, Math.max(0.02, pt.y)),
        text: "",
        color,
        fontSizeRatio: TEXT_SIZES[textSizeIdx].ratio,
        baseRotation: currentRot,
      };
      setDraft((prev) => [
        ...prev.filter((item) => item.kind !== "text" || item.text.trim() !== ""),
        newText,
      ]);
      setActiveTextId(newText.id);
      return;
    }

    setActiveTextId(null);
    const pt = getNormalizedPoint(event);
    const stroke: StrokeAnnotation = {
      id: crypto.randomUUID(),
      kind: "stroke",
      points: [pt],
      color,
      widthRatio: PEN_SIZES[penSizeIdx].ratio,
      baseRotation: currentRot,
    };
    activeStrokeRef.current = stroke;
    redrawCanvas(stroke);
  };

  const handleCanvasPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointersRef.current.has(event.pointerId)) {
      pointersRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
    }

    if (pinchRef.current.active && pointersRef.current.size === 2 && pageId) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const nextZoom = clampZoom(pinchRef.current.startZoom * (dist / pinchRef.current.startDist));

      const wrap = stageWrapRef.current;
      setZoomState({ pageId, value: nextZoom });
      if (wrap) {
        const dx = midX - pinchRef.current.startMidX;
        const dy = midY - pinchRef.current.startMidY;
        const scaleRatio = nextZoom / pinchRef.current.startZoom;
        const rect = wrap.getBoundingClientRect();
        const relMidX = pinchRef.current.startMidX - rect.left;
        const relMidY = pinchRef.current.startMidY - rect.top;
        window.requestAnimationFrame(() => {
          wrap.scrollLeft = Math.max(
            0,
            (pinchRef.current.startScrollLeft + relMidX) * scaleRatio - relMidX - dx,
          );
          wrap.scrollTop = Math.max(
            0,
            (pinchRef.current.startScrollTop + relMidY) * scaleRatio - relMidY - dy,
          );
        });
      }
      return;
    }

    const stroke = activeStrokeRef.current;
    if (!stroke) return;
    const pt = getNormalizedPoint(event);
    const last = stroke.points[stroke.points.length - 1];
    if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.002) return;
    stroke.points.push(pt);
    redrawCanvas(stroke);
  };

  const finishStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2 && pinchRef.current.active) {
      if (pointersRef.current.size === 0) {
        pinchRef.current.active = false;
      }
      return;
    }

    const stroke = activeStrokeRef.current;
    if (!stroke) return;
    activeStrokeRef.current = null;
    setDraft((prev) => [...prev, stroke]);
  };

  // Dragging text boxes
  const handleTextDragStart = (
    event: React.PointerEvent<HTMLButtonElement>,
    item: TextAnnotation,
  ) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    draggingTextRef.current = {
      id: item.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origX: item.x,
      origY: item.y,
    };
    setActiveTextId(item.id);
  };

  const handleTextDragMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = draggingTextRef.current;
    if (!drag || boardW <= 0 || boardH <= 0) return;
    const dx = (event.clientX - drag.startClientX) / boardW;
    const dy = (event.clientY - drag.startClientY) / boardH;
    const nextX = Math.min(0.92, Math.max(0.01, drag.origX + dx));
    const nextY = Math.min(0.94, Math.max(0.01, drag.origY + dy));
    setDraft((prev) =>
      prev.map((item) =>
        item.id === drag.id && item.kind === "text"
          ? { ...item, x: nextX, y: nextY }
          : item,
      ),
    );
  };

  const handleTextDragEnd = () => {
    draggingTextRef.current = null;
  };

  const handleUndoAnnotation = () => {
    setDraft((prev) => prev.slice(0, -1));
    setActiveTextId(null);
  };

  const handleSave = () => {
    if (!page) return;
    const cleaned = draft.filter(
      (item) => item.kind === "stroke" || item.text.trim().length > 0,
    );
    onSave(page.id, cleaned);
    onClose();
  };

  const editableTexts = draft.filter(
    (item): item is TextAnnotation =>
      item.kind === "text" &&
      normalizeRotation(currentRot - item.baseRotation) === 0,
  );

  return (
    <Dialog open={Boolean(page)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="annotate-modal-content p-0 gap-0 overflow-hidden">
        {page && (
          <>
            <div className="annotate-header">
              <div className="min-w-0">
                <DialogTitle className="text-base font-semibold truncate">
                  手寫 / 打字標註 · 第 {pageIndex + 1} 頁
                </DialogTitle>
                <DialogDescription className="text-xs truncate mt-0.5">
                  {tool === "draw"
                    ? "單指／滑鼠自由繪畫 · 滾輪或雙指可縮放畫布"
                    : "點擊頁面任意處打字 · 滾輪或雙指可縮放畫布"}
                </DialogDescription>
              </div>

              <div className="modal-zoom-controls" aria-label="畫布縮放控制">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  disabled={zoom <= MIN_ZOOM}
                  onClick={() => setZoomAtPoint(zoom - 0.35)}
                  aria-label="縮小畫布"
                  title="縮小畫布"
                >
                  <ZoomOut />
                </Button>
                <button
                  type="button"
                  className="zoom-reset-pill"
                  onClick={() => setZoomAtPoint(1)}
                  title="重設為 100%"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  disabled={zoom >= MAX_ZOOM}
                  onClick={() => setZoomAtPoint(zoom + 0.35)}
                  aria-label="放大畫布"
                  title="放大畫布"
                >
                  <ZoomIn />
                </Button>
              </div>
            </div>

            <div className="annotate-toolbar">
              <div className="annotate-tool-group">
                <Button
                  type="button"
                  size="sm"
                  variant={tool === "draw" ? "default" : "outline"}
                  onClick={() => {
                    setTool("draw");
                    setActiveTextId(null);
                  }}
                >
                  <PenTool />
                  手寫
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={tool === "text" ? "default" : "outline"}
                  onClick={() => setTool("text")}
                >
                  <Type />
                  打字
                </Button>
              </div>

              <div className="annotate-color-group" role="radiogroup" aria-label="標註顏色">
                {ANNOTATION_COLORS.map((swatch) => (
                  <button
                    key={swatch.value}
                    type="button"
                    className={`color-swatch ${color === swatch.value ? "is-active" : ""}`}
                    style={{ backgroundColor: swatch.value }}
                    title={swatch.label}
                    aria-label={swatch.label}
                    aria-checked={color === swatch.value}
                    role="radio"
                    onClick={() => {
                      setColor(swatch.value);
                      if (activeTextId) {
                        setDraft((prev) =>
                          prev.map((item) =>
                            item.id === activeTextId
                              ? { ...item, color: swatch.value }
                              : item,
                          ),
                        );
                      }
                    }}
                  />
                ))}
              </div>

              <div className="annotate-size-group" aria-label={tool === "draw" ? "筆畫粗細" : "文字大小"}>
                {(tool === "draw" ? PEN_SIZES : TEXT_SIZES).map((preset, idx) => {
                  const isActive =
                    tool === "draw" ? penSizeIdx === idx : textSizeIdx === idx;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      className={`size-chip ${isActive ? "is-active" : ""}`}
                      onClick={() => {
                        if (tool === "draw") {
                          setPenSizeIdx(idx);
                        } else {
                          setTextSizeIdx(idx);
                          if (activeTextId) {
                            setDraft((prev) =>
                              prev.map((item) =>
                                item.id === activeTextId && item.kind === "text"
                                  ? { ...item, fontSizeRatio: preset.ratio }
                                  : item,
                              ),
                            );
                          }
                        }
                      }}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="annotate-tool-group ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!draft.length}
                  onClick={handleUndoAnnotation}
                  title="復原上一筆"
                >
                  <Undo2 />
                  <span>復原</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="danger-outline"
                  disabled={!draft.length}
                  onClick={() => {
                    setDraft([]);
                    setActiveTextId(null);
                  }}
                  title="清除本頁所有標註"
                >
                  <Trash2 />
                  <span>清除</span>
                </Button>
              </div>
            </div>

            <div className="annotate-stage" ref={stageWrapRef}>
              {boardW > 0 && boardH > 0 && (
                <div className="annotate-scroll-inner">
                  <div
                    className={`annotate-board ${tool === "draw" ? "is-draw-mode" : "is-text-mode"}`}
                    style={{ width: boardW, height: boardH }}
                  >
                    {bgUrl ? (
                      <img
                        src={bgUrl}
                        alt="頁面底圖"
                        className="annotate-bg-img"
                        draggable={false}
                      />
                    ) : (
                      <div className="annotate-bg-loading">
                        <LoaderCircle className="size-6 animate-spin text-primary" />
                      </div>
                    )}

                    <canvas
                      ref={drawCanvasRef}
                      className="annotate-draw-canvas"
                      onPointerDown={handleCanvasPointerDown}
                      onPointerMove={handleCanvasPointerMove}
                      onPointerUp={finishStroke}
                      onPointerCancel={finishStroke}
                    />

                    {editableTexts.map((item) => {
                      const isActive = activeTextId === item.id;
                      const fontSizePx = Math.max(11, item.fontSizeRatio * boardW);
                      return (
                        <div
                          key={item.id}
                          className={`annotate-text-node ${isActive ? "is-active" : ""}`}
                          style={{
                            left: `${item.x * 100}%`,
                            top: `${item.y * 100}%`,
                            pointerEvents: tool === "draw" ? "none" : "auto",
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveTextId(item.id);
                            setColor(item.color);
                          }}
                        >
                          {tool === "text" && (
                            <div className="annotate-text-controls">
                              <button
                                type="button"
                                className="annotate-text-move"
                                title="拖曳移動文字位置"
                                onPointerDown={(e) => handleTextDragStart(e, item)}
                                onPointerMove={handleTextDragMove}
                                onPointerUp={handleTextDragEnd}
                                onPointerCancel={handleTextDragEnd}
                              >
                                移動
                              </button>
                              <button
                                type="button"
                                className="annotate-text-delete"
                                aria-label="刪除此文字"
                                title="刪除此文字"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDraft((prev) => prev.filter((x) => x.id !== item.id));
                                  if (activeTextId === item.id) setActiveTextId(null);
                                }}
                              >
                                <X />
                              </button>
                            </div>
                          )}
                          <textarea
                            value={item.text}
                            autoFocus={isActive}
                            rows={Math.max(1, item.text.split("\n").length)}
                            placeholder="在此輸入文字…"
                            className="annotate-textarea"
                            style={{
                              color: item.color,
                              fontSize: `${fontSizePx}px`,
                              lineHeight: 1.28,
                            }}
                            onFocus={() => setActiveTextId(item.id)}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraft((prev) =>
                                prev.map((x) =>
                                  x.id === item.id && x.kind === "text"
                                    ? { ...x, text: val }
                                    : x,
                                ),
                              );
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                e.stopPropagation();
                                setActiveTextId(null);
                              }
                            }}
                          />
                        </div>
                      );
                    })}

                    {loadingBg && bgUrl && (
                      <span className="preview-loading-pill">
                        <LoaderCircle className="size-3.5 animate-spin" />
                        高畫質載入中
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="annotate-footer">
              <span className="text-xs text-muted-foreground">
                共 {draft.filter((d) => d.kind === "stroke" || d.text.trim()).length} 筆標註 · 縮放 {Math.round(zoom * 100)}%
              </span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  取消
                </Button>
                <Button type="button" size="sm" onClick={handleSave}>
                  <Check />
                  套用標註
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
