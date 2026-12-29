import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { WbsTask } from "@/types/wbs";

jest.mock("@/features/task/actions/wbs-task-actions", () => ({ createTask: jest.fn(), updateTask: jest.fn() }));
jest.mock("@/features/plan-change/actions/plan-change-actions", () => ({ isPlanChangeRequired: jest.fn() }));
jest.mock("@/features/assignee/actions/assignee-actions", () => ({ getWbsAssignees: jest.fn() }));
jest.mock("@/features/phase/actions/wbs-phase-actions", () => ({ getWbsPhases: jest.fn() }));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));

import { isPlanChangeRequired } from "@/features/plan-change/actions/plan-change-actions";
import { getWbsPhases } from "@/features/phase/actions/wbs-phase-actions";
import { updateTask } from "@/features/task/actions/wbs-task-actions";
import { getWbsAssignees } from "@/features/assignee/actions/assignee-actions";
import { TaskModal } from "@/features/task/components/task-modal";

const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const task: WbsTask = {
  id: 1,
  taskNo: "D1-0001",
  name: "画面設計",
  status: "NOT_STARTED",
  assigneeId: 5,
  phaseId: 10,
  yoteiStart: d("2026-10-05"),
  yoteiEnd: d("2026-10-09"),
  yoteiKosu: 45,
  kijunStart: d("2026-10-05"),
  kijunEnd: d("2026-10-08"),
  kijunKosu: 40,
};

/** バッファ計画の確定後の、タスクの編集画面（docs/specs/15-buffer.md 8章） */
describe("TaskModal（計画変更が必要なとき）", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (isPlanChangeRequired as jest.Mock).mockResolvedValue(true);
    (getWbsAssignees as jest.Mock).mockResolvedValue([{ assignee: { id: 5, displayName: "担当 五郎" } }]);
    (getWbsPhases as jest.Mock).mockResolvedValue([{ id: 10, name: "設計", code: "D1", seq: 1 }]);
    (updateTask as jest.Mock).mockResolvedValue({ success: true, data: undefined });
  });

  const open = async (editing?: WbsTask) => {
    render(<TaskModal wbsId={3} task={editing} isOpen onClose={jest.fn()} />);
    await waitFor(() => expect(screen.queryByText("データを読み込み中...")).not.toBeInTheDocument());
  };
  // モーダルの数値の欄は、ラベルが入力欄そのものに結び付いていないため、名前で探す
  const field = (name: string) => document.querySelector(`input[name="${name}"]`);
  const planChangeLink = () => screen.getByRole("link", { name: "計画変更を開く" });

  it("新しいタスクは入力させず、計画変更の画面を案内する", async () => {
    await open();

    expect(isPlanChangeRequired).toHaveBeenCalledWith(3);
    expect(planChangeLink()).toHaveAttribute("href", "/wbs/3/plan-changes");
    expect(field("name")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "作成" })).not.toBeInTheDocument();
  });

  it("編集では、基準は見るだけにして、ほかの項目を保存できる", async () => {
    await open(task);

    expect(screen.getByText("2026/10/05 〜 2026/10/08、40h")).toBeInTheDocument();
    expect(planChangeLink()).toBeInTheDocument();
    expect(field("kijunKosu")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "予定の値を基準にコピー" })).not.toBeInTheDocument();

    fireEvent.change(field("progressRate")!, { target: { value: "30" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "更新" })));

    const [wbsId, saved] = (updateTask as jest.Mock).mock.calls[0];
    expect(wbsId).toBe(3);
    expect(saved).toMatchObject({ id: 1, name: "画面設計", yoteiKosu: 45, progressRate: 30 });
    expect(saved).not.toHaveProperty("kijunKosu");
  });

  it("確定前は、これまでどおり基準も入力できる", async () => {
    (isPlanChangeRequired as jest.Mock).mockResolvedValue(false);
    await open(task);

    expect(field("kijunKosu")).toHaveValue(40);
    expect(screen.queryByRole("link", { name: "計画変更を開く" })).not.toBeInTheDocument();
  });

  // `new Date("2026/10/05")` はブラウザのタイムゾーンで解釈されるため、日本では保存するたびに1日前へずれる。
  // UTC の環境では差が出ないので、確認するときは TZ=Asia/Tokyo で実行する
  it("予定日は、日本のブラウザでも、入力した暦日のまま保存する", async () => {
    await open(task);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "更新" })));

    expect((updateTask as jest.Mock).mock.calls[0][1]).toMatchObject({
      yoteiStart: d("2026-10-05"),
      yoteiEnd: d("2026-10-09"),
    });
  });
});
