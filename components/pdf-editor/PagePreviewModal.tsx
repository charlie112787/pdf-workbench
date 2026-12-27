"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  LoaderCircle,
  PenTool,
  RotateCcw,
  RotateCw,
  Trash2,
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
import { renderHighResPage } from "@/lib/pdf/engine";
import type { PageItem, PdfSource } from "@/lib/pdf/types";
import { AnnotationOverlay } from "./AnnotationOverlay";

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export function PagePreviewModal({
  pages,
  previewPageId,
  sourceById,
  onClose,
  onNavigate,
  onAnnotate,
  onRotate,
  onDuplicate,
  onDelete,
}: {
  pages: PageItem[];
  previewPageId: string | null;
  sourceById: Map<string, PdfSource>;
  onClose: () => void;
  onNavigate: (pageId: string) => void;
  onAnnotate: (pageId: string) => void;
  onRotate: (pageId: string, delta: number) => void;
  onDuplicate: (pageId: string) => void;
  onDelete: (pageId: string) => void;
}) {
  const pageIndex = previewPageId
    ? pages.findIndex((item) => item.id === previewPageId)
    : -1;
  const page = pageIndex >= 0 ? pages[pageIndex] : null;
  const source = page ? sourceById.get(page.sourceId) : undefined;
  const currentKey =
    page && page.kind === "pdf" && source
      ? `${source.id}:${page.sourcePageIndex}`
      : null;

  const [hiResEntry, setHiResEntry] = useState<{
    key: string;
    url: string | null;
  } | null>(null);
  const [viewTransform, setViewTransform] = useState<{
    pageId: string | null;
    zoom: number;
    panX: number;
    panY: number;
  }>({ pageId: null, zoom: 1, panX: 0, panY: 0 });

  const cacheRef = useRef<Map<string, string>>(new Map());
  const stageRef = useRef<HTMLDivElement>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    mode: "none" | "pan" | "pinch";
    startZoom: number;
    startPanX: number;
    startPanY: number;
    startDist: number;
    startMidX: number;
    startMidY: number;
  }>({
    mode: "none",
    startZoom: 1,
    startPanX: 0,
    startPanY: 0,
    startDist: 1,
    startMidX: 0,
    startMidY: 0,
  });

  const activeZoom = viewTransform.pageId === previewPageId ? viewTransform.zoom : 1;
  const activePanX = viewTransform.pageId === previewPageId ? viewTransform.panX : 0;
  const activePanY = viewTransform.pageId === previewPageId ? viewTransform.panY : 0;

  const transformRef = useRef({ zoom: 1, panX: 0, panY: 0 });
  useEffect(() => {
    transformRef.current = {
      zoom: activeZoom,
      panX: activePanX,
      panY: activePanY,
    };
  }, [activePanX, activePanY, activeZoom]);

  const clampPan = useCallback((panX: number, panY: number, zoom: number) => {
    if (zoom <= 1.01) return { panX: 0, panY: 0 };
    const stage = stageRef.current;
    const maxX = stage ? (stage.clientWidth * (zoom - 1)) / 2 + 120 : 400;
    const maxY = stage ? (stage.clientHeight * (zoom - 1)) / 2 + 120 : 400;
    return {
      panX: Math.max(-maxX, Math.min(maxX, panX)),
      panY: Math.max(-maxY, Math.min(maxY, panY)),
    };
  }, []);

  const applyZoom = useCallback(
    (nextZoomRaw: number, focalClientX?: number, focalClientY?: number) => {
      if (!previewPageId) return;
      const prev = transformRef.current;
      const nextZoom = clampZoom(nextZoomRaw);

      if (nextZoom <= 1.01) {
        setViewTransform({ pageId: previewPageId, zoom: 1, panX: 0, panY: 0 });
        return;
      }

      let nextPanX = prev.panX;
      let nextPanY = prev.panY;
      const stage = stageRef.current;
      if (
        stage &&
        focalClientX !== undefined &&
        focalClientY !== undefined &&
        prev.zoom > 0
      ) {
        const rect = stage.getBoundingClientRect();
        const relX = focalClientX - (rect.left + rect.width / 2);
        const relY = focalClientY - (rect.top + rect.height / 2);
        const ratio = nextZoom / prev.zoom;
        nextPanX = relX - (relX - prev.panX) * ratio;
        nextPanY = relY - (relY - prev.panY) * ratio;
      } else if (prev.zoom > 0) {
        const ratio = nextZoom / prev.zoom;
        nextPanX = prev.panX * ratio;
        nextPanY = prev.panY * ratio;
      }

      const clamped = clampPan(nextPanX, nextPanY, nextZoom);
      setViewTransform({
        pageId: previewPageId,
        zoom: nextZoom,
        panX: clamped.panX,
        panY: clamped.panY,
      });
    },
    [clampPan, previewPageId],
  );

  // Desktop mouse wheel / trackpad zoom (non-passive so page doesn't scroll)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !page) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const prev = transformRef.current.zoom;
      const factor = Math.exp(-event.deltaY * 0.002);
      applyZoom(prev * factor, event.clientX, event.clientY);
    };

    stage.addEventListener("wheel", handleWheel, { passive: false });
    return () => stage.removeEventListener("wheel", handleWheel);
  }, [applyZoom, page]);

  // High-res rendering up to 2000px for sharp zooming
  const hiResUrl =
    currentKey && hiResEntry?.key === currentKey ? hiResEntry.url : null;
  const rendering = Boolean(currentKey && hiResEntry?.key !== currentKey);

  useEffect(() => {
    if (!currentKey || !page || !source) return;

    let cancelled = false;
    const cached = cacheRef.current.get(currentKey);
    if (cached) {
      void Promise.resolve(cached).then((url) => {
        if (!cancelled) setHiResEntry({ key: currentKey, url });
      });
      return () => {
        cancelled = true;
      };
    }

    void renderHighResPage(source, page.sourcePageIndex, 2000)
      .then((url) => {
        if (cancelled) return;
        if (cacheRef.current.size > 20) {
          const firstKey = cacheRef.current.keys().next().value;
          if (firstKey) cacheRef.current.delete(firstKey);
        }
        cacheRef.current.set(currentKey, url);
        setHiResEntry({ key: currentKey, url });
      })
      .catch(() => {
        if (!cancelled) setHiResEntry({ key: currentKey, url: null });
      });

    return () => {
      cancelled = true;
    };
  }, [currentKey, page, source]);

  useEffect(() => {
    if (!page) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && pageIndex > 0) {
        event.preventDefault();
        onNavigate(pages[pageIndex - 1].id);
      } else if (event.key === "ArrowRight" && pageIndex < pages.length - 1) {
        event.preventDefault();
        onNavigate(pages[pageIndex + 1].id);
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        applyZoom(transformRef.current.zoom + 0.35);
      } else if (event.key === "-") {
        event.preventDefault();
        applyZoom(transformRef.current.zoom - 0.35);
      } else if (event.key === "0") {
        event.preventDefault();
        applyZoom(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyZoom, onNavigate, page, pageIndex, pages]);

  // Unified pointer handlers: 2-finger pinch-to-zoom on mobile + drag-to-pan when zoomed
  const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    const pts = Array.from(pointersRef.current.values());
    const cur = transformRef.current;

    if (pts.length === 2) {
      const dist = Math.max(
        1,
        Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
      );
      gestureRef.current = {
        mode: "pinch",
        startZoom: cur.zoom,
        startPanX: cur.panX,
        startPanY: cur.panY,
        startDist: dist,
        startMidX: (pts[0].x + pts[1].x) / 2,
        startMidY: (pts[0].y + pts[1].y) / 2,
      };
    } else if (pts.length === 1 && cur.zoom > 1.01) {
      gestureRef.current = {
        mode: "pan",
        startZoom: cur.zoom,
        startPanX: cur.panX,
        startPanY: cur.panY,
        startDist: 1,
        startMidX: pts[0].x,
        startMidY: pts[0].y,
      };
    }
  };

  const handleStagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId) || !previewPageId) return;
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    const pts = Array.from(pointersRef.current.values());
    const g = gestureRef.current;

    if (g.mode === "pinch" && pts.length === 2) {
      const dist = Math.max(
        1,
        Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
      );
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const nextZoom = clampZoom(g.startZoom * (dist / g.startDist));

      const stage = stageRef.current;
      let nextPanX = g.startPanX + (midX - g.startMidX);
      let nextPanY = g.startPanY + (midY - g.startMidY);
      if (stage && g.startZoom > 0) {
        const rect = stage.getBoundingClientRect();
        const relX = g.startMidX - (rect.left + rect.width / 2);
        const relY = g.startMidY - (rect.top + rect.height / 2);
        const ratio = nextZoom / g.startZoom;
        nextPanX = relX - (relX - g.startPanX) * ratio + (midX - g.startMidX);
        nextPanY = relY - (relY - g.startPanY) * ratio + (midY - g.startMidY);
      }

      const clamped = clampPan(nextPanX, nextPanY, nextZoom);
      setViewTransform({
        pageId: previewPageId,
        zoom: nextZoom,
        panX: clamped.panX,
        panY: clamped.panY,
      });
    } else if (g.mode === "pan" && pts.length === 1) {
      const dx = pts[0].x - g.startMidX;
      const dy = pts[0].y - g.startMidY;
      const clamped = clampPan(g.startPanX + dx, g.startPanY + dy, g.startZoom);
      setViewTransform({
        pageId: previewPageId,
        zoom: g.startZoom,
        panX: clamped.panX,
        panY: clamped.panY,
      });
    }
  };

  const handleStagePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    const pts = Array.from(pointersRef.current.values());
    const cur = transformRef.current;
    if (pts.length === 1 && cur.zoom > 1.01) {
      gestureRef.current = {
        mode: "pan",
        startZoom: cur.zoom,
        startPanX: cur.panX,
        startPanY: cur.panY,
        startDist: 1,
        startMidX: pts[0].x,
        startMidY: pts[0].y,
      };
    } else if (pts.length === 0) {
      gestureRef.current.mode = "none";
    }
  };

  const handleDeleteCurrent = () => {
    if (!page) return;
    const nextTarget = pages[pageIndex + 1] ?? pages[pageIndex - 1] ?? null;
    onDelete(page.id);
    if (nextTarget) {
      onNavigate(nextTarget.id);
    } else {
      onClose();
    }
  };

  return (
    <Dialog open={Boolean(page)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="preview-modal-content p-0 gap-0 overflow-hidden">
        {page && (
          <>
            <div className="preview-modal-header">
              <div className="min-w-0">
                <DialogTitle className="text-base font-semibold truncate">
                  第 {pageIndex + 1} 頁 / 共 {pages.length} 頁
                </DialogTitle>
                <DialogDescription className="text-xs truncate mt-0.5">
                  {page.kind === "blank"
                    ? "插入的空白頁"
                    : `${source?.name ?? "PDF"} · 原始第 ${page.sourcePageIndex + 1} 頁`}
                  {page.rotation !== 0 ? ` · 已旋轉 ${page.rotation}°` : ""}
                  {page.annotations?.length
                    ? ` · ${page.annotations.length} 筆標註`
                    : ""}
                </DialogDescription>
              </div>

              <div className="modal-zoom-controls" aria-label="預覽縮放控制">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  disabled={activeZoom <= MIN_ZOOM}
                  onClick={() => applyZoom(activeZoom - 0.35)}
                  aria-label="縮小"
                  title="縮小"
                >
                  <ZoomOut />
                </Button>
                <button
                  type="button"
                  className="zoom-reset-pill"
                  onClick={() => applyZoom(1)}
                  title="重設為 100%"
                >
                  {Math.round(activeZoom * 100)}%
                </button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  disabled={activeZoom >= MAX_ZOOM}
                  onClick={() => applyZoom(activeZoom + 0.35)}
                  aria-label="放大"
                  title="放大"
                >
                  <ZoomIn />
                </Button>
              </div>
            </div>

            <div
              ref={stageRef}
              className={`preview-modal-stage ${activeZoom > 1.01 ? "is-zoomed" : ""}`}
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerCancel={handleStagePointerUp}
              onDoubleClick={(e) => {
                if ((e.target as HTMLElement).closest("button")) return;
                applyZoom(activeZoom > 1.2 ? 1 : 2.2, e.clientX, e.clientY);
              }}
            >
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="preview-nav-btn is-prev"
                disabled={pageIndex <= 0}
                onClick={() => onNavigate(pages[pageIndex - 1].id)}
                aria-label="上一頁"
              >
                <ChevronLeft />
              </Button>

              <div className="preview-image-frame">
                <div
                  className="preview-zoom-layer"
                  style={{
                    transform: `translate3d(${activePanX}px, ${activePanY}px, 0) scale(${activeZoom})`,
                  }}
                >
                  <div
                    className="preview-image-box"
                    data-rotated={page.rotation % 180 !== 0 ? "true" : "false"}
                    style={{
                      transform: `rotate(${page.rotation}deg)`,
                    }}
                  >
                    <img
                      src={hiResUrl ?? page.thumbnail}
                      alt={`第 ${pageIndex + 1} 頁預覽`}
                      className="preview-image"
                      draggable={false}
                    />
                    {(page.annotations?.length ?? 0) > 0 && (
                      <AnnotationOverlay
                        annotations={page.annotations}
                        width={page.width}
                        height={page.height}
                        rotation={page.rotation}
                        matchBaseImage
                      />
                    )}
                  </div>
                </div>
                {rendering && (
                  <span className="preview-loading-pill">
                    <LoaderCircle className="size-3.5 animate-spin" />
                    高畫質載入中
                  </span>
                )}
              </div>

              <Button
                type="button"
                variant="outline"
                size="icon"
                className="preview-nav-btn is-next"
                disabled={pageIndex >= pages.length - 1}
                onClick={() => onNavigate(pages[pageIndex + 1].id)}
                aria-label="下一頁"
              >
                <ChevronRight />
              </Button>
            </div>

            <div className="preview-modal-footer">
              <div className="preview-footer-group">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const id = page.id;
                    onClose();
                    onAnnotate(id);
                  }}
                >
                  <PenTool />
                  手寫 / 打字
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onRotate(page.id, -90)}
                >
                  <RotateCcw />
                  左轉
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onRotate(page.id, 90)}
                >
                  <RotateCw />
                  右轉
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onDuplicate(page.id)}
                >
                  <Copy />
                  複製
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="danger-outline"
                  onClick={handleDeleteCurrent}
                >
                  <Trash2 />
                  刪除
                </Button>
              </div>
              <span className="preview-kbd-tip">
                滾輪／雙指縮放 · 放大後可拖曳移動 · <kbd>←</kbd> <kbd>→</kbd> 切頁
              </span>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
