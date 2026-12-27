"use client";

import { useMemo, useState } from "react";
import { CheckSquare, ListFilter, SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { parsePageRange } from "@/lib/pdf/engine";
import type { PageItem } from "@/lib/pdf/types";

export function SmartSelectPopover({
  pages,
  selectedSet,
  onSelectIds,
}: {
  pages: PageItem[];
  selectedSet: Set<string>;
  onSelectIds: (ids: string[], label: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [rangeText, setRangeText] = useState("");

  const parsed = useMemo(
    () => parsePageRange(rangeText, pages.length),
    [pages.length, rangeText],
  );

  const applyRange = () => {
    if (!parsed.indices.length) return;
    const ids = parsed.indices
      .map((idx) => pages[idx]?.id)
      .filter((id): id is string => Boolean(id));
    onSelectIds(ids, `已依範圍選取 ${ids.length} 頁`);
    setRangeText("");
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" disabled={!pages.length}>
          <ListFilter />
          智慧選取
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-3">
        <div className="space-y-3">
          <div>
            <p className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1.5">
              <CheckSquare className="size-3.5 text-primary" />
              快速批次選取
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  onSelectIds(
                    pages.map((p) => p.id),
                    `已全選 ${pages.length} 頁`,
                  );
                  setOpen(false);
                }}
              >
                全選 ({pages.length})
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  const inverted = pages
                    .filter((p) => !selectedSet.has(p.id))
                    .map((p) => p.id);
                  onSelectIds(inverted, `已反選，共 ${inverted.length} 頁`);
                  setOpen(false);
                }}
              >
                反向選取
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  const odd = pages
                    .filter((_, idx) => idx % 2 === 0)
                    .map((p) => p.id);
                  onSelectIds(odd, `已選取奇數頁（${odd.length} 頁）`);
                  setOpen(false);
                }}
              >
                奇數頁 (1, 3, 5…)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  const even = pages
                    .filter((_, idx) => idx % 2 === 1)
                    .map((p) => p.id);
                  onSelectIds(even, `已選取偶數頁（${even.length} 頁）`);
                  setOpen(false);
                }}
              >
                偶數頁 (2, 4, 6…)
              </Button>
            </div>
          </div>

          <div className="border-t pt-2.5">
            <label
              htmlFor="page-range-input"
              className="text-xs font-semibold text-foreground mb-1.5 flex items-center gap-1.5"
            >
              <SlidersHorizontal className="size-3.5 text-primary" />
              依頁碼範圍選取（1 ~ {pages.length}）
            </label>
            <div className="flex gap-1.5">
              <Input
                id="page-range-input"
                value={rangeText}
                onChange={(e) => setRangeText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyRange();
                  }
                }}
                placeholder="例如：1-3, 5, 8-10"
                className="h-8 text-xs"
              />
              <Button
                type="button"
                size="sm"
                className="h-8 px-3 text-xs"
                disabled={!parsed.indices.length}
                onClick={applyRange}
              >
                套用
              </Button>
            </div>
            {rangeText.trim() && (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                {parsed.indices.length > 0
                  ? `將選取 ${parsed.indices.length} 頁`
                  : "請輸入有效頁碼，例如 1-3, 5"}
                {parsed.invalidTokens.length > 0
                  ? `（已略過無效項目：${parsed.invalidTokens.join("、")}）`
                  : ""}
              </p>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
