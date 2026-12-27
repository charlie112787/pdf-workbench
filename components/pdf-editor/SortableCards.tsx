"use client";

import type React from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Eye,
  FileText,
  GripVertical,
  Image as ImageIcon,
  PenTool,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { Button } from "@/components/ui/button";
import { formatBytes, getSourceColor } from "@/lib/pdf/engine";
import type { PageItem, PdfSource } from "@/lib/pdf/types";
import { AnnotationOverlay } from "./AnnotationOverlay";

/**
 * Computes CSS transform for rotated thumbnails inside a 4:5 preview frame
 * so 90° / 270° pages never clip or shrink unnecessarily.
 */
function getRotatedImageTransform(page: PageItem): string {
  const rot = ((page.rotation % 360) + 360) % 360;
  if (rot === 0) return "none";
  if (rot === 180) return "rotate(180deg)";

  const frameW = 0.8 * 0.86;
  const frameH = 1.0 * 0.86;
  const naturalW = Math.max(page.width, 1);
  const naturalH = Math.max(page.height, 1);

  const baseScale = Math.min(frameW / naturalW, frameH / naturalH);
  const renderedW = naturalW * baseScale;
  const renderedH = naturalH * baseScale;

  const rotScale = Math.min(frameW / renderedH, frameH / renderedW);
  return `rotate(${rot}deg) scale(${rotScale.toFixed(4)})`;
}

function getThumbBoxStyle(page: PageItem): React.CSSProperties {
  const naturalW = Math.max(page.width, 1);
  const naturalH = Math.max(page.height, 1);
  const isWiderThanFrame = naturalW / naturalH >= 0.8;

  return {
    aspectRatio: `${naturalW} / ${naturalH}`,
    ...(isWiderThanFrame ? { width: "86%" } : { height: "86%" }),
    transform: getRotatedImageTransform(page),
  };
}

export function SortableSourceRow({
  source,
  index,
  activePageCount,
  isHighlighted,
  onSelectSource,
  onRemove,
}: {
  source: PdfSource;
  index: number;
  activePageCount: number;
  isHighlighted: boolean;
  onSelectSource: (sourceId: string) => void;
  onRemove: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: source.id });
  const color = getSourceColor(source.colorIndex);

  return (
    <article
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`source-row ${isDragging ? "is-dragging" : ""} ${
        isHighlighted ? "is-highlighted" : ""
      }`}
      onClick={() => onSelectSource(source.id)}
      title="點擊可選取此檔案的所有頁面，或拖曳左側握把調整順序"
    >
      <button
        type="button"
        className="row-drag-handle"
        aria-label={`拖曳調整 ${source.name} 的順序`}
        {...attributes}
        {...listeners}
        onClick={(e) => e.stopPropagation()}
      >
        <GripVertical className="row-grip" />
      </button>

      <div className="source-thumb">
        {source.thumbnails[0] ? (
          <img src={source.thumbnails[0]} alt="" draggable={false} />
        ) : (
          <ImageIcon />
        )}
        <span style={{ backgroundColor: color.dot }}>{index + 1}</span>
      </div>

      <div className="source-meta">
        <div className="source-title-line">
          <i className="source-color-dot" style={{ backgroundColor: color.dot }} />
          <strong title={source.name}>{source.name}</strong>
        </div>
        <span>
          {activePageCount === source.pageCount
            ? `${source.pageCount} 頁`
            : `保留 ${activePageCount}/${source.pageCount} 頁`}{" "}
          · {formatBytes(source.size)}
        </span>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="remove-source"
        onClick={(event) => {
          event.stopPropagation();
          onRemove(source.id);
        }}
        aria-label={`移除 ${source.name}`}
        title={`移除 ${source.name}`}
      >
        <X />
      </Button>
    </article>
  );
}

export function SortableDocumentCard({
  source,
  index,
  total,
  activePageCount,
  onMove,
  onRemove,
  onOpenPages,
}: {
  source: PdfSource;
  index: number;
  total: number;
  activePageCount: number;
  onMove: (fromIndex: number, toIndex: number) => void;
  onRemove: (id: string) => void;
  onOpenPages: (sourceId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: source.id });
  const color = getSourceColor(source.colorIndex);

  return (
    <article
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`document-card ${isDragging ? "is-dragging" : ""}`}
      {...attributes}
      {...listeners}
    >
      <div className="document-preview">
        {source.thumbnails[0] ? (
          <img src={source.thumbnails[0]} alt={source.name} draggable={false} />
        ) : (
          <FileText className="size-10 text-muted-foreground/40" />
        )}
        <span className="order-badge" style={{ backgroundColor: color.dot }}>
          {index + 1}
        </span>
        <span className="drag-hint">
          <GripVertical />
          拖曳排序
        </span>
      </div>

      <div className="document-info">
        <div className="document-info-text">
          <strong title={source.name}>{source.name}</strong>
          <span>
            {activePageCount === source.pageCount
              ? `${source.pageCount} 頁`
              : `保留 ${activePageCount}/${source.pageCount} 頁`}{" "}
            · {formatBytes(source.size)}
          </span>
        </div>

        <div className="document-card-actions">
          {total > 1 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={index === 0}
                onClick={(event) => {
                  event.stopPropagation();
                  onMove(index, index - 1);
                }}
                aria-label="往前移"
                title="往前移"
              >
                <ArrowLeft />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={index === total - 1}
                onClick={(event) => {
                  event.stopPropagation();
                  onMove(index, index + 1);
                }}
                aria-label="往後移"
                title="往後移"
              >
                <ArrowRight />
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={(event) => {
              event.stopPropagation();
              onOpenPages(source.id);
            }}
            aria-label={`編排 ${source.name} 的頁面`}
            title="跳轉至此檔案頁面"
          >
            <Eye />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground hover:text-destructive"
            onClick={(event) => {
              event.stopPropagation();
              onRemove(source.id);
            }}
            aria-label={`移除 ${source.name}`}
            title={`移除 ${source.name}`}
          >
            <Trash2 />
          </Button>
        </div>
      </div>
    </article>
  );
}

export function SortablePageCard({
  page,
  index,
  source,
  selected,
  onCardClick,
  onToggleSelect,
  onPreview,
  onAnnotate,
  onRotate,
  onDuplicate,
  onDelete,
}: {
  page: PageItem;
  index: number;
  source: PdfSource | undefined;
  selected: boolean;
  onCardClick: (pageId: string, event: React.MouseEvent) => void;
  onToggleSelect: (pageId: string) => void;
  onPreview: (pageId: string) => void;
  onAnnotate: (pageId: string) => void;
  onRotate: (pageId: string, delta: number) => void;
  onDuplicate: (pageId: string) => void;
  onDelete: (pageId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: page.id });
  const color = source ? getSourceColor(source.colorIndex) : null;
  const annotationCount = page.annotations?.length ?? 0;

  return (
    <article
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`page-card ${selected ? "is-selected" : ""} ${
        isDragging ? "is-dragging" : ""
      } ${page.kind === "blank" ? "is-blank-page" : ""}`}
      {...attributes}
      {...listeners}
      onClick={(event) => onCardClick(page.id, event)}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onPreview(page.id);
      }}
    >
      <div className="page-preview">
        <div
          className="page-thumb-box"
          style={getThumbBoxStyle(page)}
        >
          <img
            src={page.thumbnail}
            alt={
              page.kind === "blank"
                ? `空白頁（第 ${index + 1} 頁）`
                : `${source?.name ?? "PDF"} 第 ${page.sourcePageIndex + 1} 頁`
            }
            draggable={false}
          />
          {annotationCount > 0 && (
            <AnnotationOverlay
              annotations={page.annotations}
              width={page.width}
              height={page.height}
              rotation={page.rotation}
              matchBaseImage
            />
          )}
        </div>

        <button
          type="button"
          className="select-check"
          aria-label={selected ? "取消選取此頁" : "選取此頁（可多選）"}
          aria-pressed={selected}
          title={selected ? "取消選取" : "勾選多選"}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onToggleSelect(page.id);
          }}
        >
          {selected && <Check />}
        </button>

        <span className="page-order">{index + 1}</span>

        <div className="page-status-badges">
          {page.rotation !== 0 && (
            <span className="rotation-badge">{page.rotation}°</span>
          )}
          {annotationCount > 0 && (
            <span className="annotated-badge" title={`此頁有 ${annotationCount} 筆標註`}>
              <PenTool />
              {annotationCount}
            </span>
          )}
        </div>

        <div
          className="page-quick-actions"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="quick-action-btn"
            aria-label="放大預覽"
            title="放大預覽（雙擊頁面也可開啟）"
            onClick={() => onPreview(page.id)}
          >
            <Eye />
          </button>
          <button
            type="button"
            className="quick-action-btn"
            aria-label="手寫或打字標註"
            title="手寫 / 打字標註"
            onClick={() => onAnnotate(page.id)}
          >
            <PenTool />
          </button>
          <button
            type="button"
            className="quick-action-btn"
            aria-label="向左旋轉 90°"
            title="向左旋轉 90°"
            onClick={() => onRotate(page.id, -90)}
          >
            <RotateCcw />
          </button>
          <button
            type="button"
            className="quick-action-btn"
            aria-label="向右旋轉 90°"
            title="向右旋轉 90°"
            onClick={() => onRotate(page.id, 90)}
          >
            <RotateCw />
          </button>
          <button
            type="button"
            className="quick-action-btn"
            aria-label="複製這頁"
            title="複製這頁"
            onClick={() => onDuplicate(page.id)}
          >
            <Copy />
          </button>
          <button
            type="button"
            className="quick-action-btn is-danger"
            aria-label="刪除這頁"
            title="刪除這頁"
            onClick={() => onDelete(page.id)}
          >
            <Trash2 />
          </button>
        </div>
      </div>

      <div className="page-meta">
        <div className="page-meta-text">
          <div className="page-meta-title">
            {color ? (
              <i className="source-color-dot" style={{ backgroundColor: color.dot }} />
            ) : (
              <i className="source-color-dot is-blank" />
            )}
            <strong>第 {index + 1} 頁</strong>
          </div>
          <span title={page.kind === "blank" ? "插入的空白頁" : source?.name}>
            {page.kind === "blank"
              ? "插入的空白頁"
              : `${source?.name ?? "PDF"} · 原 P.${page.sourcePageIndex + 1}`}
          </span>
        </div>
        <GripVertical className="page-grip" />
      </div>
    </article>
  );
}

export function PageDragOverlayCard({
  page,
  index,
  source,
  selectedCount,
}: {
  page: PageItem;
  index: number;
  source: PdfSource | undefined;
  selectedCount: number;
}) {
  return (
    <div className="page-card drag-overlay-card is-selected">
      <div className="page-preview">
        <div
          className="page-thumb-box"
          style={getThumbBoxStyle(page)}
        >
          <img src={page.thumbnail} alt="" draggable={false} />
        </div>
        <span className="page-order">{index + 1}</span>
        {selectedCount > 1 && (
          <span className="drag-stack-badge">移動中</span>
        )}
      </div>
      <div className="page-meta">
        <div className="page-meta-text">
          <strong>第 {index + 1} 頁</strong>
          <span>
            {page.kind === "blank"
              ? "空白頁"
              : `${source?.name ?? "PDF"} · 原 P.${page.sourcePageIndex + 1}`}
          </span>
        </div>
      </div>
    </div>
  );
}

export function DocumentDragOverlayCard({
  source,
  index,
}: {
  source: PdfSource;
  index: number;
}) {
  const color = getSourceColor(source.colorIndex);
  return (
    <div className="document-card drag-overlay-card">
      <div className="document-preview">
        {source.thumbnails[0] && (
          <img src={source.thumbnails[0]} alt="" draggable={false} />
        )}
        <span className="order-badge" style={{ backgroundColor: color.dot }}>
          {index + 1}
        </span>
      </div>
      <div className="document-info">
        <div className="document-info-text">
          <strong>{source.name}</strong>
          <span>
            {source.pageCount} 頁 · {formatBytes(source.size)}
          </span>
        </div>
      </div>
    </div>
  );
}
