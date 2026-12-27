"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpDown,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileArchive,
  FilePlus,
  FilePlus2,
  Files,
  FolderOpen,
  Grid3X3,
  LayoutPanelLeft,
  ListRestart,
  LoaderCircle,
  Maximize2,
  PenTool,
  Redo2,
  RotateCcw,
  RotateCw,
  Scissors,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { Toaster } from "@/components/ui/sonner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  createBlankPageItem,
  createCompressionBenchmark,
  ensurePdfWorker,
  estimateFromBenchmark,
  exportPagesToPdf,
  formatBytes,
  loadPdfFile,
  normalizeRotation,
  reorder,
  safeFileName,
  stripPdfExtension,
  suggestOutputName,
  triggerPdfDownload,
  type CompressionBenchmark,
} from "@/lib/pdf/engine";
import {
  type CompressionMode,
  type ImportProgress,
  type PageAnnotation,
  type PageItem,
  type PdfSource,
  type ProjectSnapshot,
} from "@/lib/pdf/types";
import { PageAnnotateModal } from "./PageAnnotateModal";
import { PagePreviewModal } from "./PagePreviewModal";
import { SmartSelectPopover } from "./SmartSelectPopover";
import {
  DocumentDragOverlayCard,
  PageDragOverlayCard,
  SortableDocumentCard,
  SortablePageCard,
  SortableSourceRow,
} from "./SortableCards";

type ActiveView = "documents" | "pages";

const EMPTY_PROGRESS: ImportProgress = {
  active: false,
  currentFile: "",
  fileIndex: 0,
  totalFiles: 0,
  pageIndex: 0,
  totalPages: 0,
};

const MAX_SIZE_PRESETS = [1, 2, 5, 10];

export function PdfWorkbench() {
  const [documents, setDocuments] = useState<PdfSource[]>([]);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [activeView, setActiveView] = useState<ActiveView>("documents");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<ProjectSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<ProjectSnapshot[]>([]);
  const [importProgress, setImportProgress] = useState<ImportProgress>(EMPTY_PROGRESS);
  const [dropActive, setDropActive] = useState(false);
  const [gridSize, setGridSize] = useState(195);
  const [outputBaseName, setOutputBaseName] = useState("編排完成");
  const [exporting, setExporting] = useState(false);
  const [previewPageId, setPreviewPageId] = useState<string | null>(null);
  const [annotatePageId, setAnnotatePageId] = useState<string | null>(null);
  const [activeDragDocId, setActiveDragDocId] = useState<string | null>(null);
  const [activeDragPageId, setActiveDragPageId] = useState<string | null>(null);
  const [mobileFilesOpen, setMobileFilesOpen] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportScope, setExportScope] = useState<"all" | "selected">("all");
  const [compressionMode, setCompressionMode] = useState<CompressionMode>("none");
  const [maxSizeInput, setMaxSizeInput] = useState("2");
  const [benchmarkEntry, setBenchmarkEntry] = useState<{
    key: string;
    benchmark: CompressionBenchmark | null;
  } | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pageBoardRef = useRef<HTMLDivElement>(null);
  const customNameTouchedRef = useRef(false);
  const nextColorIndexRef = useRef(0);
  const dragDepthRef = useRef(0);

  // Mirror latest documents & pages to avoid stale closures during async imports
  const projectRef = useRef<ProjectSnapshot>({ documents: [], pages: [] });
  useEffect(() => {
    projectRef.current = { documents, pages };
  }, [documents, pages]);

  useEffect(() => {
    ensurePdfWorker();
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const sourceById = useMemo(
    () => new Map(documents.map((source) => [source.id, source])),
    [documents],
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const totalSize = useMemo(
    () => documents.reduce((sum, source) => sum + source.size, 0),
    [documents],
  );
  const activePageCountBySource = useMemo(() => {
    const counts = new Map<string, number>();
    for (const page of pages) {
      counts.set(page.sourceId, (counts.get(page.sourceId) ?? 0) + 1);
    }
    return counts;
  }, [pages]);

  const highlightedSourceIds = useMemo(() => {
    const set = new Set<string>();
    for (const page of pages) {
      if (selectedSet.has(page.id)) {
        set.add(page.sourceId);
      }
    }
    return set;
  }, [pages, selectedSet]);

  const syncSuggestedName = useCallback((nextDocuments: PdfSource[]) => {
    if (customNameTouchedRef.current) return;
    setOutputBaseName(stripPdfExtension(suggestOutputName(nextDocuments)));
  }, []);

  const commit = useCallback(
    (nextDocuments: PdfSource[], nextPages: PageItem[]) => {
      const current = projectRef.current;
      setUndoStack((history) => [...history.slice(-29), current]);
      setRedoStack([]);
      projectRef.current = { documents: nextDocuments, pages: nextPages };
      setDocuments(nextDocuments);
      setPages(nextPages);
      syncSuggestedName(nextDocuments);
    },
    [syncSuggestedName],
  );

  const undo = useCallback(() => {
    const previous = undoStack.at(-1);
    if (!previous) return;
    const current = projectRef.current;
    setRedoStack((history) => [...history.slice(-29), current]);
    setUndoStack((history) => history.slice(0, -1));
    projectRef.current = previous;
    setDocuments(previous.documents);
    setPages(previous.pages);
    setSelectedIds([]);
    setPreviewPageId(null);
    setAnnotatePageId(null);
    if (previous.documents.length === 0) {
      setActiveView("documents");
    }
    syncSuggestedName(previous.documents);
    toast("已復原上一個動作");
  }, [syncSuggestedName, undoStack]);

  const redo = useCallback(() => {
    const next = redoStack.at(-1);
    if (!next) return;
    const current = projectRef.current;
    setUndoStack((history) => [...history.slice(-29), current]);
    setRedoStack((history) => history.slice(0, -1));
    projectRef.current = next;
    setDocuments(next.documents);
    setPages(next.pages);
    setSelectedIds([]);
    setPreviewPageId(null);
    setAnnotatePageId(null);
    syncSuggestedName(next.documents);
    toast("已重做動作");
  }, [redoStack, syncSuggestedName]);

  const importFiles = useCallback(
    async (incoming: FileList | File[]) => {
      const files = Array.from(incoming).filter(
        (file) =>
          file.type === "application/pdf" ||
          file.name.toLowerCase().endsWith(".pdf"),
      );
      if (!files.length) {
        toast.error("請選擇 PDF 檔案", {
          description: "目前僅支援 .pdf 格式文件。",
        });
        return;
      }

      const wasEmpty = projectRef.current.documents.length === 0;
      const importedDocuments: PdfSource[] = [];
      const importedPages: PageItem[] = [];

      setImportProgress({
        active: true,
        currentFile: files[0].name,
        fileIndex: 1,
        totalFiles: files.length,
        pageIndex: 0,
        totalPages: 0,
      });

      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setImportProgress({
          active: true,
          currentFile: file.name,
          fileIndex: i + 1,
          totalFiles: files.length,
          pageIndex: 0,
          totalPages: 0,
        });

        try {
          const colorIndex = nextColorIndexRef.current;
          nextColorIndexRef.current += 1;

          const { source, pages: filePages } = await loadPdfFile(
            file,
            colorIndex,
            (pageIndex, totalPages) => {
              setImportProgress({
                active: true,
                currentFile: file.name,
                fileIndex: i + 1,
                totalFiles: files.length,
                pageIndex,
                totalPages,
              });
            },
          );

          importedDocuments.push(source);
          importedPages.push(...filePages);
        } catch (error) {
          console.error(error);
          toast.error(`無法讀取「${file.name}」`, {
            description: "檔案可能已加密保護、損毀或不是有效的 PDF。",
          });
        }
      }

      setImportProgress(EMPTY_PROGRESS);

      if (importedDocuments.length) {
        const latest = projectRef.current;
        const nextDocs = [...latest.documents, ...importedDocuments];
        const nextPages = [...latest.pages, ...importedPages];
        commit(nextDocs, nextPages);

        if (wasEmpty) {
          if (importedDocuments.length === 1) {
            setActiveView("pages");
            toast.success(
              `已載入「${importedDocuments[0].name}」（共 ${importedPages.length} 頁）`,
              {
                description: "已直接開啟逐頁編排；隨時可再加入其他 PDF 合併。",
              },
            );
          } else {
            setActiveView("documents");
            toast.success(
              `已加入 ${importedDocuments.length} 份 PDF（共 ${importedPages.length} 頁）`,
              {
                description: "可先拖曳調整整體順序，完成後進入逐頁編排。",
              },
            );
          }
        } else {
          toast.success(
            `已新增 ${importedDocuments.length} 份 PDF（+${importedPages.length} 頁）`,
            {
              description:
                activeView === "pages"
                  ? "新頁面已附加在最後方。"
                  : "可拖曳卡片調整整體合併順序。",
            },
          );
        }
      }

      if (fileInputRef.current) fileInputRef.current.value = "";
    },
    [activeView, commit],
  );

  const removeDocument = useCallback(
    (sourceId: string) => {
      const source = sourceById.get(sourceId);
      if (!source) return;
      const nextDocuments = documents.filter((item) => item.id !== sourceId);
      const nextPages = pages.filter((page) => page.sourceId !== sourceId);
      commit(nextDocuments, nextPages);
      setSelectedIds((ids) =>
        ids.filter((id) => nextPages.some((page) => page.id === id)),
      );
      if (nextDocuments.length === 0) {
        setActiveView("documents");
      }
      toast(`已移除「${source.name}」`, {
        description: "可按 Ctrl+Z 復原。",
      });
    },
    [commit, documents, pages, sourceById],
  );

  const clearWorkspace = useCallback(() => {
    if (!documents.length && !pages.length) return;
    commit([], []);
    setSelectedIds([]);
    setLastSelectedId(null);
    setPreviewPageId(null);
    setAnnotatePageId(null);
    setActiveView("documents");
    customNameTouchedRef.current = false;
    setOutputBaseName("編排完成");
    setClearConfirmOpen(false);
    toast("已清空工作區", { description: "可按 Ctrl+Z 復原。" });
  }, [commit, documents.length, pages.length]);

  const reorderDocumentsByIndex = useCallback(
    (from: number, to: number) => {
      if (from < 0 || to < 0 || from === to || to >= documents.length) return;
      const nextDocuments = reorder(documents, from, to);
      const blankPages = pages.filter((page) => page.kind === "blank");
      const groupedPages = nextDocuments.flatMap((source) =>
        pages.filter((page) => page.sourceId === source.id),
      );
      commit(nextDocuments, [...groupedPages, ...blankPages]);
      if (activeView === "pages") {
        toast("已依新的文件順序重新整理頁面", {
          description: "若想保留原本的混排頁序，可按 Ctrl+Z 復原。",
        });
      }
    },
    [activeView, commit, documents, pages],
  );

  const reorderDocuments = useCallback(
    (fromId: string, toId: string) => {
      const from = documents.findIndex((item) => item.id === fromId);
      const to = documents.findIndex((item) => item.id === toId);
      reorderDocumentsByIndex(from, to);
    },
    [documents, reorderDocumentsByIndex],
  );

  const reorderPages = useCallback(
    (fromId: string, toId: string) => {
      const from = pages.findIndex((item) => item.id === fromId);
      const to = pages.findIndex((item) => item.id === toId);
      if (from < 0 || to < 0 || from === to) return;
      commit(documents, reorder(pages, from, to));
    },
    [commit, documents, pages],
  );

  const handleDocDragStart = useCallback((event: DragStartEvent) => {
    setActiveDragDocId(String(event.active.id));
  }, []);

  const handleDocDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveDragDocId(null);
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      reorderDocuments(String(active.id), String(over.id));
    },
    [reorderDocuments],
  );

  const handlePageDragStart = useCallback((event: DragStartEvent) => {
    setActiveDragPageId(String(event.active.id));
  }, []);

  const handlePageDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveDragPageId(null);
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      reorderPages(String(active.id), String(over.id));
    },
    [reorderPages],
  );

  const handleToggleSelectPage = useCallback((pageId: string) => {
    setSelectedIds((ids) =>
      ids.includes(pageId)
        ? ids.filter((id) => id !== pageId)
        : [...ids, pageId],
    );
    setLastSelectedId(pageId);
  }, []);

  const handlePageCardClick = useCallback(
    (pageId: string, event: React.MouseEvent) => {
      if (event.shiftKey && lastSelectedId) {
        const start = pages.findIndex((page) => page.id === lastSelectedId);
        const end = pages.findIndex((page) => page.id === pageId);
        if (start >= 0 && end >= 0) {
          const range = pages
            .slice(Math.min(start, end), Math.max(start, end) + 1)
            .map((page) => page.id);
          setSelectedIds((ids) => Array.from(new Set([...ids, ...range])));
          return;
        }
      }

      if (event.ctrlKey || event.metaKey) {
        handleToggleSelectPage(pageId);
        return;
      }

      if (selectedIds.length === 1 && selectedIds[0] === pageId) {
        setSelectedIds([]);
        setLastSelectedId(null);
      } else {
        setSelectedIds([pageId]);
        setLastSelectedId(pageId);
      }
    },
    [handleToggleSelectPage, lastSelectedId, pages, selectedIds],
  );

  const selectSourcePages = useCallback(
    (sourceId: string) => {
      const matchingIds = pages
        .filter((page) => page.sourceId === sourceId)
        .map((page) => page.id);
      if (!matchingIds.length) {
        toast("此檔案目前沒有保留中的頁面");
        return;
      }
      setActiveView("pages");
      setSelectedIds(matchingIds);
      setLastSelectedId(matchingIds[0]);
      setMobileFilesOpen(false);
      const source = sourceById.get(sourceId);
      toast(`已選取「${source?.name ?? "檔案"}」的 ${matchingIds.length} 頁`);
    },
    [pages, sourceById],
  );

  const rotatePagesByIds = useCallback(
    (targetIds: Set<string>, delta: number) => {
      if (!targetIds.size) return;
      commit(
        documents,
        pages.map((page) =>
          targetIds.has(page.id)
            ? { ...page, rotation: normalizeRotation(page.rotation + delta) }
            : page,
        ),
      );
    },
    [commit, documents, pages],
  );

  const rotateSelected = useCallback(
    (delta: number) => rotatePagesByIds(selectedSet, delta),
    [rotatePagesByIds, selectedSet],
  );

  const rotateSinglePage = useCallback(
    (pageId: string, delta: number) => rotatePagesByIds(new Set([pageId]), delta),
    [rotatePagesByIds],
  );

  const savePageAnnotations = useCallback(
    (pageId: string, annotations: PageAnnotation[]) => {
      commit(
        documents,
        pages.map((page) =>
          page.id === pageId ? { ...page, annotations } : page,
        ),
      );
      toast.success(
        annotations.length > 0
          ? `已儲存 ${annotations.length} 筆標註`
          : "已清除該頁標註",
      );
    },
    [commit, documents, pages],
  );

  const duplicatePagesByIds = useCallback(
    (targetIds: Set<string>) => {
      if (!targetIds.size) return;
      const duplicates: string[] = [];
      const nextPages = pages.flatMap((page) => {
        if (!targetIds.has(page.id)) return [page];
        const duplicate: PageItem = {
          ...page,
          id: crypto.randomUUID(),
          annotations: page.annotations?.map((ann) => ({
            ...ann,
            id: crypto.randomUUID(),
          })),
        };
        duplicates.push(duplicate.id);
        return [page, duplicate];
      });
      commit(documents, nextPages);
      setSelectedIds(duplicates);
      toast.success(`已複製 ${duplicates.length} 頁`);
    },
    [commit, documents, pages],
  );

  const duplicateSelected = useCallback(
    () => duplicatePagesByIds(selectedSet),
    [duplicatePagesByIds, selectedSet],
  );

  const duplicateSinglePage = useCallback(
    (pageId: string) => duplicatePagesByIds(new Set([pageId])),
    [duplicatePagesByIds],
  );

  const deletePagesByIds = useCallback(
    (targetIds: Set<string>) => {
      if (!targetIds.size) return;
      const count = targetIds.size;
      commit(
        documents,
        pages.filter((page) => !targetIds.has(page.id)),
      );
      setSelectedIds((ids) => ids.filter((id) => !targetIds.has(id)));
      toast(`已刪除 ${count} 頁`, { description: "可按 Ctrl+Z 復原。" });
    },
    [commit, documents, pages],
  );

  const deleteSelected = useCallback(
    () => deletePagesByIds(selectedSet),
    [deletePagesByIds, selectedSet],
  );

  const deleteSinglePage = useCallback(
    (pageId: string) => deletePagesByIds(new Set([pageId])),
    [deletePagesByIds],
  );

  const moveSelected = useCallback(
    (where: "start" | "end") => {
      if (!selectedIds.length) return;
      const chosen = pages.filter((page) => selectedSet.has(page.id));
      const remaining = pages.filter((page) => !selectedSet.has(page.id));
      commit(
        documents,
        where === "start" ? [...chosen, ...remaining] : [...remaining, ...chosen],
      );
      toast(where === "start" ? "已移至最前方" : "已移至最後方");
    },
    [commit, documents, pages, selectedIds.length, selectedSet],
  );

  const insertBlankPage = useCallback(() => {
    let insertIndex = pages.length;
    if (selectedIds.length > 0) {
      let lastIdx = -1;
      pages.forEach((page, idx) => {
        if (selectedSet.has(page.id)) lastIdx = idx;
      });
      if (lastIdx >= 0) insertIndex = lastIdx + 1;
    }

    const referencePage = pages[Math.max(0, insertIndex - 1)];
    const blankPage = createBlankPageItem(referencePage);
    const nextPages = [...pages];
    nextPages.splice(insertIndex, 0, blankPage);
    commit(documents, nextPages);
    setSelectedIds([blankPage.id]);
    setLastSelectedId(blankPage.id);
    toast.success(`已在第 ${insertIndex + 1} 頁插入空白頁`);
  }, [commit, documents, pages, selectedIds.length, selectedSet]);

  const reverseAllPages = useCallback(() => {
    if (pages.length < 2) return;
    commit(documents, [...pages].reverse());
    toast.success("已反轉所有頁面順序");
  }, [commit, documents, pages]);

  const parsedMaxSizeMB = useMemo(() => {
    const val = Number.parseFloat(maxSizeInput);
    if (!Number.isFinite(val) || val <= 0) return 2;
    return Math.min(200, Math.max(0.1, val));
  }, [maxSizeInput]);

  const exportTargetPages = useMemo(
    () =>
      exportScope === "selected"
        ? pages.filter((page) => selectedSet.has(page.id))
        : pages,
    [exportScope, pages, selectedSet],
  );

  const benchmarkKey = useMemo(() => {
    if (!exportDialogOpen || exportTargetPages.length === 0) return null;
    return exportTargetPages
      .map((p) => `${p.id}:${p.rotation}:${p.annotations?.length ?? 0}`)
      .join("|");
  }, [exportDialogOpen, exportTargetPages]);

  const activeBenchmark =
    benchmarkKey && benchmarkEntry?.key === benchmarkKey
      ? benchmarkEntry.benchmark
      : null;
  const estimatingCompression = Boolean(
    benchmarkKey && benchmarkEntry?.key !== benchmarkKey,
  );

  useEffect(() => {
    if (!benchmarkKey || !exportTargetPages.length) return;
    let cancelled = false;
    void createCompressionBenchmark(exportTargetPages, sourceById)
      .then((benchmark) => {
        if (!cancelled) {
          setBenchmarkEntry({ key: benchmarkKey, benchmark });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBenchmarkEntry({ key: benchmarkKey, benchmark: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [benchmarkKey, exportTargetPages, sourceById]);

  const compressionEstimate = useMemo(() => {
    if (!activeBenchmark) return null;
    return estimateFromBenchmark(activeBenchmark, {
      compressionMode,
      maxSizeMB: parsedMaxSizeMB,
    });
  }, [activeBenchmark, compressionMode, parsedMaxSizeMB]);

  // Support desktop Ctrl/trackpad-pinch wheel zoom and mobile two-finger pinch zoom on the page grid
  useEffect(() => {
    const el = pageBoardRef.current;
    if (!el || activeView !== "pages") return;

    let pinchStartDist = 0;
    let pinchStartSize = 195;

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setGridSize((prev) =>
        Math.min(280, Math.max(125, Math.round(prev - event.deltaY * 0.25))),
      );
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        const [t0, t1] = [event.touches[0], event.touches[1]];
        pinchStartDist = Math.max(
          1,
          Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY),
        );
        setGridSize((current) => {
          pinchStartSize = current;
          return current;
        });
      }
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (event.touches.length === 2 && pinchStartDist > 0) {
        event.preventDefault();
        const [t0, t1] = [event.touches[0], event.touches[1]];
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        const next = Math.round(pinchStartSize * (dist / pinchStartDist));
        setGridSize(Math.min(280, Math.max(125, next)));
      }
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        pinchStartDist = 0;
      }
    };

    el.addEventListener("wheel", handleWheel, { passive: false });
    el.addEventListener("touchstart", handleTouchStart, { passive: true });
    el.addEventListener("touchmove", handleTouchMove, { passive: false });
    el.addEventListener("touchend", handleTouchEnd, { passive: true });
    return () => {
      el.removeEventListener("wheel", handleWheel);
      el.removeEventListener("touchstart", handleTouchStart);
      el.removeEventListener("touchmove", handleTouchMove);
      el.removeEventListener("touchend", handleTouchEnd);
    };
  }, [activeView]);

  const exportPdf = useCallback(
    async (
      selectedOnly = false,
      overrideMode?: CompressionMode,
    ) => {
      const targetPages = selectedOnly
        ? pages.filter((page) => selectedSet.has(page.id))
        : pages;
      if (!targetPages.length) {
        toast.error(
          selectedOnly ? "請先選取要匯出的頁面" : "目前沒有可匯出的頁面",
        );
        return;
      }

      const mode = overrideMode ?? compressionMode;
      setExporting(true);
      const loadingToast = toast.loading(
        mode === "none"
          ? `正在匯出 ${targetPages.length} 頁 PDF…`
          : `正在壓縮並匯出 ${targetPages.length} 頁 PDF…`,
      );

      try {
        const result = await exportPagesToPdf(
          targetPages,
          sourceById,
          {
            compressionMode: mode,
            maxSizeMB: parsedMaxSizeMB,
          },
          (statusText) => {
            toast.loading(statusText, { id: loadingToast });
          },
        );

        const suffixParts: string[] = [];
        if (selectedOnly) suffixParts.push(`選取${targetPages.length}頁`);
        if (result.compressed) suffixParts.push("壓縮");

        const base = stripPdfExtension(outputBaseName) || "編排完成";
        const filename = safeFileName(
          suffixParts.length ? `${base}_${suffixParts.join("_")}` : base,
        );

        triggerPdfDownload(result.bytes, filename);

        const finalSizeText = formatBytes(result.bytes.byteLength);
        if (result.compressed && result.originalBytes) {
          const savedPct = Math.max(
            0,
            Math.round(
              ((result.originalBytes - result.bytes.byteLength) /
                result.originalBytes) *
                100,
            ),
          );
          const desc =
            mode === "maxSize" && result.hitTargetLimit === false
              ? `已達最高壓縮極限（${formatBytes(result.originalBytes)} → ${finalSizeText}，頁數較多無法低於 ${parsedMaxSizeMB} MB）`
              : `${formatBytes(result.originalBytes)} → ${finalSizeText}（減少 ${savedPct}%）`;
          toast.success(`已匯出「${filename}」`, {
            id: loadingToast,
            description: desc,
          });
        } else if (mode === "maxSize" && result.hitTargetLimit) {
          toast.success(`已匯出「${filename}」（${finalSizeText}）`, {
            id: loadingToast,
            description: `原檔已小於上限 ${parsedMaxSizeMB} MB，保留完整原始畫質。`,
          });
        } else {
          toast.success(
            `已匯出「${filename}」（共 ${targetPages.length} 頁 · ${finalSizeText}）`,
            { id: loadingToast },
          );
        }

        setExportDialogOpen(false);
      } catch (error) {
        console.error(error);
        toast.error("匯出失敗", {
          id: loadingToast,
          description: "來源檔案可能含有不支援的加密保護或異常結構。",
        });
      } finally {
        setExporting(false);
      }
    },
    [compressionMode, outputBaseName, pages, parsedMaxSizeMB, selectedSet, sourceById],
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      if (previewPageId || annotatePageId || exportDialogOpen || clearConfirmOpen) return;

      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (command && key === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
      } else if (command && key === "y") {
        event.preventDefault();
        redo();
      } else if (command && key === "a" && activeView === "pages" && pages.length) {
        event.preventDefault();
        setSelectedIds(pages.map((page) => page.id));
      } else if (event.key === "Escape" && selectedIds.length > 0) {
        event.preventDefault();
        setSelectedIds([]);
        setLastSelectedId(null);
      } else if (
        activeView === "pages" &&
        selectedIds.length > 0 &&
        (event.key === "Delete" || event.key === "Backspace")
      ) {
        event.preventDefault();
        deleteSelected();
      } else if (
        activeView === "pages" &&
        selectedIds.length > 0 &&
        !command &&
        (key === "l" || event.key === "[")
      ) {
        event.preventDefault();
        rotateSelected(-90);
      } else if (
        activeView === "pages" &&
        selectedIds.length > 0 &&
        !command &&
        (key === "r" || event.key === "]")
      ) {
        event.preventDefault();
        rotateSelected(90);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activeView,
    annotatePageId,
    clearConfirmOpen,
    deleteSelected,
    exportDialogOpen,
    pages,
    previewPageId,
    redo,
    rotateSelected,
    selectedIds.length,
    undo,
  ]);

  const stageEmpty = !documents.length && !importProgress.active;
  const activeDragDoc = activeDragDocId
    ? documents.find((d) => d.id === activeDragDocId) ?? null
    : null;
  const activeDragDocIndex = activeDragDoc
    ? documents.findIndex((d) => d.id === activeDragDoc.id)
    : -1;
  const activeDragPage = activeDragPageId
    ? pages.find((p) => p.id === activeDragPageId) ?? null
    : null;
  const activeDragPageIndex = activeDragPage
    ? pages.findIndex((p) => p.id === activeDragPage.id)
    : -1;

  const annotatePageIndex = annotatePageId
    ? pages.findIndex((p) => p.id === annotatePageId)
    : -1;
  const annotatePage = annotatePageIndex >= 0 ? pages[annotatePageIndex] : null;

  const progressPercent =
    importProgress.totalPages > 0
      ? Math.round((importProgress.pageIndex / importProgress.totalPages) * 100)
      : 0;

  const openExportSettings = (
    scope: "all" | "selected",
    presetMode?: CompressionMode,
  ) => {
    setExportScope(scope);
    if (presetMode) setCompressionMode(presetMode);
    setExportDialogOpen(true);
  };

  const renderSourceRailBody = () => (
    <>
      <button
        className="drop-zone compact"
        type="button"
        disabled={importProgress.active}
        onClick={() => fileInputRef.current?.click()}
      >
        <span className="upload-orbit">
          {importProgress.active ? (
            <LoaderCircle className="animate-spin" />
          ) : (
            <UploadCloud />
          )}
        </span>
        <span>
          <strong>{importProgress.active ? "正在讀取 PDF…" : "加入 PDF 檔案"}</strong>
          <small>
            {importProgress.active
              ? `${importProgress.fileIndex}/${importProgress.totalFiles} 份`
              : "點選或直接拖曳多個檔案"}
          </small>
        </span>
      </button>

      <div className="source-list">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDocDragStart}
          onDragEnd={handleDocDragEnd}
          onDragCancel={() => setActiveDragDocId(null)}
        >
          <SortableContext
            items={documents.map((source) => source.id)}
            strategy={verticalListSortingStrategy}
          >
            {documents.map((source, index) => (
              <SortableSourceRow
                key={source.id}
                source={source}
                index={index}
                activePageCount={activePageCountBySource.get(source.id) ?? 0}
                isHighlighted={highlightedSourceIds.has(source.id)}
                onSelectSource={selectSourcePages}
                onRemove={removeDocument}
              />
            ))}
          </SortableContext>
        </DndContext>

        {!documents.length && !importProgress.active && (
          <div className="empty-file-list">
            <Files />
            <p>匯入後可拖曳調整檔案順序，點擊項目可快速選取該檔所有頁面。</p>
          </div>
        )}
      </div>

      {documents.length > 0 ? (
        <div className="rail-footer">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full text-muted-foreground hover:text-destructive"
            onClick={() => setClearConfirmOpen(true)}
          >
            <Trash2 />
            清空全部檔案
          </Button>
        </div>
      ) : (
        <div className="rail-tip">
          <Sparkles />
          <p>
            <strong>本機安全處理</strong>
            <br />
            全程在您的瀏覽器執行，不需上傳檔案到伺服器。
          </p>
        </div>
      )}
    </>
  );

  return (
    <main
      className={`app-shell ${dropActive ? "is-drop-active" : ""}`}
      onDragEnter={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          dragDepthRef.current += 1;
          setDropActive(true);
        }
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
        }
      }}
      onDragLeave={() => {
        if (dragDepthRef.current > 0) {
          dragDepthRef.current -= 1;
        }
        if (dragDepthRef.current === 0) {
          setDropActive(false);
        }
      }}
      onDrop={(event) => {
        dragDepthRef.current = 0;
        setDropActive(false);
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        void importFiles(event.dataTransfer.files);
      }}
    >
      <input
        ref={fileInputRef}
        className="sr-only"
        type="file"
        accept="application/pdf,.pdf"
        multiple
        onChange={(event) => {
          if (event.target.files?.length) {
            void importFiles(event.target.files);
          }
        }}
      />

      <header className="topbar">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true">
            <span />
            <span />
          </div>
          <div className="brand-text">
            <h1>紙頁工坊</h1>
            <p>PDF 合併・排序・手寫打字・壓縮工作台</p>
          </div>
        </div>

        <div className="topbar-actions">
          <div className="privacy-note">
            <ShieldCheck />
            <span>純本機運算，檔案不離開裝置</span>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mobile-files-btn"
            onClick={() => setMobileFilesOpen(true)}
            aria-label={`來源檔案（${documents.length} 份）`}
          >
            <FolderOpen />
            <span className="mobile-files-label">檔案</span>
            <span className="mobile-files-count">({documents.length})</span>
          </Button>

          <div className="history-group">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="toolbar-button"
              onClick={undo}
              disabled={!undoStack.length}
              aria-label="復原（Ctrl+Z）"
              title="復原（Ctrl+Z）"
            >
              <Undo2 />
              <span className="btn-label-desktop">復原</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              className="redo-button"
              onClick={redo}
              disabled={!redoStack.length}
              aria-label="重做（Ctrl+Y）"
              title="重做（Ctrl+Y）"
            >
              <Redo2 />
            </Button>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                className="export-button"
                disabled={!pages.length || exporting}
              >
                {exporting ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <Download />
                )}
                <span>匯出</span>
                <span className="export-pdf-suffix"> PDF</span>
                <ChevronDown className="export-chevron" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onClick={() => void exportPdf(false, "none")}>
                <ArrowDownToLine />
                直接匯出全部（{pages.length} 頁）
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => void exportPdf(true, "none")}
                disabled={!selectedIds.length}
              >
                <Scissors />
                只匯出已選取（{selectedIds.length} 頁）
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => openExportSettings("all", "maxSize")}
              >
                <FileArchive />
                壓縮並限制最大檔案大小…
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  openExportSettings(
                    selectedIds.length > 0 ? "selected" : "all",
                  )
                }
              >
                <Settings2 />
                自訂檔名與壓縮設定…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <section className="workspace">
        <aside className="file-rail">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">來源檔案</span>
              <h2>PDF 清單</h2>
            </div>
            <span className="count-pill">{documents.length} 份</span>
          </div>
          {renderSourceRailBody()}
        </aside>

        <section className="editor-stage">
          <div className="stage-header">
            <Tabs
              value={activeView}
              onValueChange={(value) => setActiveView(value as ActiveView)}
              className="workflow-tabs"
            >
              <TabsList className="step-tabs">
                <TabsTrigger value="documents" className="step-tab">
                  <span className="step-number">1</span>
                  <Files />
                  <span>整體 PDF 排序</span>
                </TabsTrigger>
                <TabsTrigger
                  value="pages"
                  className="step-tab"
                  disabled={!pages.length && !documents.length}
                >
                  <span className="step-number">2</span>
                  <Grid3X3 />
                  <span>個別頁面編排</span>
                  {pages.length > 0 && (
                    <em className="tab-count">{pages.length}</em>
                  )}
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {activeView === "pages" && pages.length > 0 && (
              <div className="stage-tools" aria-label="頁面工具">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.length === pages.length
                        ? []
                        : pages.map((page) => page.id),
                    )
                  }
                >
                  <Check />
                  {selectedIds.length === pages.length ? "取消全選" : "全選"}
                </Button>

                <SmartSelectPopover
                  pages={pages}
                  selectedSet={selectedSet}
                  onSelectIds={(ids, label) => {
                    setSelectedIds(ids);
                    toast(label);
                  }}
                />

                <span className="tool-divider" />

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={insertBlankPage}
                  title="在選取頁後方（或最末頁）插入空白頁"
                >
                  <FilePlus />
                  <span>插入空白頁</span>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={reverseAllPages}
                  disabled={pages.length < 2}
                  title="反轉全部頁面順序"
                >
                  <ArrowUpDown />
                  <span>反轉頁序</span>
                </Button>
              </div>
            )}
          </div>

          <div
            className="canvas-wrap"
            onClick={(event) => {
              if (
                activeView === "pages" &&
                selectedIds.length > 0 &&
                event.target === event.currentTarget
              ) {
                setSelectedIds([]);
                setLastSelectedId(null);
              }
            }}
          >
            {stageEmpty ? (
              <div className="welcome-card">
                <div className="welcome-visual" aria-hidden="true">
                  <div className="paper paper-back" />
                  <div className="paper paper-mid" />
                  <div className="paper paper-front">
                    <span />
                    <span />
                    <span />
                  </div>
                  <div className="plus-badge">
                    <FilePlus2 />
                  </div>
                </div>
                <span className="welcome-kicker">免費・免安裝・純本機處理</span>
                <h2>把 PDF 拖進來，立即開始編排</h2>
                <p>
                  支援多份合併、拖曳排序、逐頁旋轉、手寫簽名與打字標註、插入空白頁，並可自訂壓縮上限（MB）匯出。
                </p>
                <Button
                  type="button"
                  className="primary-import"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadCloud />
                  選擇 PDF 檔案
                </Button>
                <p className="shortcut-hint">
                  也可以直接將一份或多份 PDF 拖曳到視窗任意處
                </p>
              </div>
            ) : importProgress.active && !documents.length ? (
              <div className="loading-state">
                <LoaderCircle className="animate-spin" />
                <h2>正在建立頁面預覽</h2>
                <p className="loading-filename">{importProgress.currentFile}</p>
                <p className="loading-meta">
                  第 {importProgress.fileIndex} / {importProgress.totalFiles} 份
                  {importProgress.totalPages > 0
                    ? ` · 頁面 ${importProgress.pageIndex} / ${importProgress.totalPages}`
                    : ""}
                </p>
                {importProgress.totalPages > 0 && (
                  <div className="loading-progress-track">
                    <div
                      className="loading-progress-bar"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                )}
              </div>
            ) : activeView === "documents" ? (
              <div className="document-board">
                <div className="board-intro">
                  <div>
                    <span className="eyebrow">步驟 1 · 整份文件順序</span>
                    <h2>拖曳 PDF 卡片決定合併先後</h2>
                    <p>
                      左上角數字即為合併順序；也可以直接點擊卡片上的箭頭微調，或點擊眼睛圖示編輯該檔頁面。
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <FilePlus2 />
                    再加入 PDF
                  </Button>
                </div>

                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragStart={handleDocDragStart}
                  onDragEnd={handleDocDragEnd}
                  onDragCancel={() => setActiveDragDocId(null)}
                >
                  <div className="document-grid">
                    <SortableContext
                      items={documents.map((source) => source.id)}
                      strategy={rectSortingStrategy}
                    >
                      {documents.map((source, index) => (
                        <SortableDocumentCard
                          key={source.id}
                          source={source}
                          index={index}
                          total={documents.length}
                          activePageCount={activePageCountBySource.get(source.id) ?? 0}
                          onMove={reorderDocumentsByIndex}
                          onRemove={removeDocument}
                          onOpenPages={selectSourcePages}
                        />
                      ))}
                    </SortableContext>

                    <button
                      type="button"
                      className="add-document-card"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <FilePlus2 />
                      <strong>加入更多 PDF</strong>
                      <span>可隨時新增後一起合併排序</span>
                    </button>
                  </div>

                  <DragOverlay adjustScale={false}>
                    {activeDragDoc ? (
                      <DocumentDragOverlayCard
                        source={activeDragDoc}
                        index={activeDragDocIndex}
                      />
                    ) : null}
                  </DragOverlay>
                </DndContext>

                <div className="continue-bar">
                  <div>
                    <strong>共 {documents.length} 份 PDF、{pages.length} 頁</strong>
                    <span>完成整體順序後，可進入逐頁旋轉、標註與細部調整。</span>
                  </div>
                  <Button type="button" onClick={() => setActiveView("pages")}>
                    進入個別頁面編排
                    <ArrowRightToLine />
                  </Button>
                </div>
              </div>
            ) : (
              <div
                ref={pageBoardRef}
                className="page-board"
                onClick={(event) => {
                  if (
                    selectedIds.length > 0 &&
                    event.target === event.currentTarget
                  ) {
                    setSelectedIds([]);
                    setLastSelectedId(null);
                  }
                }}
              >
                <div className="page-board-topline">
                  <div className="min-w-0">
                    <span className="eyebrow">步驟 2 · 逐頁細部編排</span>
                    <h2>
                      共 {pages.length} 頁
                      {selectedIds.length > 0 && (
                        <span className="selected-inline-pill">
                          已選 {selectedIds.length} 頁
                        </span>
                      )}
                    </h2>
                    <p className="page-board-hint">
                      拖曳卡片調整順序 · 勾選左上角可多選 · 點筆圖示可手寫或打字
                    </p>
                  </div>

                  <div className="zoom-control" title="調整縮圖預覽大小">
                    <Grid3X3 />
                    <Slider
                      value={[gridSize]}
                      min={135}
                      max={260}
                      step={5}
                      onValueChange={(value) => setGridSize(value[0])}
                      aria-label="縮圖大小"
                    />
                    <Maximize2 />
                  </div>
                </div>

                {importProgress.active && (
                  <div className="inline-import-banner">
                    <LoaderCircle className="size-4 animate-spin text-primary" />
                    <span>
                      正在加入「{importProgress.currentFile}」
                      {importProgress.totalPages > 0
                        ? `（${importProgress.pageIndex}/${importProgress.totalPages} 頁）`
                        : "…"}
                    </span>
                  </div>
                )}

                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragStart={handlePageDragStart}
                  onDragEnd={handlePageDragEnd}
                  onDragCancel={() => setActiveDragPageId(null)}
                >
                  <div
                    className="page-grid"
                    style={
                      {
                        "--grid-card-min": `${gridSize}px`,
                      } as React.CSSProperties
                    }
                  >
                    <SortableContext
                      items={pages.map((page) => page.id)}
                      strategy={rectSortingStrategy}
                    >
                      {pages.map((page, index) => (
                        <SortablePageCard
                          key={page.id}
                          page={page}
                          index={index}
                          source={sourceById.get(page.sourceId)}
                          selected={selectedSet.has(page.id)}
                          onCardClick={handlePageCardClick}
                          onToggleSelect={handleToggleSelectPage}
                          onPreview={setPreviewPageId}
                          onAnnotate={setAnnotatePageId}
                          onRotate={rotateSinglePage}
                          onDuplicate={duplicateSinglePage}
                          onDelete={deleteSinglePage}
                        />
                      ))}
                    </SortableContext>

                    {!pages.length && (
                      <div className="pages-empty">
                        <ListRestart />
                        <h3>目前沒有任何頁面</h3>
                        <p>可以按 Ctrl+Z 復原，或重新加入 PDF / 插入空白頁。</p>
                        <div className="mt-4 flex flex-wrap justify-center gap-2">
                          {undoStack.length > 0 && (
                            <Button type="button" variant="outline" onClick={undo}>
                              <Undo2 />
                              復原刪除
                            </Button>
                          )}
                          <Button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <UploadCloud />
                            加入 PDF
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>

                  <DragOverlay adjustScale={false}>
                    {activeDragPage ? (
                      <PageDragOverlayCard
                        page={activeDragPage}
                        index={activeDragPageIndex}
                        source={sourceById.get(activeDragPage.sourceId)}
                        selectedCount={selectedIds.length}
                      />
                    ) : null}
                  </DragOverlay>
                </DndContext>

                {selectedIds.length > 0 && (
                  <div
                    className="floating-selection-bar"
                    role="toolbar"
                    aria-label="已選取頁面批次操作"
                  >
                    <span className="floating-count">
                      已選 <strong>{selectedIds.length}</strong> 頁
                    </span>
                    <div className="floating-actions">
                      {selectedIds.length === 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setAnnotatePageId(selectedIds[0])}
                          title="在這頁手寫或打字"
                        >
                          <PenTool />
                          <span>標註</span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => rotateSelected(-90)}
                        title="向左旋轉（L）"
                      >
                        <RotateCcw />
                        <span>左轉</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => rotateSelected(90)}
                        title="向右旋轉（R）"
                      >
                        <RotateCw />
                        <span>右轉</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={duplicateSelected}
                        title="複製選取頁面"
                      >
                        <Copy />
                        <span>複製</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => moveSelected("start")}
                        title="移到最前面"
                      >
                        <ArrowLeftToLine />
                        <span>最前</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => moveSelected("end")}
                        title="移到最後面"
                      >
                        <ArrowRightToLine />
                        <span>最後</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="floating-danger"
                        onClick={deleteSelected}
                        title="刪除選取頁面（Del）"
                      >
                        <Trash2 />
                        <span>刪除</span>
                      </Button>
                      <span className="floating-sep" />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openExportSettings("selected")}
                        disabled={exporting}
                      >
                        <Scissors />
                        <span>匯出選取</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => {
                          setSelectedIds([]);
                          setLastSelectedId(null);
                        }}
                        aria-label="取消選取"
                        title="取消選取（Esc）"
                      >
                        <X />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        <aside className="inspector">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">編排資訊</span>
              <h2>
                {selectedIds.length ? `已選 ${selectedIds.length} 頁` : "專案摘要"}
              </h2>
            </div>
            <LayoutPanelLeft />
          </div>

          <div className="summary-card">
            <div>
              <span>來源文件</span>
              <strong>{documents.length} 份</strong>
            </div>
            <div>
              <span>輸出總頁數</span>
              <strong>{pages.length} 頁</strong>
            </div>
            <div>
              <span>已選取</span>
              <strong>{selectedIds.length} 頁</strong>
            </div>
            <div>
              <span>原始大小</span>
              <strong>{documents.length ? formatBytes(totalSize) : "—"}</strong>
            </div>
          </div>

          {activeView === "pages" && selectedIds.length > 0 ? (
            <div className="inspector-section selection-tools">
              <h3>批次操作已選頁面</h3>
              <div className="tool-action-grid">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => rotateSelected(-90)}
                >
                  <RotateCcw />
                  向左旋轉
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => rotateSelected(90)}
                >
                  <RotateCw />
                  向右旋轉
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={duplicateSelected}
                >
                  <Copy />
                  複製頁面
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => moveSelected("start")}
                >
                  <ArrowLeftToLine />
                  移到最前
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => moveSelected("end")}
                >
                  <ArrowRightToLine />
                  移到最後
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="danger-outline"
                  onClick={deleteSelected}
                >
                  <Trash2 />
                  刪除頁面
                </Button>
              </div>
              {selectedIds.length === 1 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full mt-2"
                  onClick={() => setAnnotatePageId(selectedIds[0])}
                >
                  <PenTool />
                  手寫 / 打字標註此頁
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="selected-export"
                disabled={exporting}
                onClick={() => openExportSettings("selected")}
              >
                <Scissors />
                匯出這 {selectedIds.length} 頁…
              </Button>
            </div>
          ) : (
            <div className="inspector-section">
              <h3>快速工具</h3>
              <div className="tool-preview-grid">
                <button
                  type="button"
                  className="inspector-quick-tile"
                  disabled={!pages.length}
                  onClick={() => {
                    setActiveView("pages");
                    insertBlankPage();
                  }}
                >
                  <FilePlus />
                  插入空白頁
                </button>
                <button
                  type="button"
                  className="inspector-quick-tile"
                  disabled={pages.length < 2}
                  onClick={() => {
                    setActiveView("pages");
                    reverseAllPages();
                  }}
                >
                  <ArrowUpDown />
                  反轉頁序
                </button>
                <button
                  type="button"
                  className="inspector-quick-tile col-span-2"
                  disabled={!pages.length}
                  onClick={() => openExportSettings("all", "maxSize")}
                >
                  <FileArchive />
                  壓縮並限制大小匯出
                </button>
              </div>
            </div>
          )}

          <div className="output-settings">
            <label htmlFor="output-name">匯出檔名</label>
            <div className="filename-input-wrap">
              <Input
                id="output-name"
                value={outputBaseName}
                onChange={(event) => {
                  customNameTouchedRef.current = true;
                  setOutputBaseName(event.target.value);
                }}
                onBlur={() => {
                  const cleaned = stripPdfExtension(outputBaseName).trim();
                  setOutputBaseName(cleaned || "編排完成");
                }}
                placeholder="編排完成"
              />
              <span className="filename-ext">.pdf</span>
            </div>
          </div>

          <div className="keyboard-card">
            <span>快捷鍵</span>
            <p>
              <kbd>Shift</kbd> 連選 · <kbd>Ctrl</kbd> 多選 · <kbd>L</kbd>/<kbd>R</kbd> 旋轉 ·{" "}
              <kbd>Del</kbd> 刪除 · <kbd>Ctrl Z</kbd> 復原 · <kbd>Esc</kbd> 取消
            </p>
          </div>
        </aside>
      </section>

      <footer className="app-footer">
        <span>powered by @charlie112787</span>
      </footer>

      {/* Mobile / Tablet Source Files Drawer */}
      <Sheet open={mobileFilesOpen} onOpenChange={setMobileFilesOpen}>
        <SheetContent side="left" className="w-[min(320px,86vw)] flex flex-col p-4">
          <SheetHeader className="p-0 pb-2 text-left">
            <SheetTitle>來源 PDF 清單（{documents.length} 份）</SheetTitle>
            <SheetDescription>
              總計 {pages.length} 頁 · {documents.length ? formatBytes(totalSize) : "尚無檔案"}
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col flex-1 min-h-0">
            {renderSourceRailBody()}
          </div>
        </SheetContent>
      </Sheet>

      {/* High-Res Page Preview Modal */}
      <PagePreviewModal
        pages={pages}
        previewPageId={previewPageId}
        sourceById={sourceById}
        onClose={() => setPreviewPageId(null)}
        onNavigate={setPreviewPageId}
        onAnnotate={setAnnotatePageId}
        onRotate={rotateSinglePage}
        onDuplicate={duplicateSinglePage}
        onDelete={deleteSinglePage}
      />

      {/* Page Handwriting & Typing Annotation Modal */}
      <PageAnnotateModal
        page={annotatePage}
        pageIndex={annotatePageIndex}
        source={annotatePage ? sourceById.get(annotatePage.sourceId) : undefined}
        onClose={() => setAnnotatePageId(null)}
        onSave={savePageAnnotations}
      />

      {/* Export & Compression Settings Dialog */}
      <Dialog open={exportDialogOpen} onOpenChange={setExportDialogOpen}>
        <DialogContent className="export-modal-content sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>匯出與壓縮設定</DialogTitle>
            <DialogDescription>
              設定輸出檔名、匯出範圍與檔案壓縮方式（可指定最大 MB 上限）。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1 overflow-y-auto max-h-[64dvh] pr-0.5">
            <div>
              <label
                htmlFor="dialog-output-name"
                className="block text-xs font-semibold text-muted-foreground mb-1.5"
              >
                檔案名稱
              </label>
              <div className="filename-input-wrap">
                <Input
                  id="dialog-output-name"
                  value={outputBaseName}
                  onChange={(e) => {
                    customNameTouchedRef.current = true;
                    setOutputBaseName(e.target.value);
                  }}
                  placeholder="編排完成"
                />
                <span className="filename-ext">.pdf</span>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-muted-foreground mb-1.5">
                匯出範圍
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={`export-scope-card ${exportScope === "all" ? "is-active" : ""}`}
                  onClick={() => setExportScope("all")}
                >
                  <ArrowDownToLine className="size-4" />
                  <strong>全部頁面</strong>
                  <span>共 {pages.length} 頁</span>
                </button>
                <button
                  type="button"
                  className={`export-scope-card ${exportScope === "selected" ? "is-active" : ""}`}
                  disabled={!selectedIds.length}
                  onClick={() => setExportScope("selected")}
                >
                  <Scissors className="size-4" />
                  <strong>已選取頁面</strong>
                  <span>
                    {selectedIds.length ? `共 ${selectedIds.length} 頁` : "尚未選取頁面"}
                  </span>
                </button>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-muted-foreground mb-1.5">
                檔案壓縮模式
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={`export-scope-card ${compressionMode === "none" ? "is-active" : ""}`}
                  onClick={() => setCompressionMode("none")}
                >
                  <strong>原始畫質</strong>
                  <span>不壓縮，保留文字向量</span>
                </button>
                <button
                  type="button"
                  className={`export-scope-card ${compressionMode === "balanced" ? "is-active" : ""}`}
                  onClick={() => setCompressionMode("balanced")}
                >
                  <strong>平衡壓縮</strong>
                  <span>兼顧清晰度與體積</span>
                </button>
                <button
                  type="button"
                  className={`export-scope-card ${compressionMode === "compact" ? "is-active" : ""}`}
                  onClick={() => setCompressionMode("compact")}
                >
                  <strong>高度壓縮</strong>
                  <span>大幅縮小，適合快速傳檔</span>
                </button>
                <button
                  type="button"
                  className={`export-scope-card ${compressionMode === "maxSize" ? "is-active" : ""}`}
                  onClick={() => setCompressionMode("maxSize")}
                >
                  <strong>限制最大大小</strong>
                  <span>自動壓縮至指定 MB 以內</span>
                </button>
              </div>

              {compressionMode === "maxSize" && (
                <div className="max-size-box mt-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label
                      htmlFor="max-size-mb"
                      className="text-xs font-semibold text-foreground"
                    >
                      目標大小上限（MB）
                    </label>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {MAX_SIZE_PRESETS.map((mb) => (
                        <button
                          key={mb}
                          type="button"
                          className={`size-chip ${
                            Number(maxSizeInput) === mb ? "is-active" : ""
                          }`}
                          onClick={() => setMaxSizeInput(String(mb))}
                        >
                          {mb} MB
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <Input
                      id="max-size-mb"
                      type="number"
                      min={0.1}
                      max={200}
                      step={0.5}
                      value={maxSizeInput}
                      onChange={(e) => setMaxSizeInput(e.target.value)}
                      className="h-9 w-28 bg-white"
                    />
                    <span className="text-xs text-muted-foreground">
                      MB 以內（若原檔已小於上限，會自動保留原始畫質）
                    </span>
                  </div>
                </div>
              )}

              {/* Live Estimated Size & Quality Preview Card */}
              <div className="estimate-summary-card mt-3" aria-live="polite">
                {estimatingCompression ? (
                  <div className="estimate-loading">
                    <LoaderCircle className="size-4 animate-spin text-primary" />
                    <span>正在估算目前大小與壓縮後結果…</span>
                  </div>
                ) : compressionEstimate ? (
                  <>
                    <div className="estimate-size-row">
                      <div className="estimate-metric">
                        <span className="estimate-label">目前預估大小</span>
                        <strong>{formatBytes(compressionEstimate.baselineBytes)}</strong>
                      </div>
                      <span className="estimate-arrow" aria-hidden="true">→</span>
                      <div className="estimate-metric">
                        <span className="estimate-label">套用後預估</span>
                        <strong className="text-primary">
                          {compressionEstimate.willCompress ? "約 " : ""}
                          {formatBytes(compressionEstimate.estimatedBytes)}
                        </strong>
                      </div>
                      <div className="estimate-delta-wrap">
                        {(() => {
                          const savedPct =
                            compressionEstimate.baselineBytes > 0
                              ? Math.round(
                                  ((compressionEstimate.baselineBytes -
                                    compressionEstimate.estimatedBytes) /
                                    compressionEstimate.baselineBytes) *
                                    100,
                                )
                              : 0;
                          if (!compressionEstimate.canMeetTarget) {
                            return (
                              <span className="estimate-badge is-warn">
                                低於上限困難
                              </span>
                            );
                          }
                          if (compressionEstimate.willCompress && savedPct > 0) {
                            return (
                              <span className="estimate-badge is-saved">
                                約省 {savedPct}%
                              </span>
                            );
                          }
                          return (
                            <span className="estimate-badge is-neutral">
                              保留原檔
                            </span>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="estimate-quality-block">
                      <div className="estimate-quality-head">
                        <span>預估品質變化</span>
                        <strong>
                          {compressionEstimate.fromQuality}% →{" "}
                          {compressionEstimate.toQuality}%（
                          {compressionEstimate.qualityLabel}）
                        </strong>
                      </div>
                      <div className="estimate-quality-track">
                        <div
                          className={`estimate-quality-bar ${
                            compressionEstimate.toQuality >= 78
                              ? "is-high"
                              : compressionEstimate.toQuality >= 55
                                ? "is-mid"
                                : "is-low"
                          }`}
                          style={{ width: `${compressionEstimate.toQuality}%` }}
                        />
                      </div>
                      <p className="estimate-detail-text">
                        {compressionEstimate.detailText}
                      </p>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground m-0">
                    尚未選取可估算的頁面
                  </p>
                )}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setExportDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={exporting || (exportScope === "selected" && !selectedIds.length)}
              onClick={() => void exportPdf(exportScope === "selected")}
            >
              {exporting ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <Download />
              )}
              {compressionMode === "none" ? "立即下載 PDF" : "壓縮並下載 PDF"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Clear All Confirmation */}
      <AlertDialog open={clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>確定要清空目前的工作區嗎？</AlertDialogTitle>
            <AlertDialogDescription>
              將移除全部 {documents.length} 份 PDF 與 {pages.length} 頁編排結果。若反悔仍可立即按 Ctrl+Z 復原。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>保留繼續編輯</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={clearWorkspace}>
              確定清空
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="global-drop-overlay" aria-hidden={!dropActive}>
        <UploadCloud />
        <strong>放開滑鼠，立即加入 PDF</strong>
        <span>支援一次拖入多份檔案，全程僅於本機處理</span>
      </div>

      <Toaster theme="light" position="top-center" richColors closeButton />
    </main>
  );
}
