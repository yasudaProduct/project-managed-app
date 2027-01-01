import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import WbsAssigneePage from "@/app/wbs/[id]/assignee/page";
import {
  deleteWbsAssignee,
  getWbsAssignees,
} from "@/features/assignee/actions/wbs-assignee-actions";
import { toast } from "@/hooks/use-toast";

const mockPush = jest.fn();
const mockRefresh = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));

jest.mock("@/features/assignee/actions/wbs-assignee-actions", () => ({
  getWbsAssignees: jest.fn(),
  deleteWbsAssignee: jest.fn(),
}));

describe("WbsAssigneePage", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    (getWbsAssignees as jest.Mock).mockResolvedValue([
      {
        id: 30,
        wbsId: 7,
        assignee: { id: "u1", name: "山田太郎", rate: 100, seq: 1 },
      },
    ]);

    render(await WbsAssigneePage({ params: Promise.resolve({ id: 7 }) }));
  });

  const clickDelete = async () => {
    await userEvent.click(screen.getByRole("button", { name: "メニューを開く" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "削除" }));
  };

  it("削除に成功したら、ページ遷移せずに一覧を更新すること", async () => {
    (deleteWbsAssignee as jest.Mock).mockResolvedValue({ success: true });

    await clickDelete();

    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
    expect(deleteWbsAssignee).toHaveBeenCalledWith(30);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("削除に失敗したら、エラーを表示して一覧を更新しないこと", async () => {
    (deleteWbsAssignee as jest.Mock).mockResolvedValue({
      success: false,
      error: "担当者の削除に失敗しました。",
    });

    await clickDelete();

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "担当者の削除に失敗しました。",
          variant: "destructive",
        })
      )
    );
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("削除の通信に失敗したら、エラーを表示すること", async () => {
    (deleteWbsAssignee as jest.Mock).mockImplementation(() =>
      Promise.reject(new Error("通信エラー"))
    );

    await clickDelete();

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "通信エラー",
          variant: "destructive",
        })
      )
    );
  });
});
