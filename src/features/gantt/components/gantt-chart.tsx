import React, {
  forwardRef,
  useState,
  useCallback,
  useMemo,
  useRef,
  useEffect,
  JSX,
} from "react";
import {
  Task,
  TimelineScale,
  GanttStyle,
  GanttPhase,
  GroupBy,
  TaskSortBy,
  TaskBarVariant,
} from "../types";
import { groupTasksByType } from "../utils/group-tasks";
import { resolveBarColor } from "../utils/phase-colors";
import {
  getScaleMultiplier,
  getTotalDays,
  getChartWidth,
  dateToX as computeDateX,
} from "../utils/timeline-geometry";
import {
  deriveDependencyType,
  validateConnect,
  hitTestTaskBar,
  connectSideAt,
  type ConnectSide,
  type TaskBarHitBox,
} from "../utils/dependency-connect";
import { TimelineHeader } from "./timeline-header";
import { TaskBar } from "./task-bar";
import { BarLabel } from "./bar-label";
import { TaskTooltip } from "./task-tooltip";
import { TaskListRow } from "./task-list-row";
import { InlineTaskEditPanel } from "./inline-task-edit-panel";
import { GridLines } from "./grid-lines";
import { DependencyArrows } from "./dependency-arrows";
import { ProgressLine } from "./progress-line";
import { Button } from "@/components/ui/button";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  ZoomIn,
  ZoomOut,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Save,
  X,
} from "lucide-react";
import type { DependencyType } from "@/types/task-dependency";

// タスクリスト幅の最小・最大（px）
const TASK_LIST_MIN_WIDTH = 240;
const TASK_LIST_MAX_WIDTH = 800;

// 行高さの基準値（rowScale=1 のときの px）
const BASE_TASK_HEIGHT = 16;
const BASE_ROW_SPACING = 4;
const BASE_CATEGORY_HEIGHT = 20;
// 行高さスケール（Ctrl+ホイールで変更）の下限・上限
const ROW_SCALE_MIN = 0.6;
const ROW_SCALE_MAX = 3;
/** メモ化を効かせるための安定参照の空ハンドラ（非編集時の onDragStart 用） */
const noop = () => {};

// 日付を日数分シフトする（UTC基準でずれないよう epoch で計算）
const addDays = (date: Date, days: number): Date =>
  new Date(date.getTime() + days * 24 * 60 * 60 * 1000);

interface GanttChartProps {
  tasks: Task[];
  categories: GanttPhase[];
  timelineScale: TimelineScale;
  style: GanttStyle;
  expandedCategories: Set<string>;
  zoomLevel?: number;
  groupBy?: GroupBy;
  /** グループ内のタスクの並び順 */
  sortBy?: TaskSortBy;
  /** 編集モードの担当者プルダウン用の選択肢 */
  assignees?: { id: number; name: string }[];
  onTaskUpdate: (task: Task) => void;
  onCategoryToggle: (categoryName: string) => void;
  onZoomChange?: (zoom: number) => void;
  /** タスクバーのクリック（非編集モードで詳細サイドバーを開く） */
  onTaskSelect?: (taskId: string) => void;
  /** 編集モードかどうか（trueのときバーのドラッグ／インライン編集が有効） */
  editMode?: boolean;
  /** 編集モードに入る */
  onEnterEditMode?: () => void;
  /** 編集内容を保存して編集モードを抜ける */
  onSaveEdit?: () => void;
  /** 編集内容を破棄して編集モードを抜ける */
  onCancelEdit?: () => void;
  /** 依存関係編集モーダルを開く */
  onEditDependencies?: (taskId: string) => void;
  /** タスクを削除する（編集モードのインライン編集パネルから呼ばれる） */
  onDeleteTask?: (taskId: string) => void;
  /** チャート上のドラッグ接続で依存関係を作成する（後続, 先行, タイプ, ラグ） */
  onDependencyCreate?: (
    successorTaskId: string,
    predecessorTaskId: string,
    type: DependencyType,
    lag: number,
  ) => void;
  /** 保存処理中かどうか */
  isSaving?: boolean;
  /** 初回データ読込中か（trueの間は編集モードに入れない） */
  isDataLoading?: boolean;
}

// 単一行タイプ - タスクリストとタイムラインの両方で使用し、完全な1:1整列を保証する
interface GanttRow {
  type: "category" | "task";
  id: string;
  y: number;
  height: number;
  categoryName?: string;
  task?: Task;
  category?: GanttPhase;
}

export const GanttChart = forwardRef<HTMLDivElement, GanttChartProps>(
  (
    {
      tasks,
      categories,
      timelineScale,
      style,
      expandedCategories,
      zoomLevel = 1.0,
      groupBy = "phase",
      sortBy = "taskNo",
      assignees = [],
      onTaskUpdate,
      onCategoryToggle,
      onZoomChange,
      onTaskSelect,
      editMode = false,
      onEnterEditMode,
      onSaveEdit,
      onCancelEdit,
      onEditDependencies,
      onDeleteTask,
      onDependencyCreate,
      isSaving = false,
      isDataLoading = false,
    },
    ref,
  ) => {
    const timelineScrollRef = useRef<HTMLDivElement>(null);
    const taskListScrollRef = useRef<HTMLDivElement>(null);
    const isSyncingVerticalScrollRef = useRef(false);
    const [scrollLeft, setScrollLeft] = useState(0);

    // 編集モード: バーのドラッグ移動／リサイズ
    const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
    const [dragPreview, setDragPreview] = useState<{
      taskId: string;
      startDate: Date;
      endDate: Date;
    } | null>(null);
    const dragRef = useRef<{
      taskId: string;
      mode: "move" | "resize-start" | "resize-end";
      startClientX: number;
      origStart: Date;
      origEnd: Date;
      curStart: Date;
      curEnd: Date;
      moved: boolean;
    } | null>(null);
    // 編集モードで選択中（インライン編集パネル表示対象）のタスクID
    const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

    // 編集モード: 依存関係の接続ドラッグ（バーの接続ハンドル→相手バーへの矢印描画）
    const [connectPreview, setConnectPreview] = useState<{
      fromTaskId: string;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      targetTaskId: string | null;
      valid: boolean;
    } | null>(null);

    // 行高さスケール（Ctrl+ホイールで全行の高さを均等に増減）
    const [rowScale, setRowScale] = useState(1);
    const chartContentRef = useRef<HTMLDivElement>(null);

    // ホバー中のタスクとカーソル位置・バー種別（ツールチップ表示用）
    const [hoveredTask, setHoveredTask] = useState<{
      task: Task;
      x: number;
      y: number;
      variant: TaskBarVariant;
    } | null>(null);
    const handleBarHover = useCallback(
      (
        task: Task,
        e: React.MouseEvent,
        variant: TaskBarVariant = "planned",
      ) => {
        setHoveredTask({ task, x: e.clientX, y: e.clientY, variant });
      },
      [],
    );
    const handleBarHoverEnd = useCallback(() => setHoveredTask(null), []);

    // バークリック（非編集モード）→ 詳細サイドバー。ツールチップは閉じる。
    const handleBarSelect = useCallback(
      (taskId: string) => {
        setHoveredTask(null);
        onTaskSelect?.(taskId);
      },
      [onTaskSelect],
    );

    // ホイールズーム（日付ヘッダー上）で参照する最新値。リスナ再登録を避けるため ref に保持。
    const zoomLevelRef = useRef(zoomLevel);
    zoomLevelRef.current = zoomLevel;
    const onZoomChangeRef = useRef(onZoomChange);
    onZoomChangeRef.current = onZoomChange;
    const headerWrapperRef = useRef<HTMLDivElement>(null);

    // タスクリスト幅（マウスドラッグでリサイズ可能）
    const [taskListWidth, setTaskListWidth] = useState(440);
    const resizeStateRef = useRef<{
      startX: number;
      startWidth: number;
    } | null>(null);

    const handleResizeStart = useCallback(
      (e: React.MouseEvent) => {
        e.preventDefault();
        resizeStateRef.current = {
          startX: e.clientX,
          startWidth: taskListWidth,
        };

        const handleMove = (ev: MouseEvent) => {
          if (!resizeStateRef.current) return;
          const delta = ev.clientX - resizeStateRef.current.startX;
          const next = Math.min(
            TASK_LIST_MAX_WIDTH,
            Math.max(
              TASK_LIST_MIN_WIDTH,
              resizeStateRef.current.startWidth + delta,
            ),
          );
          setTaskListWidth(next);
        };
        const handleUp = () => {
          resizeStateRef.current = null;
          document.removeEventListener("mousemove", handleMove);
          document.removeEventListener("mouseup", handleUp);
          document.body.style.userSelect = "";
          document.body.style.cursor = "";
        };
        document.addEventListener("mousemove", handleMove);
        document.addEventListener("mouseup", handleUp);
        document.body.style.userSelect = "none";
        document.body.style.cursor = "col-resize";
      },
      [taskListWidth],
    );

    // タスクリスト幅を最小⇔最大でトグルする
    const isTaskListMaxed = taskListWidth >= TASK_LIST_MAX_WIDTH;
    const handleToggleTaskListWidth = useCallback(() => {
      setTaskListWidth((w) =>
        w >= TASK_LIST_MAX_WIDTH ? TASK_LIST_MIN_WIDTH : TASK_LIST_MAX_WIDTH,
      );
    }, []);

    // 行の寸法 - rowScale に比例（Ctrl+ホイールで均等に増減）
    const TASK_HEIGHT = Math.round(BASE_TASK_HEIGHT * rowScale);
    const ROW_SPACING = Math.round(BASE_ROW_SPACING * rowScale);
    // 実績・見通しバー表示時は予定／実績／見通しを縦に並べるため行高を拡張する
    const BAR_GAP = Math.max(2, Math.round(2 * rowScale));
    const barsPerRow =
      1 + (style.showActual ? 1 : 0) + (style.showForecast ? 1 : 0);
    // 基準バーは予定バーの直下に細く描く（予定より狭い専用の段を足す）
    const BASELINE_HEIGHT = Math.max(3, Math.round(TASK_HEIGHT / 4));
    const baselineLane = style.showBaseline ? BAR_GAP + BASELINE_HEIGHT : 0;
    const ROW_HEIGHT =
      TASK_HEIGHT * barsPerRow +
      BAR_GAP * (barsPerRow - 1) +
      baselineLane +
      ROW_SPACING;
    const CATEGORY_HEIGHT = Math.round(BASE_CATEGORY_HEIGHT * rowScale);
    const HEADER_HEIGHT = 50;
    const TASK_LIST_WIDTH = taskListWidth;

    // タイムラインの範囲を計算
    const timelineBounds = useMemo(() => {
      if (tasks.length === 0) {
        const now = new Date();
        return {
          start: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
          end: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000),
        };
      }

      const dates = tasks.flatMap((task) => [task.startDate, task.endDate]);
      const minDate = new Date(Math.min(...dates.map((d) => d.getTime())));
      const maxDate = new Date(Math.max(...dates.map((d) => d.getTime())));

      const paddingDays =
        timelineScale === "day" ? 7 : timelineScale === "week" ? 14 : 30;
      const padding = paddingDays * 24 * 60 * 60 * 1000;

      return {
        start: new Date(minDate.getTime() - padding),
        end: new Date(maxDate.getTime() + padding),
      };
    }, [tasks, timelineScale]);

    // タイムラインの横スクロールと左右の縦スクロールを同期
    useEffect(() => {
      const timeline = timelineScrollRef.current;
      const taskList = taskListScrollRef.current;
      if (!timeline || !taskList) return;

      const syncVerticalScroll = (
        source: HTMLDivElement,
        target: HTMLDivElement,
      ) => {
        if (isSyncingVerticalScrollRef.current) return;
        isSyncingVerticalScrollRef.current = true;
        target.scrollTop = source.scrollTop;
        isSyncingVerticalScrollRef.current = false;
      };

      const handleTimelineScroll = () => {
        setScrollLeft(timeline.scrollLeft);
        syncVerticalScroll(timeline, taskList);
      };

      const handleTaskListScroll = () => {
        syncVerticalScroll(taskList, timeline);
      };

      timeline.addEventListener("scroll", handleTimelineScroll);
      taskList.addEventListener("scroll", handleTaskListScroll);
      return () => {
        timeline.removeEventListener("scroll", handleTimelineScroll);
        taskList.removeEventListener("scroll", handleTaskListScroll);
      };
    }, []);

    // Ctrl+ホイールで全行の高さを均等に増減（ブラウザのページズームは抑止）
    useEffect(() => {
      const el = chartContentRef.current;
      if (!el) return;

      const handleWheel = (e: WheelEvent) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        setRowScale((prev) => {
          // 上スクロールで拡大・下スクロールで縮小（deltaY に比例した滑らかな変化）
          const next = prev * Math.exp(-e.deltaY * 0.001);
          return Math.min(ROW_SCALE_MAX, Math.max(ROW_SCALE_MIN, next));
        });
      };

      el.addEventListener("wheel", handleWheel, { passive: false });
      return () => el.removeEventListener("wheel", handleWheel);
    }, []);

    // 日付ヘッダー上でのホイール操作で横方向のズーム（拡大縮小）を行う。
    // Ctrl併用時は行高スケール（上のリスナ）に委ねる。カーソル位置の日付が
    // 動かないようズーム後にスクロール量を補正する。
    useEffect(() => {
      const el = headerWrapperRef.current;
      if (!el) return;

      const handleWheel = (e: WheelEvent) => {
        if (e.ctrlKey) return; // Ctrl+ホイールは行高スケールへ
        const onZoom = onZoomChangeRef.current;
        if (!onZoom) return;
        e.preventDefault();

        const oldZoom = zoomLevelRef.current;
        // 上スクロールで拡大・下スクロールで縮小（deltaYに比例した滑らかな変化）
        const next = Math.min(
          3.0,
          Math.max(0.3, oldZoom * Math.exp(-e.deltaY * 0.0015)),
        );
        if (next === oldZoom) return;

        const scroller = timelineScrollRef.current;
        const cursorOffset = e.clientX - el.getBoundingClientRect().left;
        const contentX = (scroller?.scrollLeft ?? 0) + cursorOffset;
        const ratio = next / oldZoom;

        onZoom(next);

        // 再レンダー後（列幅反映後）にカーソル位置の日付が保たれるよう補正
        if (scroller && typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => {
            scroller.scrollLeft = Math.max(0, contentX * ratio - cursorOffset);
          });
        }
      };

      el.addEventListener("wheel", handleWheel, { passive: false });
      return () => el.removeEventListener("wheel", handleWheel);
    }, []);

    // 列幅を計算
    const getBaseColumnWidth = useCallback(() => {
      switch (timelineScale) {
        case "day":
          return 40;
        case "week":
          return 80;
        case "month":
          return 120;
        case "quarter":
          return 200;
        default:
          return 80;
      }
    }, [timelineScale]);

    const columnWidth = Math.round(getBaseColumnWidth() * zoomLevel);

    // タスクをグループ化
    const taskGroups = useMemo(() => {
      return groupTasksByType(tasks, groupBy, categories, sortBy);
    }, [tasks, groupBy, categories, sortBy]);

    // グループごとのタスクマップ（互換性のため）
    const groupedTasks = useMemo(() => {
      const grouped: Record<string, Task[]> = {};
      taskGroups.forEach((group) => {
        grouped[group.name] = group.tasks;
      });
      return grouped;
    }, [taskGroups]);

    // 堅牢な行計算 - 両側の単一の信頼できる情報源（SSOT）
    const ganttRows = useMemo(() => {
      const rows: GanttRow[] = [];
      let currentY = 0;

      taskGroups.forEach((group) => {
        const category = categories.find((c) => c.name === group.name) || {
          name: group.name,
          color: group.color || "#6B7280",
          id: group.id,
        };

        // フェーズ行
        rows.push({
          type: "category",
          id: `category-${group.id ?? group.name}`,
          y: currentY,
          height: CATEGORY_HEIGHT,
          categoryName: group.name,
          category,
        });
        currentY += CATEGORY_HEIGHT;

        // タスク行 - フェーズが展開されている場合のみ
        if (expandedCategories.has(group.name)) {
          group.tasks.forEach((task) => {
            rows.push({
              type: "task",
              id: `task-${task.id}`,
              y: currentY,
              height: ROW_HEIGHT,
              task,
              categoryName: group.name,
            });
            currentY += ROW_HEIGHT;
          });
        }
      });

      return rows;
    }, [
      taskGroups,
      categories,
      expandedCategories,
      CATEGORY_HEIGHT,
      ROW_HEIGHT,
    ]);

    // 水平グリッド線用: 実際の行境界（各行の開始Y＋最終行の下端）
    // カテゴリ行とタスク行で高さが異なるため、タスクリスト側と一致させる。
    const rowBoundaries = useMemo(() => {
      const ys = ganttRows.map((row) => row.y);
      const last = ganttRows[ganttRows.length - 1];
      if (last) ys.push(last.y + last.height);
      return ys;
    }, [ganttRows]);

    // 依存矢印用: 可視タスクと、そのバー中心Y座標（タスクID→Y）
    const visibleTasks = useMemo(
      () =>
        ganttRows
          .filter((row) => row.type === "task" && row.task)
          .map((row) => row.task!),
      [ganttRows],
    );
    const taskCenterYById = useMemo(() => {
      const map = new Map<string, number>();
      ganttRows.forEach((row) => {
        if (row.type === "task" && row.task) {
          map.set(row.task.id, row.y + row.height / 2);
        }
      });
      return map;
    }, [ganttRows]);

    // 各種寸法を計算
    const totalDays = getTotalDays(timelineBounds.start, timelineBounds.end);
    const scaleMultiplier = getScaleMultiplier(timelineScale);
    const chartWidth = getChartWidth(totalDays, scaleMultiplier, columnWidth);
    const totalContentHeight =
      ganttRows.length > 0
        ? ganttRows[ganttRows.length - 1].y +
          ganttRows[ganttRows.length - 1].height
        : 100;
    const scrollContentHeight = Math.max(totalContentHeight + 50, 400);

    // 日付をX座標に変換
    const dateToX = useCallback(
      (date: Date) =>
        computeDateX(date, timelineBounds.start, scaleMultiplier, columnWidth),
      [timelineBounds.start, columnWidth, scaleMultiplier],
    );

    // バー右端用のX座標。予定/実績の終了日は「当日を含む(inclusive)」ため、
    // 翌日0時（＝終了日セルの右端）を右端とする。これを使わないとバーが
    // 終了日の手前で終わり、左タスクリストの終了予定日と1日ズレる。
    const dateToXEnd = useCallback(
      (date: Date) => dateToX(addDays(date, 1)),
      [dateToX],
    );

    // 依存接続ドラッグ用: 可視タスクバーの当たり判定領域（マイルストーンは接続対象外）
    const taskBarHitBoxes = useMemo<TaskBarHitBox[]>(
      () =>
        ganttRows
          .filter((row) => row.type === "task" && row.task && !row.task.isMilestone)
          .map((row) => {
            const task = row.task!;
            const x = dateToX(task.startDate);
            return {
              taskId: task.id,
              x,
              // 描画上の最小バー幅(20px)と当たり判定を一致させる
              endX: Math.max(dateToXEnd(task.endDate), x + 20),
              top: row.y,
              height: row.height,
            };
          }),
      [ganttRows, dateToX, dateToXEnd],
    );

    // 依存接続のバリデーション用ルックアップ
    const taskById = useMemo(
      () => new Map(tasks.map((t) => [t.id, t])),
      [tasks],
    );

    // 依存関係の接続ドラッグ開始（編集モードのみ）。
    // ドラッグ中のみ document へリスナを張り、mouseup / Escape で必ず解除する。
    const handleConnectStart = useCallback(
      (taskId: string, e: React.MouseEvent, side: ConnectSide) => {
        if (!editMode || !onDependencyCreate) return;
        const source = taskBarHitBoxes.find((b) => b.taskId === taskId);
        const scroller = timelineScrollRef.current;
        if (!source || !scroller) return;
        e.preventDefault();
        e.stopPropagation();
        // ドラッグ中に固定表示されたツールチップがドラッグ後に残らないよう閉じる
        setHoveredTask(null);

        const fromX = side === "start" ? source.x : source.endX;
        const fromY = source.top + source.height / 2;
        // マウス座標（クライアント系）→ チャートコンテンツ系への変換
        const toContent = (ev: MouseEvent) => {
          const rect = scroller.getBoundingClientRect();
          return {
            x: ev.clientX - rect.left + scroller.scrollLeft,
            y: ev.clientY - rect.top + scroller.scrollTop,
          };
        };

        let target: { taskId: string; side: ConnectSide; valid: boolean } | null =
          null;

        const handleMove = (ev: MouseEvent) => {
          const p = toContent(ev);
          const hit = hitTestTaskBar(taskBarHitBoxes, p.x, p.y);
          target = hit
            ? {
                taskId: hit.taskId,
                side: connectSideAt(hit, p.x),
                valid: validateConnect(taskById, taskId, hit.taskId).ok,
              }
            : null;
          setConnectPreview({
            fromTaskId: taskId,
            fromX,
            fromY,
            toX: p.x,
            toY: p.y,
            targetTaskId: target?.taskId ?? null,
            valid: target?.valid ?? false,
          });
        };

        const cleanup = () => {
          document.removeEventListener("mousemove", handleMove);
          document.removeEventListener("mouseup", handleUp);
          document.removeEventListener("keydown", handleKeyDown);
          document.body.style.userSelect = "";
          setConnectPreview(null);
        };

        const handleUp = () => {
          const dropTarget = target;
          cleanup();
          if (dropTarget?.valid) {
            onDependencyCreate(
              dropTarget.taskId,
              taskId,
              deriveDependencyType(side, dropTarget.side),
              0,
            );
          }
        };

        const handleKeyDown = (ev: KeyboardEvent) => {
          if (ev.key === "Escape") cleanup();
        };

        document.addEventListener("mousemove", handleMove);
        document.addEventListener("mouseup", handleUp);
        document.addEventListener("keydown", handleKeyDown);
        document.body.style.userSelect = "none";
        setConnectPreview({
          fromTaskId: taskId,
          fromX,
          fromY,
          toX: fromX,
          toY: fromY,
          targetTaskId: null,
          valid: false,
        });
      },
      [editMode, onDependencyCreate, taskBarHitBoxes, taskById],
    );

    // 編集モード時のみ矢印クリックで依存編集モーダルを開く
    const handleArrowClick = useCallback(
      (successorTaskId: string) => onEditDependencies?.(successorTaskId),
      [onEditDependencies],
    );

    // バーのドラッグ開始（編集モードのみ）
    const handleBarDragStart = useCallback(
      (
        taskId: string,
        e: React.MouseEvent,
        mode: "move" | "resize-start" | "resize-end",
      ) => {
        if (!editMode) return;
        e.preventDefault();
        e.stopPropagation();
        const task = tasks.find((t) => t.id === taskId);
        if (!task) return;
        dragRef.current = {
          taskId,
          mode,
          startClientX: e.clientX,
          origStart: task.startDate,
          origEnd: task.endDate,
          curStart: task.startDate,
          curEnd: task.endDate,
          moved: false,
        };
        setDraggedTaskId(taskId);
        // ドラッグ中に固定表示されたツールチップがドラッグ後に残らないよう閉じる
        setHoveredTask(null);
        document.body.style.userSelect = "none";
      },
      [editMode, tasks],
    );

    // ドラッグ中の移動・確定（グローバルリスナ）
    useEffect(() => {
      const handleMove = (e: MouseEvent) => {
        const ctx = dragRef.current;
        if (!ctx) return;
        const deltaDays = Math.round(
          ((e.clientX - ctx.startClientX) / columnWidth) * scaleMultiplier,
        );
        let ns = ctx.origStart;
        let ne = ctx.origEnd;
        if (ctx.mode === "move") {
          ns = addDays(ctx.origStart, deltaDays);
          ne = addDays(ctx.origEnd, deltaDays);
        } else if (ctx.mode === "resize-start") {
          ns = addDays(ctx.origStart, deltaDays);
          if (ns.getTime() > ctx.origEnd.getTime()) ns = ctx.origEnd;
        } else if (ctx.mode === "resize-end") {
          ne = addDays(ctx.origEnd, deltaDays);
          if (ne.getTime() < ctx.origStart.getTime()) ne = ctx.origStart;
        }
        ctx.curStart = ns;
        ctx.curEnd = ne;
        if (deltaDays !== 0) ctx.moved = true;
        setDragPreview({ taskId: ctx.taskId, startDate: ns, endDate: ne });
      };

      const handleUp = () => {
        const ctx = dragRef.current;
        dragRef.current = null;
        document.body.style.userSelect = "";
        setDraggedTaskId(null);
        setDragPreview(null);
        if (!ctx) return;
        if (ctx.moved) {
          const task = tasks.find((t) => t.id === ctx.taskId);
          if (task) {
            onTaskUpdate({
              ...task,
              startDate: ctx.curStart,
              endDate: ctx.curEnd,
            });
          }
        } else {
          // 動かしていなければ選択（インライン編集パネルを開く）
          setEditingTaskId(ctx.taskId);
        }
      };

      document.addEventListener("mousemove", handleMove);
      document.addEventListener("mouseup", handleUp);
      return () => {
        document.removeEventListener("mousemove", handleMove);
        document.removeEventListener("mouseup", handleUp);
      };
    }, [columnWidth, scaleMultiplier, tasks, onTaskUpdate]);

    // 編集モードを抜けたらドラッグ・選択状態をクリア
    useEffect(() => {
      if (!editMode) {
        setEditingTaskId(null);
        setDragPreview(null);
        setDraggedTaskId(null);
        setConnectPreview(null);
        dragRef.current = null;
      }
      // モード切替時はツールチップを閉じる（バーの操作性が変わるため）
      setHoveredTask(null);
    }, [editMode]);

    // インライン編集パネル対象のタスク
    const editingTask = useMemo(
      () =>
        editingTaskId
          ? tasks.find((t) => t.id === editingTaskId) ?? null
          : null,
      [editingTaskId, tasks],
    );

    // インライン編集パネルからのフィールド更新（編集ドラフトへ反映）
    const updateEditingField = useCallback(
      (patch: Partial<Task>) => {
        if (!editingTask) return;
        onTaskUpdate({ ...editingTask, ...patch });
      },
      [editingTask, onTaskUpdate],
    );

    // ナビゲーション用ハンドラ
    const handleScrollLeft = useCallback(() => {
      if (timelineScrollRef.current) {
        timelineScrollRef.current.scrollBy({
          left: -columnWidth * 5,
          behavior: "smooth",
        });
      }
    }, [columnWidth]);

    const handleScrollRight = useCallback(() => {
      if (timelineScrollRef.current) {
        timelineScrollRef.current.scrollBy({
          left: columnWidth * 5,
          behavior: "smooth",
        });
      }
    }, [columnWidth]);

    const handleZoomIn = useCallback(() => {
      const newZoom = Math.min(zoomLevel * 1.2, 3.0);
      onZoomChange?.(newZoom);
    }, [zoomLevel, onZoomChange]);

    const handleZoomOut = useCallback(() => {
      const newZoom = Math.max(zoomLevel / 1.2, 0.3);
      onZoomChange?.(newZoom);
    }, [zoomLevel, onZoomChange]);

    const handleFitToScreen = useCallback(() => {
      if (!timelineScrollRef.current || tasks.length === 0 || !onZoomChange)
        return;

      try {
        const containerWidth = timelineScrollRef.current.clientWidth;
        const dates = tasks.flatMap((task) => [task.startDate, task.endDate]);
        const minDate = new Date(Math.min(...dates.map((d) => d.getTime())));
        const maxDate = new Date(Math.max(...dates.map((d) => d.getTime())));
        const totalProjectDays = Math.ceil(
          (maxDate.getTime() - minDate.getTime()) / (24 * 60 * 60 * 1000),
        );
        const paddedDays = totalProjectDays * 1.2;
        const totalColumns = paddedDays / scaleMultiplier;
        const targetColumnWidth = containerWidth / totalColumns;
        const baseColumnWidth = getBaseColumnWidth();
        const requiredZoom = Math.max(
          0.1,
          Math.min(3.0, targetColumnWidth / baseColumnWidth),
        );

        onZoomChange(requiredZoom);

        setTimeout(() => {
          if (timelineScrollRef.current) {
            const startX = dateToX(minDate);
            const scrollX = Math.max(0, startX - containerWidth * 0.1);
            timelineScrollRef.current.scrollTo({
              left: scrollX,
              behavior: "smooth",
            });
          }
        }, 100);
      } catch (error) {
        console.error("Error in fit to screen:", error);
      }
    }, [tasks, onZoomChange, scaleMultiplier, getBaseColumnWidth, dateToX]);

    const todayX = useMemo(() => {
      if (!style.showTodayLine) return null;
      const today = new Date();
      if (today >= timelineBounds.start && today <= timelineBounds.end) {
        return dateToX(today);
      }
      return null;
    }, [style.showTodayLine, timelineBounds, dateToX]);

    const handleScrollToToday = useCallback(() => {
      if (timelineScrollRef.current && todayX !== null) {
        const containerWidth = timelineScrollRef.current.clientWidth;
        const scrollX = Math.max(0, todayX - containerWidth / 2);
        timelineScrollRef.current.scrollTo({
          left: scrollX,
          behavior: "smooth",
        });
      }
    }, [todayX]);

    // 接続ドラッグのプレビュー描画用の派生値（線色・ターゲット枠）
    const connectTargetBox = connectPreview?.targetTaskId
      ? taskBarHitBoxes.find((b) => b.taskId === connectPreview.targetTaskId)
      : undefined;
    const connectColor = !connectPreview?.targetTaskId
      ? "#6B7280"
      : connectPreview.valid
        ? "#3B82F6"
        : "#DC2626";

    // サマリーバー用にカテゴリの期間を計算
    const categoryRanges = useMemo(() => {
      const ranges: Record<
        string,
        { start: Date; end: Date; progress: number; color: string }
      > = {};

      Object.entries(groupedTasks).forEach(([categoryName, categoryTasks]) => {
        if (categoryTasks.length === 0) return;

        const category = categories.find((c) => c.name === categoryName) || {
          name: categoryName,
          color: "#6B7280",
          id: "uncategorized",
        };

        const startDates = categoryTasks.map((task) => task.startDate);
        const endDates = categoryTasks.map((task) => task.endDate);
        const earliestStart = new Date(
          Math.min(...startDates.map((d) => d.getTime())),
        );
        const latestEnd = new Date(
          Math.max(...endDates.map((d) => d.getTime())),
        );
        const avgProgress =
          categoryTasks.reduce((sum, task) => sum + task.progress, 0) /
          categoryTasks.length;

        ranges[categoryName] = {
          start: earliestStart,
          end: latestEnd,
          progress: avgProgress,
          color: category.color,
        };
      });

      return ranges;
    }, [groupedTasks, categories]);

    return (
      <>
        {/* ナビゲーション操作 */}
        <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-card flex-shrink-0">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleScrollLeft}
              className="h-8 w-8 p-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleScrollRight}
              className="h-8 w-8 p-0"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
            <div className="w-px h-4 bg-border mx-2" />
            <Button
              variant="outline"
              size="sm"
              onClick={handleZoomOut}
              className="h-8 w-8 p-0"
            >
              <ZoomOut className="w-4 h-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleZoomIn}
              className="h-8 w-8 p-0"
            >
              <ZoomIn className="w-4 h-4" />
            </Button>
            <div className="w-px h-4 bg-border mx-2" />
            <Button
              variant="outline"
              size="sm"
              onClick={handleFitToScreen}
              className="gap-2"
            >
              <Maximize2 className="w-4 h-4" />
            </Button>
            {todayX !== null && (
              <Button variant="outline" size="sm" onClick={handleScrollToToday}>
                今日
              </Button>
            )}
            <div className="w-px h-4 bg-border mx-2" />
            <Button
              variant="outline"
              size="sm"
              onClick={handleToggleTaskListWidth}
              className="gap-2"
              title={
                isTaskListMaxed
                  ? "タスクリストを最小化"
                  : "タスクリストを最大化"
              }
            >
              {isTaskListMaxed ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </Button>

            {/* 編集モード切り替え／保存・キャンセル */}
            <div className="w-px h-4 bg-border mx-2" />
            {editMode ? (
              <>
                <Button
                  size="sm"
                  onClick={onSaveEdit}
                  disabled={isSaving}
                  className="gap-2"
                  data-testid="gantt-edit-save"
                >
                  <Save className="w-4 h-4" />
                  {isSaving ? "保存中..." : "保存"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onCancelEdit}
                  disabled={isSaving}
                  className="gap-2"
                  data-testid="gantt-edit-cancel"
                >
                  <X className="w-4 h-4" />
                  キャンセル
                </Button>
              </>
            ) : (
              onEnterEditMode && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onEnterEditMode}
                  disabled={isDataLoading}
                  className="gap-2"
                  data-testid="gantt-edit-toggle"
                >
                  <Pencil className="w-4 h-4" />
                  編集モード
                </Button>
              )
            )}
          </div>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span>Zoom: {Math.round(zoomLevel * 100)}%</span>
            <span>
              {timelineBounds.start
                .toLocaleDateString("ja-JP", {
                  year: "numeric",
                  month: "2-digit",
                  day: "2-digit",
                })
                .replace(/\./g, "/")}{" "}
              -{" "}
              {timelineBounds.end
                .toLocaleDateString("ja-JP", {
                  year: "numeric",
                  month: "2-digit",
                  day: "2-digit",
                })
                .replace(/\./g, "/")}
            </span>
          </div>
        </div>

        {/* 編集モード: 選択タスクのインライン編集パネル */}
        {editMode && editingTask && (
          <InlineTaskEditPanel
            task={editingTask}
            assignees={assignees}
            onChange={updateEditingField}
            onEditDependencies={onEditDependencies}
            onDelete={
              onDeleteTask
                ? () => {
                    onDeleteTask(editingTask.id);
                    setEditingTaskId(null);
                  }
                : undefined
            }
            onClose={() => setEditingTaskId(null)}
          />
        )}

        <div
          ref={ref}
          data-testid="gantt-chart"
          className="w-full h-full bg-background gantt-chart"
        >
          <div ref={chartContentRef} className="flex h-full">
            {/* タスクリスト列 */}
            <div
              className="border-r border-border bg-card flex-shrink-0"
              style={{ width: TASK_LIST_WIDTH }}
            >
              {/* ヘッダー */}
              <div
                className="border-b border-border px-4 py-3 bg-muted/30 flex flex-col justify-center"
                style={{ height: HEADER_HEIGHT }}
              >
                <div className="flex items-center gap-2 w-full text-xs font-medium text-muted-foreground">
                  <span className="w-2 flex-shrink-0" aria-hidden />
                  <span className="w-16 flex-shrink-0 truncate">No.</span>
                  <span className="flex-1 min-w-0 truncate">タスク名</span>
                  <span className="w-20 flex-shrink-0 truncate">担当者</span>
                  <span className="w-16 flex-shrink-0 truncate">ステータス</span>
                  <span className="w-12 flex-shrink-0 text-right">開始</span>
                  <span className="w-12 flex-shrink-0 text-right">終了</span>
                  <span className="w-12 flex-shrink-0 text-right">工数</span>
                </div>
              </div>

              {/* タスクリストの内容 */}
              <div
                ref={taskListScrollRef}
                className="overflow-y-scroll overflow-x-hidden relative [&::-webkit-scrollbar]:hidden"
                style={{ height: `calc(100% - ${HEADER_HEIGHT}px)`, scrollbarWidth: 'none', msOverflowStyle: 'none' } as React.CSSProperties}
              >
                <div
                  style={{ height: scrollContentHeight, position: "relative" }}
                >
                  {ganttRows.map((row) => {
                    if (row.type === "category") {
                      return (
                        <div
                          key={row.id}
                          className="bg-muted/50 border-b border-border px-4 py-0 flex items-center gap-3 cursor-pointer hover:bg-muted/70 transition-colors absolute w-full"
                          style={{
                            top: row.y,
                            height: row.height,
                            lineHeight: `${row.height}px`,
                          }}
                          onClick={() => onCategoryToggle(row.categoryName!)}
                        >
                          <button className="p-0.5 hover:bg-muted rounded transition-colors">
                            {expandedCategories.has(row.categoryName!) ? (
                              <svg
                                className="w-3 h-3"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M6 9l6 6 6-6"
                                />
                              </svg>
                            ) : (
                              <svg
                                className="w-3 h-3"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M9 6l6 6-6 6"
                                />
                              </svg>
                            )}
                          </button>
                          <div
                            className="w-3 h-3 flex-shrink-0"
                            style={{
                              backgroundColor: row.category!.color,
                            }}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="font-medium text-xs truncate">
                              {row.categoryName}
                            </div>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {groupedTasks[row.categoryName!]?.length || 0}
                          </div>
                        </div>
                      );
                    } else if (row.type === "task" && row.task) {
                      return (
                        <TaskListRow
                          key={row.id}
                          task={row.task}
                          top={row.y}
                          height={row.height}
                          barColor={resolveBarColor(
                            row.task,
                            style.colorMode,
                            "planned",
                          )}
                        />
                      );
                    }
                    return null;
                  })}
                </div>
              </div>
            </div>

            {/* ホバー中タスクのツールチップ（ドラッグ/接続中は非表示） */}
            {hoveredTask && !draggedTaskId && !connectPreview && (
              <TaskTooltip
                task={hoveredTask.task}
                x={hoveredTask.x}
                y={hoveredTask.y}
                variant={hoveredTask.variant}
              />
            )}

            {/* タスクリスト幅のリサイズハンドル */}
            <div
              role="separator"
              aria-orientation="vertical"
              onMouseDown={handleResizeStart}
              className="w-1 flex-shrink-0 cursor-col-resize bg-border hover:bg-primary/50 active:bg-primary transition-colors"
              title="ドラッグして幅を調整"
            />

            {/* タイムライン領域 */}
            <div className="flex-1 flex flex-col min-w-0">
              {/* タイムラインコンテンツのコンテナ */}
              <div className="flex-1 flex flex-col min-h-0">
                {/* タイムラインヘッダー（この上でのホイール操作で横方向ズーム） */}
                <div
                  ref={headerWrapperRef}
                  data-testid="gantt-timeline-header"
                  style={{ height: HEADER_HEIGHT }}
                >
                  <TimelineHeader
                    start={timelineBounds.start}
                    end={timelineBounds.end}
                    scale={timelineScale}
                    columnWidth={columnWidth}
                    height={HEADER_HEIGHT}
                    showWeekends={style.showWeekends}
                    scrollLeft={scrollLeft}
                  />
                </div>

                {/* タイムラインコンテンツ - タスクリストと全く同じY座標を使用 */}
                {/*
                  スクロールバーを非表示にする（タスクリスト側と同じ処理）。
                  スクロールバーが実領域を消費するOS/ブラウザだと、横スクロールバーの
                  帯の分だけこの要素のclientHeightが減り、タスクリスト側（横スクロール
                  バーを持たない）より最大スクロール量が大きくなって、最下部までスク
                  ロールしたときに両ペインの行がズレてしまう。
                */}
                <div
                  ref={timelineScrollRef}
                  className="flex-1 overflow-auto [&::-webkit-scrollbar]:hidden"
                  style={
                    {
                      scrollbarWidth: "none",
                      msOverflowStyle: "none",
                    } as React.CSSProperties
                  }
                >
                  <div style={{ width: chartWidth, height: scrollContentHeight }}>
                    <svg
                      width={chartWidth}
                      height={scrollContentHeight}
                      className="block"
                    >
                      {/* 背景とグリッド */}
                      {style.showGrid && (
                        <GridLines
                          width={chartWidth}
                          height={scrollContentHeight}
                          columnWidth={columnWidth}
                          rowHeight={ROW_HEIGHT}
                          scale={timelineScale}
                          startDate={timelineBounds.start}
                          showWeekends={style.showWeekends}
                          weekendColor={style.colors.weekend}
                          rowBoundaries={rowBoundaries}
                        />
                      )}

                      {/* 本日ライン */}
                      {todayX !== null && (
                        <line
                          x1={todayX}
                          y1={0}
                          x2={todayX}
                          y2={scrollContentHeight}
                          stroke={style.colors.today}
                          strokeWidth={2}
                          strokeDasharray="5,5"
                          className="pointer-events-none"
                        />
                      )}

                      {/* 同じganttRowsを使ってタイムライン要素を描画 */}
                      {ganttRows.map((row) => {
                        if (row.type === "category") {
                          // カテゴリの背景ストライプ
                          const elements: JSX.Element[] = [];

                          elements.push(
                            <rect
                              key={`${row.id}-bg`}
                              x={0}
                              y={row.y}
                              width={chartWidth}
                              height={row.height}
                              fill="rgba(0,0,0,0.02)"
                              className="pointer-events-none"
                            />,
                          );

                          // カテゴリのサマリーバー
                          const categoryRange =
                            categoryRanges[row.categoryName!];
                          if (categoryRange) {
                            const categoryStartX = dateToX(categoryRange.start);
                            const categoryEndX = dateToXEnd(categoryRange.end);
                            const categoryWidth = Math.max(
                              categoryEndX - categoryStartX,
                              20,
                            );
                            const categoryBarHeight = 8;
                            const categoryBarY =
                              row.y + (row.height - categoryBarHeight) / 2;

                            elements.push(
                              <rect
                                key={`${row.id}-bar-bg`}
                                x={categoryStartX}
                                y={categoryBarY}
                                width={categoryWidth}
                                height={categoryBarHeight}
                                fill={categoryRange.color}
                                fillOpacity={0.3}
                                rx={2}
                                className="pointer-events-none"
                              />,
                            );

                            const progressWidth =
                              (categoryWidth * categoryRange.progress) / 100;
                            elements.push(
                              <rect
                                key={`${row.id}-bar-progress`}
                                x={categoryStartX}
                                y={categoryBarY}
                                width={progressWidth}
                                height={categoryBarHeight}
                                fill={categoryRange.color}
                                fillOpacity={0.8}
                                rx={2}
                                className="pointer-events-none"
                              />,
                            );

                            elements.push(
                              <rect
                                key={`${row.id}-bar-border`}
                                x={categoryStartX}
                                y={categoryBarY}
                                width={categoryWidth}
                                height={categoryBarHeight}
                                fill="none"
                                stroke={categoryRange.color}
                                strokeWidth={1}
                                strokeOpacity={0.6}
                                rx={2}
                                className="pointer-events-none"
                              />,
                            );
                          }

                          return elements;
                        } else if (row.type === "task" && row.task) {
                          // タスクバー - タスクリスト行と完全に一致するY位置
                          const task = row.task;
                          // 実績・見通しバー表示時は予定（上段）・実績（中段）・見通し（下段）を縦に並べる。
                          // マイルストーンは1本扱いのため常に行中央に配置する。
                          const showActualBar =
                            style.showActual && !task.isMilestone;
                          const showForecastBar =
                            style.showForecast && !task.isMilestone;
                          const rowBars =
                            1 +
                            (showActualBar ? 1 : 0) +
                            (showForecastBar ? 1 : 0);
                          // 基準バーは予定バーの直下（マイルストーンは描かない）
                          const showBaselineBar =
                            style.showBaseline && !task.isMilestone;
                          const baselineOffset = showBaselineBar
                            ? baselineLane
                            : 0;
                          const blockHeight =
                            TASK_HEIGHT * rowBars +
                            BAR_GAP * (rowBars - 1) +
                            baselineOffset;
                          const plannedBarY =
                            row.y + (row.height - blockHeight) / 2;
                          const baselineBarY =
                            plannedBarY + TASK_HEIGHT + BAR_GAP;
                          const actualBarY =
                            plannedBarY + TASK_HEIGHT + BAR_GAP + baselineOffset;
                          const forecastBarY =
                            plannedBarY +
                            (showActualBar ? 2 : 1) * (TASK_HEIGHT + BAR_GAP) +
                            baselineOffset;
                          // ドラッグ中はプレビュー日付でバーを描画
                          const preview =
                            dragPreview && dragPreview.taskId === task.id
                              ? dragPreview
                              : null;
                          const barStart = preview
                            ? preview.startDate
                            : task.startDate;
                          const barEnd = preview ? preview.endDate : task.endDate;

                          // 基準バー（基準日程がある非マイルストーンのみ）。予定バーとの左右のずれが基準からの遅れ・前倒し
                          let baselineBar: JSX.Element | null = null;
                          if (
                            showBaselineBar &&
                            task.baselineStartDate &&
                            task.baselineEndDate
                          ) {
                            const baselineX = dateToX(task.baselineStartDate);
                            const baselineWidth = Math.max(
                              dateToXEnd(task.baselineEndDate) - baselineX,
                              4,
                            );
                            baselineBar = (
                              <rect
                                key={`${row.id}-baseline`}
                                data-testid="gantt-baseline-bar"
                                x={baselineX}
                                y={baselineBarY}
                                width={baselineWidth}
                                height={BASELINE_HEIGHT}
                                rx={1}
                                fill="#6B7280"
                                fillOpacity={0.6}
                              />
                            );
                          }

                          // 実績バー（実績開始がある非マイルストーンのみ）
                          let actualBar: JSX.Element | null = null;
                          if (showActualBar && task.actualStartDate) {
                            const actualX = dateToX(task.actualStartDate);
                            const actualEndX = dateToXEnd(
                              task.actualEndDate ?? task.actualStartDate,
                            );
                            const actualWidth = Math.max(
                              actualEndX - actualX,
                              20,
                            );
                            const actualColor = resolveBarColor(
                              task,
                              style.colorMode,
                              "actual",
                            );
                            actualBar = (
                              <g
                                key={`${row.id}-actual`}
                                data-testid="gantt-actual-bar"
                                onMouseEnter={(e) =>
                                  handleBarHover(task, e, "actual")
                                }
                                onMouseLeave={handleBarHoverEnd}
                              >
                                <rect
                                  x={actualX}
                                  y={actualBarY}
                                  width={actualWidth}
                                  height={TASK_HEIGHT}
                                  rx={4}
                                  fill={actualColor}
                                  fillOpacity={0.55}
                                  stroke={actualColor}
                                  strokeWidth={1}
                                />
                                {style.labelPosition === "inside" && (
                                  <BarLabel
                                    x={actualX}
                                    y={actualBarY}
                                    width={actualWidth}
                                    height={TASK_HEIGHT}
                                    name={task.name}
                                    hours={task.actualDuration}
                                  />
                                )}
                              </g>
                            );
                          }

                          // 見通しバー（見通し日付がある非マイルストーンのみ。
                          // 実績未入力・完了タスクにはサーバー側で日付が付かない）
                          let forecastBar: JSX.Element | null = null;
                          if (
                            showForecastBar &&
                            task.forecastStartDate &&
                            task.forecastEndDate
                          ) {
                            const forecastX = dateToX(task.forecastStartDate);
                            const forecastEndX = dateToXEnd(
                              task.forecastEndDate,
                            );
                            const forecastWidth = Math.max(
                              forecastEndX - forecastX,
                              20,
                            );
                            const forecastColor = resolveBarColor(
                              task,
                              style.colorMode,
                              "forecast",
                            );
                            forecastBar = (
                              <g
                                key={`${row.id}-forecast`}
                                data-testid="gantt-forecast-bar"
                                onMouseEnter={(e) =>
                                  handleBarHover(task, e, "forecast")
                                }
                                onMouseLeave={handleBarHoverEnd}
                              >
                                <rect
                                  x={forecastX}
                                  y={forecastBarY}
                                  width={forecastWidth}
                                  height={TASK_HEIGHT}
                                  rx={4}
                                  fill={forecastColor}
                                  fillOpacity={0.2}
                                  stroke={forecastColor}
                                  strokeWidth={1}
                                  strokeDasharray="4 2"
                                />
                                {style.labelPosition === "inside" && (
                                  <BarLabel
                                    x={forecastX}
                                    y={forecastBarY}
                                    width={forecastWidth}
                                    height={TASK_HEIGHT}
                                    name={task.name}
                                    hours={task.forecastDuration}
                                  />
                                )}
                              </g>
                            );
                          }

                          return (
                            <g key={row.id}>
                              <TaskBar
                                task={task}
                                barColor={resolveBarColor(
                                  task,
                                  style.colorMode,
                                  "planned",
                                )}
                                x={dateToX(barStart)}
                                y={plannedBarY}
                                width={Math.max(
                                  (task.isMilestone
                                    ? dateToX(barEnd)
                                    : dateToXEnd(barEnd)) - dateToX(barStart),
                                  task.isMilestone ? 0 : 20,
                                )}
                                height={TASK_HEIGHT}
                                style={style}
                                onDragStart={
                                  editMode ? handleBarDragStart : noop
                                }
                                isDragging={draggedTaskId === task.id}
                                editable={editMode}
                                onConnectStart={
                                  editMode && onDependencyCreate
                                    ? handleConnectStart
                                    : undefined
                                }
                                isConnectSource={
                                  connectPreview?.fromTaskId === task.id
                                }
                                onSelect={
                                  editMode ? undefined : handleBarSelect
                                }
                                onHover={handleBarHover}
                                onHoverEnd={handleBarHoverEnd}
                              />
                              {baselineBar}
                              {actualBar}
                              {forecastBar}
                            </g>
                          );
                        }
                        return null;
                      })}

                      {/* 依存関係の矢印 */}
                      {style.showDependencies && (
                        <DependencyArrows
                          tasks={visibleTasks}
                          dateToX={dateToX}
                          dateToXEnd={dateToXEnd}
                          rowHeight={ROW_HEIGHT}
                          taskHeight={TASK_HEIGHT}
                          style={style}
                          taskPositions={taskCenterYById}
                          onArrowClick={
                            editMode && onEditDependencies
                              ? handleArrowClick
                              : undefined
                          }
                        />
                      )}

                      {/* イナズマ線（進捗線）。基準日ラインに対し各タスクの進捗を結ぶ */}
                      {style.showProgressLine && (
                        <ProgressLine
                          tasks={visibleTasks}
                          centerYById={taskCenterYById}
                          dateToX={dateToX}
                          timelineStart={timelineBounds.start}
                          timelineEnd={timelineBounds.end}
                          topY={0}
                          bottomY={scrollContentHeight}
                          color={style.colors.progressLine}
                        />
                      )}

                      {/* 依存関係の接続ドラッグ中のプレビュー（線＋ターゲット強調） */}
                      {connectPreview && (
                        <g className="pointer-events-none">
                          {connectTargetBox && (
                            <rect
                              data-testid="gantt-connect-target"
                              x={connectTargetBox.x - 2}
                              y={connectTargetBox.top + 1}
                              width={
                                connectTargetBox.endX - connectTargetBox.x + 4
                              }
                              height={connectTargetBox.height - 2}
                              fill="none"
                              stroke={connectColor}
                              strokeWidth={2}
                              rx={4}
                            />
                          )}
                          <line
                            data-testid="gantt-connect-line"
                            x1={connectPreview.fromX}
                            y1={connectPreview.fromY}
                            x2={connectPreview.toX}
                            y2={connectPreview.toY}
                            stroke={connectColor}
                            strokeWidth={2}
                            strokeDasharray="4,4"
                          />
                          <circle
                            cx={connectPreview.fromX}
                            cy={connectPreview.fromY}
                            r={4}
                            fill={connectColor}
                          />
                        </g>
                      )}
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </>
    );
  },
);

GanttChart.displayName = "GanttChart";
