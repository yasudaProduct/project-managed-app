import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { EvmBufferStatus } from "@/applications/evm/evm-dashboard-dto";
import { ProjectInfoCard } from "@/features/wbs/components/project-info-card";

const confirmed: EvmBufferStatus = {
  status: "CONFIRMED",
  secured: 170,
  unused: 90,
  overrun: 35,
  remaining: 55,
  consumed: 115,
  consumptionPct: 67.647,
  progressPct: 50,
  zone: "warning",
  forecastRemaining: 20,
  healthyMarginPt: 0,
  criticalMarginPt: 20,
};

/** プロジェクト概要のバッファ（docs/specs/15-buffer.md 9章「表示する場所」：判定と、バッファ残） */
describe("ProjectInfoCard のバッファ", () => {
  const renderCard = (buffer: EvmBufferStatus | null) =>
    render(
      <ProjectInfoCard
        wbsId={3}
        project={{ description: null, status: "ACTIVE", startDate: new Date("2026-04-01"), endDate: new Date("2027-03-31") }}
        phases={[]}
        assignees={[]}
        tasks={[]}
        milestones={[]}
        taskDelays={[]}
        deadlineAlertDays={3}
        costOverrunThresholdPct={100}
        buffer={buffer}
      />
    );

  it("確定後は、判定とバッファ残を示し、バッファ計画へ移動できる", () => {
    renderCard(confirmed);

    expect(screen.getByText("注意")).toBeInTheDocument();
    expect(screen.getByText("残り 55.0h / 確保量 170.0h")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "バッファ計画" })).toHaveAttribute("href", "/wbs/3/buffer");
  });

  it("未確定なら「未確定」とだけ示す", () => {
    renderCard({ status: "UNCONFIRMED" });

    expect(screen.getByText("未確定")).toBeInTheDocument();
    expect(screen.queryByText(/残り/)).not.toBeInTheDocument();
  });

  it("バッファを扱わないとき（常設プロジェクトなど）は、欄を出さない", () => {
    renderCard(null);

    expect(screen.queryByText("バッファ")).not.toBeInTheDocument();
  });
});
