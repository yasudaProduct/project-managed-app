/**
 * プロジェクト単位の設定（進捗測定方式・見通し算出方式・ダッシュボード表示設定）。
 * project_settings テーブルに保存される（schedulingSettings / evmExcludeSettings を除く）。
 */

import type { ProgressMeasurementMethod } from "./progress-measurement";
import type { ForecastCalculationMethod } from "./forecast-calculation-method";
import type { EvmForecastMethod } from "./evm-forecast-method";
import type { EvmBufferCostMethod } from "./evm-buffer-cost-method";
import type { EvmPvDistribution } from "./evm-pv-distribution";
import {
  DEFAULT_PROGRESS_REVIEW_CYCLE,
  type ProgressReviewCycle,
} from "./progress-review-cycle";

export interface ProjectSettingsData {
  projectId: string;
  roundToQuarter: boolean;
  progressMeasurementMethod: ProgressMeasurementMethod;
  forecastCalculationMethod: ForecastCalculationMethod;
  evmForecastMethod: EvmForecastMethod;
  evmBufferCostMethod: EvmBufferCostMethod;
  /** バッファの判定：消化率が「出来高率 ＋ この値(pt)」以下なら健全 */
  bufferHealthyMarginPt: number;
  /** バッファの判定：消化率が「出来高率 ＋ この値(pt)」を超えたら危険 */
  bufferCriticalMarginPt: number;
  evmPvDistribution: EvmPvDistribution;
  evmHealthyThresholdPct: number;
  evmWarningThresholdPct: number;
  deadlineAlertDays: number;
  costOverrunThresholdPct: number;
  progressReviewCycle: ProgressReviewCycle;
}

export const DEFAULT_PROJECT_SETTINGS: Omit<ProjectSettingsData, "projectId"> = {
  roundToQuarter: false,
  progressMeasurementMethod: "SELF_REPORTED",
  forecastCalculationMethod: "REALISTIC",
  evmForecastMethod: "CPI_ONLY",
  evmBufferCostMethod: "AVERAGE_RATE",
  bufferHealthyMarginPt: 0,
  bufferCriticalMarginPt: 20,
  evmPvDistribution: "CALENDAR",
  evmHealthyThresholdPct: 90,
  evmWarningThresholdPct: 80,
  deadlineAlertDays: 1,
  costOverrunThresholdPct: 100,
  progressReviewCycle: DEFAULT_PROGRESS_REVIEW_CYCLE,
};

/**
 * 未設定（レコードなし）の場合にデフォルト値で補ったプロジェクト設定を返す。
 * Server Action / Application Service / Query Handler の複数箇所から利用するため共通化する。
 */
export function withProjectSettingsDefaults(
  projectId: string,
  settings: Partial<Omit<ProjectSettingsData, "projectId">> | null
): ProjectSettingsData {
  return {
    projectId,
    roundToQuarter: settings?.roundToQuarter ?? DEFAULT_PROJECT_SETTINGS.roundToQuarter,
    progressMeasurementMethod:
      settings?.progressMeasurementMethod ?? DEFAULT_PROJECT_SETTINGS.progressMeasurementMethod,
    forecastCalculationMethod:
      settings?.forecastCalculationMethod ?? DEFAULT_PROJECT_SETTINGS.forecastCalculationMethod,
    evmForecastMethod: settings?.evmForecastMethod ?? DEFAULT_PROJECT_SETTINGS.evmForecastMethod,
    evmBufferCostMethod:
      settings?.evmBufferCostMethod ?? DEFAULT_PROJECT_SETTINGS.evmBufferCostMethod,
    bufferHealthyMarginPt:
      settings?.bufferHealthyMarginPt ?? DEFAULT_PROJECT_SETTINGS.bufferHealthyMarginPt,
    bufferCriticalMarginPt:
      settings?.bufferCriticalMarginPt ?? DEFAULT_PROJECT_SETTINGS.bufferCriticalMarginPt,
    evmPvDistribution:
      settings?.evmPvDistribution ?? DEFAULT_PROJECT_SETTINGS.evmPvDistribution,
    evmHealthyThresholdPct:
      settings?.evmHealthyThresholdPct ?? DEFAULT_PROJECT_SETTINGS.evmHealthyThresholdPct,
    evmWarningThresholdPct:
      settings?.evmWarningThresholdPct ?? DEFAULT_PROJECT_SETTINGS.evmWarningThresholdPct,
    deadlineAlertDays: settings?.deadlineAlertDays ?? DEFAULT_PROJECT_SETTINGS.deadlineAlertDays,
    costOverrunThresholdPct:
      settings?.costOverrunThresholdPct ?? DEFAULT_PROJECT_SETTINGS.costOverrunThresholdPct,
    progressReviewCycle:
      settings?.progressReviewCycle ?? DEFAULT_PROJECT_SETTINGS.progressReviewCycle,
  };
}
