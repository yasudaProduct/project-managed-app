import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { BufferProbabilitySettingsForm } from "@/features/system-settings/components/buffer-probability-settings-form";

jest.mock("@/features/system-settings/actions/system-settings-actions", () => ({ updateBufferProbabilityPcts: jest.fn() }));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));

import { updateBufferProbabilityPcts } from "@/features/system-settings/actions/system-settings-actions";

/** 発生確率の値（システム全体。docs/specs/15-buffer.md 5章・11章） */
describe("BufferProbabilitySettingsForm", () => {
  const input = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const save = () => fireEvent.click(screen.getByRole("button", { name: "保存" }));

  beforeEach(() => {
    jest.clearAllMocks();
    (updateBufferProbabilityPcts as jest.Mock).mockResolvedValue({ success: true, data: undefined });
    render(<BufferProbabilitySettingsForm pcts={{ HIGH: 70, MEDIUM: 40, LOW: 10 }} />);
  });

  it("今の値を表示し、変更して保存する", async () => {
    expect(screen.getByLabelText("高（%）")).toHaveValue(70);

    input("高（%）", "80");
    save();

    await waitFor(() => expect(updateBufferProbabilityPcts).toHaveBeenCalledWith({ HIGH: 80, MEDIUM: 40, LOW: 10 }));
  });

  it("高・中・低の順に小さくなっていなければ、保存しない", async () => {
    input("中（%）", "70");
    save();

    expect(await screen.findByText("発生確率は、高・中・低の順に小さくなるように入力してください。")).toBeInTheDocument();
    expect(updateBufferProbabilityPcts).not.toHaveBeenCalled();
  });

  it("1〜100 の整数でなければ、保存しない", async () => {
    input("低（%）", "0");
    save();

    expect(await screen.findByText("発生確率は1〜100の範囲で入力してください。")).toBeInTheDocument();
    expect(updateBufferProbabilityPcts).not.toHaveBeenCalled();
  });
});
