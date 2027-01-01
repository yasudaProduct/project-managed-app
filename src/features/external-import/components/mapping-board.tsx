"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/utils/utils";
import type {
  ColumnMapping,
  FormattedFieldType,
  MappingPreviewDto,
  StandardFieldDto,
  TabularData,
  ValueFormatDto,
} from "@/types/external-import";

/** 「列を選ぶ」の一覧で、固定値の入力を選んだときの値 */
const CONSTANT_OPTION = "__constant__";

const FORMAT_WORD: Record<FormattedFieldType, string> = { date: "書式", time: "書式", hours: "単位" };

const WIRE_COLOR = "#059669";
const WIRE_ERROR_COLOR = "#dc2626";

type Point = { x: number; y: number };
type Wire = { fieldKey: string; column: string; from: Point; to: Point };

type Props = {
  /** 元のファイルの列 */
  columns: string[];
  /** 見本の行（見本のファイルを選んでいないときは null） */
  sampleTable: TabularData | null;
  fields: StandardFieldDto[];
  formats: Record<FormattedFieldType, ValueFormatDto[]>;
  mappings: Record<string, ColumnMapping>;
  /** 書式を自動で判定した項目 */
  autoFormatFields: ReadonlySet<string>;
  preview: MappingPreviewDto | null;
  onAssign: (fieldKey: string, column: string) => void;
  onSetConstant: (fieldKey: string, value: string) => void;
  onSetFormat: (fieldKey: string, format: string) => void;
  onClear: (fieldKey: string) => void;
};

const wirePath = (from: Point, to: Point): string => {
  const bend = Math.max(40, (to.x - from.x) / 2);
  return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`;
};

/**
 * 列の対応づけ。左に元のファイルの列、右に標準形式の項目を並べ、線でつなぐ。
 * つなぎ方は3通り: 列を項目へドラッグする／列を選んでから項目を選ぶ／項目の一覧から列を選ぶ
 */
export function MappingBoard({
  columns,
  sampleTable,
  fields,
  formats,
  mappings,
  autoFormatFields,
  preview,
  onAssign,
  onSetConstant,
  onSetFormat,
  onClear,
}: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);
  const [draggingColumn, setDraggingColumn] = useState<string | null>(null);
  const [dragPoint, setDragPoint] = useState<Point | null>(null);
  const [overField, setOverField] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{ column?: string; fieldKey?: string } | null>(null);

  const namedColumns = columns.filter((column) => column !== "");
  const usedColumns = new Set(
    Object.values(mappings).flatMap((mapping) => (mapping.kind === "column" ? [mapping.column] : []))
  );

  const relativePoint = useCallback((element: Element, side: "left" | "right"): Point => {
    const base = boardRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const rect = element.getBoundingClientRect();
    return { x: (side === "right" ? rect.right : rect.left) - base.left, y: rect.top + rect.height / 2 - base.top };
  }, []);

  const findCard = useCallback(
    (column: string) =>
      [...(boardRef.current?.querySelectorAll("[data-column]") ?? [])].find(
        (element) => element.getAttribute("data-column") === column
      ),
    []
  );

  const recomputeWires = useCallback(() => {
    const board = boardRef.current;
    if (!board) return;
    const next: Wire[] = [];
    for (const [fieldKey, mapping] of Object.entries(mappings)) {
      if (mapping.kind !== "column") continue;
      const card = findCard(mapping.column);
      const slot = board.querySelector(`[data-field="${fieldKey}"]`);
      if (card && slot) {
        next.push({ fieldKey, column: mapping.column, from: relativePoint(card, "right"), to: relativePoint(slot, "left") });
      }
    }
    setWires(next);
  }, [mappings, findCard, relativePoint]);

  // 配置が変わるたびに、線を引き直す
  useLayoutEffect(recomputeWires, [recomputeWires, columns, preview]);
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const observer = new ResizeObserver(recomputeWires);
    observer.observe(board);
    return () => observer.disconnect();
  }, [recomputeWires]);

  const assign = (fieldKey: string, column: string) => {
    onAssign(fieldKey, column);
    setSelectedColumn(null);
  };

  const errorFields = new Set(
    (preview?.rows ?? []).flatMap((row) =>
      Object.entries(row.cells).flatMap(([key, cell]) => (cell.kind === "error" ? [key] : []))
    )
  );

  /** 項目の変換の例（見本の、値のある最初の行） */
  const exampleOf = (fieldKey: string, column: string) => {
    if (!preview || !sampleTable) return null;
    const columnIndex = sampleTable.columns.indexOf(column);
    const rowIndex = preview.rows.findIndex((row) => {
      const kind = row.cells[fieldKey]?.kind;
      return kind === "ok" || kind === "error";
    });
    if (columnIndex < 0 || rowIndex < 0) return null;
    const cell = preview.rows[rowIndex].cells[fieldKey];
    const raw = sampleTable.rows[rowIndex]?.[columnIndex] ?? "";
    if (cell.kind === "ok") return { raw, text: cell.value, isError: false };
    if (cell.kind === "error") return { raw: raw === "" ? "（空）" : raw, text: cell.message, isError: true };
    return null;
  };

  const draggingFrom = draggingColumn ? findCard(draggingColumn) : undefined;
  const isHighlighted = (wire: Wire) =>
    hovered !== null && (wire.column === hovered.column || wire.fieldKey === hovered.fieldKey);
  // つながっている列か項目にカーソルがあるときだけ、ほかの線を薄くする
  const hasHighlight = wires.some(isHighlighted);
  const isDimmed = (wire: Wire) => hasHighlight && !isHighlighted(wire);

  return (
    <div
      ref={boardRef}
      className="relative grid grid-cols-1 gap-y-6 md:grid-cols-[minmax(220px,1fr)_110px_minmax(340px,1.4fr)]"
      onDragOver={(event) => {
        if (!draggingColumn || !boardRef.current) return;
        const base = boardRef.current.getBoundingClientRect();
        setDragPoint({ x: event.clientX - base.left, y: event.clientY - base.top });
      }}
    >
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 hidden h-full w-full overflow-visible md:block">
        {wires.map((wire) => (
          <path
            key={wire.fieldKey}
            d={wirePath(wire.from, wire.to)}
            fill="none"
            stroke={errorFields.has(wire.fieldKey) ? WIRE_ERROR_COLOR : WIRE_COLOR}
            strokeWidth={isHighlighted(wire) ? 3.5 : 2}
            opacity={isDimmed(wire) ? 0.18 : 0.8}
          />
        ))}
        {draggingFrom && dragPoint && (
          <path
            d={wirePath(relativePoint(draggingFrom, "right"), dragPoint)}
            fill="none"
            stroke={WIRE_COLOR}
            strokeWidth={2}
            strokeDasharray="6 5"
          />
        )}
      </svg>

      <div className="min-w-0">
        <div className="mb-2 text-xs font-bold tracking-wider text-muted-foreground">元のファイルの列</div>
        <div className="relative z-[1] flex flex-col gap-2.5">
          {namedColumns.length === 0 && (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              見本のファイルを選ぶと、ここに列が並びます。
            </p>
          )}
          {namedColumns.map((column) => {
            const isUsed = usedColumns.has(column);
            const isSelected = selectedColumn === column;
            const index = sampleTable?.columns.indexOf(column) ?? -1;
            const samples = sampleTable
              ? [...new Set(sampleTable.rows.map((row) => row[index] ?? "").filter((value) => value.trim() !== ""))].slice(0, 3)
              : null;
            return (
              <div
                key={column}
                role="button"
                tabIndex={0}
                draggable
                data-column={column}
                aria-pressed={isSelected}
                aria-label={`列 ${column}${isUsed ? "" : "（使わない）"}`}
                className={cn(
                  "relative cursor-grab select-none rounded-lg border-[1.5px] py-2 pl-3 pr-6 text-left transition-shadow hover:shadow-md active:cursor-grabbing",
                  isUsed ? "border-sky-500 bg-sky-50" : "border-dashed border-gray-300 bg-white",
                  isSelected && "ring-2 ring-emerald-600 ring-offset-2",
                  draggingColumn === column && "opacity-50"
                )}
                onClick={() => setSelectedColumn(isSelected ? null : column)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedColumn(isSelected ? null : column);
                  }
                  if (event.key === "Escape") setSelectedColumn(null);
                }}
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/plain", column);
                  event.dataTransfer.effectAllowed = "copy";
                  setDraggingColumn(column);
                  setSelectedColumn(null);
                }}
                onDragEnd={() => {
                  setDraggingColumn(null);
                  setDragPoint(null);
                  setOverField(null);
                }}
                onMouseEnter={() => setHovered({ column })}
                onMouseLeave={() => setHovered(null)}
              >
                <div className={cn("flex items-center gap-2 font-bold", !isUsed && "font-semibold text-muted-foreground")}>
                  <span className="truncate">{column}</span>
                  {!isUsed && (
                    <Badge variant="outline" className="shrink-0 font-normal text-muted-foreground">
                      使わない
                    </Badge>
                  )}
                </div>
                {samples && (
                  <div className="truncate text-xs text-muted-foreground">
                    {samples.length > 0 ? samples.join(" ・ ") : "（すべて空）"}
                  </div>
                )}
                <span
                  className={cn(
                    "absolute -right-[7px] top-1/2 hidden h-3 w-3 -translate-y-1/2 rounded-full border-2 md:block",
                    isUsed ? "border-emerald-600 bg-emerald-600" : "border-gray-300 bg-white"
                  )}
                />
              </div>
            );
          })}
        </div>
      </div>

      <div className="hidden md:block" />

      <div className="min-w-0">
        <div className="mb-2 text-xs font-bold tracking-wider text-muted-foreground">当システムの項目（標準形式）</div>
        <div className="relative z-[1] flex flex-col gap-2.5">
          {fields.map((field) => {
            const mapping = mappings[field.key];
            const hasError = errorFields.has(field.key);
            const isMissingColumn = mapping?.kind === "column" && sampleTable !== null && !sampleTable.columns.includes(mapping.column);
            const fieldFormats = field.type === "text" ? null : formats[field.type];
            const example = mapping?.kind === "column" ? exampleOf(field.key, mapping.column) : null;
            return (
              <div
                key={field.key}
                data-field={field.key}
                className={cn(
                  "relative grid min-h-[60px] grid-cols-1 items-center gap-x-3 gap-y-1 rounded-lg border-[1.5px] bg-white py-2 pl-5 pr-3 transition-shadow sm:grid-cols-[minmax(120px,0.8fr)_minmax(170px,1.2fr)]",
                  mapping && "border-emerald-600 bg-emerald-50/60",
                  mapping && (hasError || isMissingColumn) && "border-red-500",
                  !mapping && field.required && "border-dashed border-amber-500 bg-amber-50",
                  overField === field.key && "ring-2 ring-emerald-600 ring-offset-2"
                )}
                onDragOver={(event) => {
                  if (!draggingColumn) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                  setOverField(field.key);
                }}
                onDragLeave={() => setOverField((current) => (current === field.key ? null : current))}
                onDrop={(event) => {
                  event.preventDefault();
                  const column = event.dataTransfer.getData("text/plain") || draggingColumn;
                  setOverField(null);
                  setDraggingColumn(null);
                  setDragPoint(null);
                  if (column && namedColumns.includes(column)) assign(field.key, column);
                }}
                onMouseEnter={() => setHovered({ fieldKey: field.key })}
                onMouseLeave={() => setHovered(null)}
              >
                <span
                  className={cn(
                    "absolute -left-[7px] top-1/2 hidden h-3 w-3 -translate-y-1/2 rounded-full border-2 bg-white md:block",
                    mapping?.kind === "column" && "border-emerald-600 bg-emerald-600",
                    mapping && (hasError || isMissingColumn) && "border-red-500 bg-red-500",
                    !mapping && (field.required ? "border-amber-500" : "border-gray-300")
                  )}
                />
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-bold">
                    {field.label}
                    {field.required ? (
                      <Badge variant="outline" className="border-amber-500 bg-amber-50 text-amber-700">
                        必須
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="font-normal text-muted-foreground">
                        任意
                      </Badge>
                    )}
                  </div>
                  {field.description && <div className="text-xs text-muted-foreground">{field.description}</div>}
                </div>

                <div className="grid min-w-0 gap-1">
                  {!mapping && (
                    <>
                      <span className={cn("text-xs", field.required ? "font-semibold text-amber-700" : "text-muted-foreground")}>
                        {field.required ? "列をここにつないでください" : "ここに列をドロップ"}
                      </span>
                      <Select
                        value=""
                        onValueChange={(value) =>
                          value === CONSTANT_OPTION ? onSetConstant(field.key, "") : assign(field.key, value)
                        }
                      >
                        <SelectTrigger className="h-8 bg-white" aria-label={`${field.label} に使う列`}>
                          <SelectValue placeholder="列を選ぶ…" />
                        </SelectTrigger>
                        <SelectContent>
                          {namedColumns.map((column) => (
                            <SelectItem key={column} value={column}>
                              {column}
                            </SelectItem>
                          ))}
                          <SelectItem value={CONSTANT_OPTION}>固定値を入力…</SelectItem>
                        </SelectContent>
                      </Select>
                    </>
                  )}

                  {mapping?.kind === "constant" && (
                    <div className="flex items-center gap-1">
                      <span className="shrink-0 text-xs text-muted-foreground">固定値</span>
                      <Input
                        autoFocus
                        className="h-8 bg-white"
                        value={mapping.value}
                        placeholder="値を入力"
                        aria-label={`${field.label} の固定値`}
                        onChange={(event) => onSetConstant(field.key, event.target.value)}
                      />
                      <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`${field.label} の設定を解除`} onClick={() => onClear(field.key)}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  )}

                  {mapping?.kind === "column" && (
                    <>
                      <div className="flex min-w-0 items-center">
                        <span className="inline-flex min-w-0 items-center gap-1 rounded-full border-[1.5px] border-sky-500 bg-sky-50 py-0.5 pl-3 pr-1 font-bold">
                          <span className="truncate">{mapping.column}</span>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-5 w-5 shrink-0 rounded-full"
                            aria-label={`${field.label} と ${mapping.column} のつなぎを解除`}
                            onClick={() => onClear(field.key)}
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </span>
                      </div>
                      {isMissingColumn && <span className="text-xs font-semibold text-red-600">見本のファイルに、この列がありません</span>}
                      {fieldFormats && field.type !== "text" && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          {FORMAT_WORD[field.type]}
                          <Select value={mapping.format ?? ""} onValueChange={(value) => onSetFormat(field.key, value)}>
                            <SelectTrigger className="h-7 w-auto min-w-[9rem] bg-white text-xs" aria-label={`${field.label} の${FORMAT_WORD[field.type]}`}>
                              <SelectValue placeholder="選ぶ…" />
                            </SelectTrigger>
                            <SelectContent>
                              {fieldFormats.map((format) => (
                                <SelectItem key={format.id} value={format.id}>
                                  {format.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {autoFormatFields.has(field.key) && <span className="rounded bg-gray-100 px-1.5 py-0.5">自動判定</span>}
                        </div>
                      )}
                      {example && (
                        <div className="truncate text-xs text-muted-foreground">
                          例: {example.raw} → <b className={example.isError ? "text-red-600" : "text-foreground"}>{example.text}</b>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {selectedColumn && (
                  <Button
                    variant="ghost"
                    className="absolute inset-0 z-10 h-full w-full cursor-copy rounded-lg hover:bg-transparent hover:ring-2 hover:ring-emerald-600 hover:ring-offset-2"
                    aria-label={`${selectedColumn} を ${field.label} につなぐ`}
                    onClick={() => assign(field.key, selectedColumn)}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
