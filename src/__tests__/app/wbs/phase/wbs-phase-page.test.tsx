import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import WbsPhasePage from "@/app/wbs/[id]/phase/page";
import {
  deleteWbsPhase,
  getWbsPhases,
  updateWbsPhase,
} from "@/features/phase/actions/wbs-phase-actions";

const mockPush = jest.fn();
const mockRefresh = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

jest.mock("@/features/phase/actions/wbs-phase-actions", () => ({
  getWbsPhases: jest.fn(),
  updateWbsPhase: jest.fn(),
  deleteWbsPhase: jest.fn(),
}));

jest.mock("@/features/phase/actions/phase-actions", () => ({
  createPhaseTemplate: jest.fn(),
  updatePhase: jest.fn(),
}));

describe("WbsPhasePage", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    (getWbsPhases as jest.Mock).mockResolvedValue([
      { id: 50, wbsId: 7, name: "設計", code: "D1", seq: 1 },
    ]);
    (updateWbsPhase as jest.Mock).mockResolvedValue({
      success: true,
      data: { id: 50 },
    });
    (deleteWbsPhase as jest.Mock).mockResolvedValue({ success: true });

    render(await WbsPhasePage({ params: Promise.resolve({ id: 7 }) }));
  });

  const openMenu = () =>
    userEvent.click(screen.getByRole("button", { name: "メニューを開く" }));

  it("「編集」からダイアログで工程を更新でき、ページ遷移しないこと", async () => {
    await openMenu();
    await userEvent.click(await screen.findByRole("menuitem", { name: "編集" }));

    const nameInput = await screen.findByPlaceholderText("工程名");
    expect(nameInput).toHaveValue("設計");
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "基本設計");
    await userEvent.click(screen.getByRole("button", { name: "更新" }));

    await waitFor(() =>
      expect(updateWbsPhase).toHaveBeenCalledWith(
        50,
        7,
        expect.objectContaining({ name: "基本設計", code: "D1", seq: 1 })
      )
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("「削除」を押してもページ遷移しないこと", async () => {
    await openMenu();
    await userEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await waitFor(() => expect(deleteWbsPhase).toHaveBeenCalledWith(50));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("行をクリックしても工程テンプレートの編集画面へ遷移しないこと", async () => {
    // WBS工程のIDは工程テンプレートのIDとは別物のため、/wbs/phase/[id] には渡せない
    await userEvent.click(screen.getByText("設計"));

    expect(mockPush).not.toHaveBeenCalled();
  });

  const submitEdit = async () => {
    await openMenu();
    await userEvent.click(await screen.findByRole("menuitem", { name: "編集" }));
    await userEvent.click(await screen.findByRole("button", { name: "更新" }));
    await waitFor(() => expect(updateWbsPhase).toHaveBeenCalled());
  };

  it("更新に成功したら、ダイアログを閉じて一覧を更新すること", async () => {
    await submitEdit();

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("更新に失敗したら、入力を続けられるようにダイアログを閉じないこと", async () => {
    (updateWbsPhase as jest.Mock).mockResolvedValue({
      success: false,
      error: "フェーズの更新に失敗しました。",
    });

    await submitEdit();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "更新" })).toBeEnabled()
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("削除に成功したら、一覧を更新すること", async () => {
    await openMenu();
    await userEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("削除に失敗したら、一覧を更新しないこと", async () => {
    (deleteWbsPhase as jest.Mock).mockResolvedValue({
      success: false,
      error: "フェーズの削除に失敗しました。",
    });

    await openMenu();
    await userEvent.click(await screen.findByRole("menuitem", { name: "削除" }));

    await waitFor(() => expect(deleteWbsPhase).toHaveBeenCalled());
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
