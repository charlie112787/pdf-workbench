"use client";

import { useEffect, useRef } from "react";

import { drawAnnotationsOnContext, normalizeRotation } from "@/lib/pdf/engine";
import type { PageAnnotation } from "@/lib/pdf/types";

/**
 * Lightweight transparent canvas that renders a page's annotations in sync with
 * the page's natural (unrotated) or visual orientation.
 * When `matchBaseImage` is true, it sits inside the same rotated box as the page <img>
 * (so we draw at rotation = 0 relative to the unrotated image box).
 */
export function AnnotationOverlay({
  annotations,
  width,
  height,
  rotation,
  matchBaseImage = false,
  className = "",
}: {
  annotations?: PageAnnotation[];
  width: number;
  height: number;
  rotation: number;
  matchBaseImage?: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const count = annotations?.length ?? 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !annotations || annotations.length === 0) return;

    const effectiveRot = matchBaseImage ? 0 : normalizeRotation(rotation);
    const rot90 = effectiveRot % 180 !== 0;
    const visW = Math.max(1, rot90 ? height : width);
    const visH = Math.max(1, rot90 ? width : height);
    const maxDim = 480;
    const scale = maxDim / Math.max(visW, visH);

    canvas.width = Math.max(1, Math.round(visW * scale));
    canvas.height = Math.max(1, Math.round(visH * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawAnnotationsOnContext(
      ctx,
      annotations,
      canvas.width,
      canvas.height,
      effectiveRot,
    );
  }, [annotations, count, height, matchBaseImage, rotation, width]);

  if (!count) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`annotation-overlay-canvas ${className}`}
    />
  );
}
