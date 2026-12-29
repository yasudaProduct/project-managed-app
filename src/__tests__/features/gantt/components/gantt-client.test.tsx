import React from "react";
import { act, render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

// jsdom 非対応APIのポリフィル
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));
HTMLElement.prototype.scrollIntoView = jest.fn();

// Server Actions はモック（hook 自体は実物を使い配線を検証する）
jest.mock("@/features/gantt/actions/gantt-actions", () => ({
  getGanttTasks: jest.fn(),
  getPhases: jest.fn(),
  getAssigneeOptions: jest.fn(),
}));
jest.mock("@/features/task/actions/wbs-task-actions", () => ({
  createTask: jest.fn(),
  updateTask: jest.fn(),
  deleteTask: jest.fn(),
}));
jest.mock("@/features/milestone/actions/milestone-actions", () => ({
  updateMilestone: jest.fn(),
  deleteMilestone: jest.fn(),
}));
jest.mock("@/features/plan-change/actions/plan-change-actions", () => ({
  isPlanChangeRequired: jest.fn(),
}));
jest.mock("@/features/gantt/actions/dependency-actions", () => ({
  createGanttDependency: jest.fn(),
  deleteGanttDependency: jest.fn(),
}));
jest.mock("@/features/gantt/actions/export-actions", () => ({
  getGanttTasksTsv: jest.fn(),
}));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));

// 子コンポーネントは軽量モック（GanttChart は jsdom 非対応APIを多用するため）。
// GanttClient は barrel ではなく各ファイルから直接 import しているため、
// モックも各モジュールパスに対して行う。
jest.mock("@/features/gantt/components/gantt-chart", () => ({
  GanttChart: ({
    tasks,
    onEditDependencies,
    onEnterEditMode,
    onDeleteTask,
  }: {
    tasks: unknown[];
    onEditDependencies: (id: string) => void;
    onEnterEditMode: () => void;
    onDeleteTask?: (id: string) => void;
  }) => (
    <div data-testid="gantt-chart">
      <span>gantt-tasks:{tasks.length}</span>
      <button onClick={() => onEditDependencies("1")}>edit-deps</button>
      <button onClick={onEnterEditMode}>enter-edit</button>
      <button onClick={() => onDeleteTask?.("1")}>delete-in-chart</button>
    </div>
  ),
}));
jest.mock("@/features/gantt/components/view-switcher", () => ({
  ViewSwitcher: ({
    onViewChange,
  }: {
    onViewChange: (v: "gantt" | "table") => void;
  }) => (
    <div>
      <button onClick={() => onViewChange("gantt")}>to-gantt</button>
      <button onClick={() => onViewChange("table")}>to-table</button>
    </div>
  ),
}));
jest.mock("@/features/gantt/components/quick-actions", () => ({
  QuickActions: ({
    onDeleteTasks,
    onDuplicateTasks,
  }: {
    onDeleteTasks: () => void;
    onDuplicateTasks: () => void;
  }) => (
    <div data-testid="quick-actions">
      <button onClick={onDeleteTasks}>delete-selected</button>
      <button onClick={onDuplicateTasks}>duplicate-selected</button>
    </div>
  ),
}));
jest.mock("@/features/gantt/components/task-filter-control", () => ({
  TaskFilterControl: () => <div data-testid="task-filter" />,
}));
jest.mock("@/features/gantt/components/task-detail-sidebar", () => ({
  TaskDetailSidebar: () => null,
}));

jest.mock("@/features/gantt/components/task-table", () => ({
  TaskTable: ({
    tasks,
    onSelectionChange,
  }: {
    tasks: { id: string }[];
    onSelectionChange: (ids: Set<string>) => void;
  }) => (
    <div>
      <div data-testid="task-table">table-tasks:{tasks.length}</div>
      {tasks.map(({ id }) => (
        <button key={id} onClick={() => onSelectionChange(new Set([id]))}>{`select-${id}`}</button>
      ))}
    </div>
  ),
}));
jest.mock("@/features/gantt/components/dependency-edit-modal", () => ({
  DependencyEditModal: ({ open }: { open: boolean }) =>
    open ? <div data-testid="dep-modal" /> : null,
}));
jest.mock("@/features/task/components/task-modal", () => ({
  TaskModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="task-modal" /> : null,
}));

import { GanttClient } from "@/features/gantt/components/gantt-client";
import {
  getGanttTasks,
  getPhases,
  getAssigneeOptions,
} from "@/features/gantt/actions/gantt-actions";
import { deleteMilestone } from "@/features/milestone/actions/milestone-actions";
import { isPlanChangeRequired } from "@/features/plan-change/actions/plan-change-actions";
import { createTask, deleteTask } from "@/features/task/actions/wbs-task-actions";
import { toast } from "@/hooks/use-toast";
import { makeTask, makePhase } from "../_fixtures";

const mockGetGanttTasks = getGanttTasks as jest.Mock;
const mockGetPhases = getPhases as jest.Mock;
const mockGetAssigneeOptions = getAssigneeOptions as jest.Mock;

const sampleTasks = [
  makeTask({ id: "1", name: "タスクA", category: "設計" }),
  makeTask({ id: "2", name: "タスクB", category: "設計" }),
];

beforeEach(() => {
  jest.clearAllMocks();
  mockGetGanttTasks.mockResolvedValue(sampleTasks);
  mockGetPhases.mockResolvedValue([makePhase({ id: "p1", name: "設計" })]);
  mockGetAssigneeOptions.mockResolvedValue([]);
  (isPlanChangeRequired as jest.Mock).mockResolvedValue(false);
  for (const action of [createTask, deleteTask, deleteMilestone]) {
    (action as jest.Mock).mockResolvedValue({ success: true, data: undefined });
  }
});

describe("GanttClient（統合スモーク）", () => {
  it("マウント時に wbsId 指定で tasks/phases/assignees を取得する", async () => {
    render(<GanttClient wbsId={42} />);
    await screen.findByTestId("gantt-chart");
    expect(mockGetGanttTasks).toHaveBeenCalledWith(42);
    expect(mockGetPhases).toHaveBeenCalledWith(42);
    expect(mockGetAssigneeOptions).toHaveBeenCalledWith(42);
  });

  it("初期表示は gantt ビューで、取得した tasks が GanttChart へ渡る", async () => {
    render(<GanttClient wbsId={1} />);
    expect(await screen.findByText("gantt-tasks:2")).toBeInTheDocument();
    expect(screen.queryByTestId("task-table")).not.toBeInTheDocument();
    // gantt 時のみ「全て展開/閉じる」操作が出る
    expect(screen.getByText("全て展開")).toBeInTheDocument();
    expect(screen.getByText("全て閉じる")).toBeInTheDocument();
  });

  it("table ビューへ切替で TaskTable を表示し、工数単位トグルが出る", async () => {
    render(<GanttClient wbsId={1} />);
    await screen.findByTestId("gantt-chart");

    fireEvent.click(screen.getByText("to-table"));

    expect(await screen.findByTestId("task-table")).toBeInTheDocument();
    expect(screen.getByText("table-tasks:2")).toBeInTheDocument();
    expect(screen.queryByTestId("gantt-chart")).not.toBeInTheDocument();
    expect(screen.getByText("工数単位")).toBeInTheDocument();
  });

  it("GanttChart からの依存編集要求で依存モーダルが開く", async () => {
    render(<GanttClient wbsId={1} />);
    await screen.findByTestId("gantt-chart");
    expect(screen.queryByTestId("dep-modal")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("edit-deps"));

    expect(await screen.findByTestId("dep-modal")).toBeInTheDocument();
  });

  // docs/specs/15-buffer.md 8章。確定後は、タスクの追加・削除を計画変更として登録する
  describe("バッファ計画の確定後", () => {
    const noticed = expect.objectContaining({ title: "計画変更として登録してください" });
    const renderConfirmed = async () => {
      (isPlanChangeRequired as jest.Mock).mockResolvedValue(true);
      mockGetGanttTasks.mockResolvedValue([...sampleTasks, makeTask({ id: "9", name: "設計完了", isMilestone: true })]);
      render(<GanttClient wbsId={3} />);
      await screen.findByText("gantt-tasks:3");
      expect(isPlanChangeRequired).toHaveBeenCalledWith(3);
    };
    const click = async (name: string) => {
      await act(async () => fireEvent.click(screen.getByText(name)));
    };

    it("表の選択からの削除と複製は、行わずに計画変更を案内する", async () => {
      await renderConfirmed();
      await click("to-table");
      await click("select-1");

      await click("delete-selected");
      expect(toast).toHaveBeenCalledWith(noticed);
      (toast as jest.Mock).mockClear();
      await click("duplicate-selected");
      expect(toast).toHaveBeenCalledWith(noticed);

      expect(deleteTask).not.toHaveBeenCalled();
      expect(createTask).not.toHaveBeenCalled();
      expect(screen.getByText("table-tasks:3")).toBeInTheDocument();
    });

    it("チャートの編集中の削除も、下書きから消さずに案内する", async () => {
      await renderConfirmed();
      await click("enter-edit");
      await click("delete-in-chart");

      expect(toast).toHaveBeenCalledWith(noticed);
      expect(screen.getByText("gantt-tasks:3")).toBeInTheDocument();
    });

    it("マイルストーンは、これまでどおり削除できる", async () => {
      await renderConfirmed();
      await click("to-table");
      await click("select-9");
      await click("delete-selected");

      expect(deleteMilestone).toHaveBeenCalledTimes(1);
      expect(toast).not.toHaveBeenCalledWith(noticed);
    });
  });

  it("確定前は、タスクを直接削除できる", async () => {
    render(<GanttClient wbsId={3} />);
    await screen.findByTestId("gantt-chart");
    fireEvent.click(screen.getByText("to-table"));
    fireEvent.click(screen.getByText("select-1"));
    await act(async () => fireEvent.click(screen.getByText("delete-selected")));

    expect(deleteTask).toHaveBeenCalledTimes(1);
  });
});
