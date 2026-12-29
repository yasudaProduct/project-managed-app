import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { BufferSettings } from "@/features/project-settings/components/buffer-settings";

jest.mock("@/features/project-settings/actions/project-settings-actions", () => ({
  getProjectSettings: jest.fn(),
  updateEvmSettings: jest.fn(),
}));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));

import { getProjectSettings, updateEvmSettings } from "@/features/project-settings/actions/project-settings-actions";
import { toast } from "@/hooks/use-toast";

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

/** プロジェクト設定のバッファ（docs/specs/15-buffer.md 11章） */
describe("BufferSettings", () => {
  const healthy = () => screen.getByLabelText("健全の境界（pt）");
  const critical = () => screen.getByLabelText("危険の境界（pt）");
  const save = () => fireEvent.click(screen.getByRole("button", { name: "保存" }));

  beforeEach(() => {
    jest.clearAllMocks();
    (getProjectSettings as jest.Mock).mockResolvedValue({
      evmBufferCostMethod: "DEFAULT_RATE",
      bufferHealthyMarginPt: 5,
      bufferCriticalMarginPt: 25,
    });
    (updateEvmSettings as jest.Mock).mockResolvedValue({ success: true, data: undefined });
  });

  it("保存済みの設定を読み込み、変更して保存する", async () => {
    render(<BufferSettings projectId="p1" />);
    await waitFor(() => expect(critical()).toHaveValue(25));
    expect(screen.getByRole("radio", { name: "デフォルト単価" })).toBeChecked();

    fireEvent.click(screen.getByRole("radio", { name: "WBS平均単価" }));
    fireEvent.change(healthy(), { target: { value: "0" } });
    save();

    await waitFor(() =>
      expect(updateEvmSettings).toHaveBeenCalledWith("p1", {
        evmBufferCostMethod: "AVERAGE_RATE",
        bufferHealthyMarginPt: 0,
        bufferCriticalMarginPt: 25,
      })
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "保存しました" })));
  });

  it.each([
    ["26", "健全の境界は、危険の境界以下にしてください"],
    ["", "0〜100の整数で入力してください"],
    ["1.5", "0〜100の整数で入力してください"],
  ])("健全の境界が %p なら保存しない", async (value, message) => {
    render(<BufferSettings projectId="p1" />);
    await waitFor(() => expect(critical()).toHaveValue(25));

    fireEvent.change(healthy(), { target: { value } });
    save();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(updateEvmSettings).not.toHaveBeenCalled();
  });

  it("保存に失敗したら、理由を通知する", async () => {
    (updateEvmSettings as jest.Mock).mockResolvedValue({ success: false, error: "入力値が不正です。" });
    render(<BufferSettings projectId="p1" />);
    await waitFor(() => expect(critical()).toHaveValue(25));
    save();

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "入力値が不正です。", variant: "destructive" })
      )
    );
  });
});
