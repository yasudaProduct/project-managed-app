import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { DataFreshnessPanel } from "@/features/data-freshness/components/data-freshness-panel";
import type { DataFreshnessDto } from "@/applications/data-freshness/data-freshness-application-service";

const makeFreshness = (overrides: Partial<DataFreshnessDto> = {}): DataFreshnessDto => ({
  lastActualsImport: { completedAt: "2026-10-31T00:00:00.000Z", targetMonth: "2026-10", period: null },
  entryCheck: {
    windowStart: "2026-10-19T00:00:00.000Z",
    windowEnd: "2026-10-30T00:00:00.000Z",
    assignees: [
      {
        userId: "u1",
        name: "山田",
        lastRecordDate: "2026-10-30T00:00:00.000Z",
        missingDates: [],
      },
      {
        userId: "u2",
        name: "佐藤",
        lastRecordDate: "2026-10-27T00:00:00.000Z",
        missingDates: ["2026-10-28T00:00:00.000Z", "2026-10-30T00:00:00.000Z"],
      },
    ],
  },
  taskIssues: { noAssigneeCount: 1, noBaselineCount: 0, zeroProgressInProgressCount: 2 },
  ...overrides,
});

describe("DataFreshnessPanel", () => {
  it("入力漏れのある担当者と日付、件数を表示する", () => {
    render(<DataFreshnessPanel freshness={makeFreshness()} />);

    expect(screen.getByText(/入力漏れ 1人/)).toBeInTheDocument();
    const row = screen.getByText("佐藤").closest("tr")!;
    expect(row).toHaveTextContent("2日");
    expect(row).toHaveTextContent("10/28");
    expect(row).toHaveTextContent("10/30");
    expect(screen.queryByText("山田")).not.toBeInTheDocument();
  });

  it("入力漏れがなければその旨を表示する", () => {
    render(
      <DataFreshnessPanel
        freshness={makeFreshness({
          entryCheck: { ...makeFreshness().entryCheck, assignees: [] },
        })}
      />
    );

    expect(screen.getByText(/入力漏れはありません/)).toBeInTheDocument();
  });

  it("タスクデータの不備は件数のあるものだけ表示する", () => {
    render(<DataFreshnessPanel freshness={makeFreshness()} />);

    expect(screen.getByText("担当者未設定 1件")).toBeInTheDocument();
    expect(screen.getByText("着手中で進捗率0% 2件")).toBeInTheDocument();
    expect(screen.queryByText(/基準工数未設定/)).not.toBeInTheDocument();
  });

  it("月報を最後に取り込んだ日時と対象月を表示する", () => {
    render(<DataFreshnessPanel freshness={makeFreshness()} />);

    expect(screen.getByText(/月報の取り込み: 2026\/10\/31 .+（2026-10分）/)).toBeInTheDocument();
    // タスク（WBS）の正はシステムなので、WBSの取り込み日時は鮮度として示さない
    expect(screen.queryByText(/WBS同期/)).not.toBeInTheDocument();
  });

  it("対象月を指定せずに取り込んだ場合は全期間と表示する", () => {
    render(
      <DataFreshnessPanel
        freshness={makeFreshness({
          lastActualsImport: { completedAt: "2026-10-31T00:00:00.000Z", targetMonth: null, period: null },
        })}
      />
    );

    expect(screen.getByText(/月報の取り込み: .+（全期間）/)).toBeInTheDocument();
  });

  it("ファイルからの取り込みが最後なら、取り込んだ期間を表示する", () => {
    render(
      <DataFreshnessPanel
        freshness={makeFreshness({
          lastActualsImport: {
            completedAt: "2026-11-02T03:00:00.000Z",
            targetMonth: null,
            period: { from: "2026-10-01", to: "2026-10-31" },
          },
        })}
      />
    );

    expect(screen.getByText(/月報の取り込み: .*（ファイル 2026\/10\/01〜2026\/10\/31）/)).toBeInTheDocument();
  });

  it("月報を取り込んだ履歴がなければその旨を表示する", () => {
    render(<DataFreshnessPanel freshness={makeFreshness({ lastActualsImport: null })} />);

    expect(screen.getByText(/月報の取り込み: 履歴なし/)).toBeInTheDocument();
  });
});
