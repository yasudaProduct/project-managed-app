"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type {
  EvmMetricsData,
  ScheduleForecastData,
} from "@/applications/evm/evm-dashboard-dto";
import {
  TrendingUp,
  TrendingDown,
  AlertCircle,
  CheckCircle,
  AlertTriangle,
  Info,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { formatEvmValue, evmIndexBarColorClass } from "@/features/evm/utils/evm-format";
import {
  EVM_FORECAST_METHOD_LABELS,
  EVM_FORECAST_METHOD_DESCRIPTIONS,
} from "@/types/evm-forecast-method";

type EvmMetricsCardProps = {
  metrics: EvmMetricsData;
  scheduleForecast?: ScheduleForecastData | null;
  /**
   * 実績(WorkRecord)が未取込のためEV/SPIが過小評価されている状態。
   * ライブEVは実績開始日でゲートされるため、進捗率が入っていても実績が無いとEV=0になる。
   */
  actualsNotImported?: boolean;
};

export function EvmMetricsCard({
  metrics,
  scheduleForecast,
  actualsNotImported = false,
}: EvmMetricsCardProps) {
  const formatForecastDate = (iso: string | null): string =>
    iso ? new Date(iso).toLocaleDateString("ja-JP") : "—";

  /** 金額・工数の表示（内訳表・CSVと同一の丸め基準） */
  const formatValue = (value: number): string =>
    formatEvmValue(value, metrics.calculationMode);

  /** SPI/CPIバーの色はヘルスバッジと同じプロジェクト設定しきい値に連動させる */
  const thresholds = {
    healthy: metrics.healthyThreshold,
    warning: metrics.warningThreshold,
  };

  const forecastMethodLabel = EVM_FORECAST_METHOD_LABELS[metrics.forecastMethod];
  const forecastMethodFormula =
    EVM_FORECAST_METHOD_DESCRIPTIONS[metrics.forecastMethod];
  // Radix Tooltip の内容は hover 前に描画されないため、指標の説明は aria-label にも持たせる
  const eacDescription = `EAC（完了時総コスト）: プロジェクト完了時点の総コスト予測。${forecastMethodLabel}で算出`;
  const etcDescription =
    "ETC（残コスト）: EAC - AC。評価日以降、残作業に必要なコストの予測";

  const renderForecastCompletion = () => {
    if (!scheduleForecast) return null;
    const f = scheduleForecast;
    const statusText: Record<string, string> = {
      no_plan: "計画がありません",
      not_started: "プロジェクト開始前",
      no_progress: "出来高がないため予測できません",
      completed_scope: "全量完了済み",
    };
    return (
      <div className="space-y-1">
        <p className="flex items-center text-sm text-muted-foreground">
          予測完了日
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>{<Info className="w-4 ml-2" />}</TooltipTrigger>
              <TooltipContent className="max-w-sm">
                Earned Schedule法による予測です。
                <br />
                PV曲線上で現在のEVに相当する時点（ES）と実経過時間の比
                （時間ベースSPI）から、完了時期を推定します。
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </p>
        {f.status === "ok" ? (
          <>
            <p className="text-xl font-semibold">
              {formatForecastDate(f.forecastCompletionDate)}
            </p>
            <p className="text-xs text-muted-foreground">
              計画終了日: {formatForecastDate(f.plannedEndDate)}
              {f.delayDays !== null && f.delayDays !== 0 && (
                <span
                  className={
                    f.delayDays > 0
                      ? "ml-1 text-red-600 font-medium"
                      : "ml-1 text-green-600 font-medium"
                  }
                >
                  （{f.delayDays > 0 ? `+${f.delayDays}日遅延` : `${-f.delayDays}日前倒し`}）
                </span>
              )}
            </p>
          </>
        ) : (
          <p className="text-xl font-semibold text-muted-foreground">
            {statusText[f.status] ?? "—"}
          </p>
        )}
      </div>
    );
  };
  const getHealthBadge = () => {
    switch (metrics.healthStatus) {
      case "healthy":
        return (
          <Badge className="bg-green-500 hover:bg-green-600">
            <CheckCircle className="h-3 w-3 mr-1" />
            健全
          </Badge>
        );
      case "warning":
        return (
          <Badge className="bg-yellow-500 hover:bg-yellow-600">
            <AlertTriangle className="h-3 w-3 mr-1" />
            注意
          </Badge>
        );
      case "critical":
        return (
          <Badge variant="destructive">
            <AlertCircle className="h-3 w-3 mr-1" />
            危機的
          </Badge>
        );
      case "no_data":
        return (
          <Badge variant="secondary">
            <Info className="h-3 w-3 mr-1" />
            開始前
          </Badge>
        );
    }
  };

  /**
   * 差異アイコンを取得
   * @param value 差異
   * @returns 差異アイコン（正の場合は上向きの矢印、負の場合は下向きの矢印、0の場合はnull）
   */
  const getVarianceIcon = (value: number): React.ReactNode | null => {
    if (value > 0) {
      return <TrendingUp className="h-6 w-6 text-green-500" />;
    } else if (value < 0) {
      return <TrendingDown className="h-6 w-6 text-red-500" />;
    }
    return null;
  };

  /**
   * パーセンテージをフォーマット
   * @param value パーセンテージ
   * @returns パーセンテージをフォーマットした文字列
   */
  const formatPercentage = (value: number): string => {
    return `${(value * 100).toFixed(1)}%`;
  };

  return (
    <div className="space-y-4">
      {/* 実績未取込の警告（ライブEVは実績開始日でゲートされるためEV/SPIが過小に出る） */}
      {actualsNotImported && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            <span className="font-semibold">実績未取込</span>
            のためEV/SPIが過小に表示されています。進捗率は登録されていますが作業実績
            (月報)が取り込まれていないため、出来高(EV)が0として計算されます。EVM確認前に
            月報インポートを実行してください。
          </AlertDescription>
        </Alert>
      )}

      {/* ヘルスステータス */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="">
              <div className="flex items-center">
                評価日: {new Date(metrics.date).toLocaleDateString("ja-JP")}
                <span className="ml-2">{getHealthBadge()}</span>
              </div>
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-12">
            {/* 指標 */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {/* <div>
              <p className="flex items-center text-sm text-muted-foreground">
                完了率
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      {<Info className="w-4 ml-2" />}
                    </TooltipTrigger>
                    <TooltipContent className="max-w-sm">
                      完了率 = (EV / BAC) × 100%
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </p>
              <p className="text-2xl font-bold">
                {metrics.completionRate.toFixed(1)}%
              </p>
            </div> */}
              <div>
                <p className="flex items-center text-sm text-muted-foreground">
                  スケジュール効率指数 (SPI)
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {<Info className="w-4 ml-2" />}
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        SPI= EV / PV
                        <br />
                        計画に対する進捗の効率性を示す指標です。
                        <br />
                        1以上であれば計画より進んでいることを示し、1未満であれば遅れていることを示します。
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </p>
                <p className="text-2xl font-bold">
                  {metrics.spi !== null ? metrics.spi.toFixed(3) : "—"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {metrics.spi !== null
                    ? `${formatPercentage(metrics.spi)} の進捗効率`
                    : "計画価値が未発生のため算出できません"}
                </p>
                {metrics.spi !== null && (
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className={`h-2 rounded-full ${evmIndexBarColorClass(
                        metrics.spi,
                        thresholds
                      )}`}
                      style={{ width: `${Math.min(metrics.spi * 100, 100)}%` }}
                    />
                  </div>
                )}
              </div>
              <div>
                <p className="flex items-center text-sm text-muted-foreground">
                  コスト効率指数 (CPI)
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {<Info className="w-4 ml-2" />}
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        CPI = EV / AC
                        <br />
                        投入したコストに対する出来高の効率性を示す指標です。
                        <br />
                        1以上であればコストが予算内であることを示し、1未満であればコスト超過を示します。
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </p>
                <p className="text-2xl font-bold">
                  {metrics.cpi !== null ? metrics.cpi.toFixed(3) : "—"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {metrics.cpi !== null
                    ? `${formatPercentage(metrics.cpi)} のコスト効率`
                    : "実績コストが未投入のため算出できません"}
                </p>
                {metrics.cpi !== null && (
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className={`h-2 rounded-full ${evmIndexBarColorClass(
                        metrics.cpi,
                        thresholds
                      )}`}
                      style={{ width: `${Math.min(metrics.cpi * 100, 100)}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
            {/* 差異分析 */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-8">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="flex items-center text-sm text-muted-foreground">
                    スケジュール差異 (SV)
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          {<Info className="w-4 ml-2" />}
                        </TooltipTrigger>
                        <TooltipContent className="max-w-sm">
                          SV = EV - PV
                          <br />
                          進捗が計画に対してどれだけ前後しているかを示す指標です。
                          <br />
                          正の値は進捗が計画より進んでいることを示し、負の値は遅れていることを示します。
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {getVarianceIcon(metrics.sv)}
                  <p className="text-xl font-semibold">
                    {formatValue(metrics.sv)}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground ">
                  {metrics.sv > 0
                    ? "進捗が計画より進んでいます"
                    : "進捗が計画より遅れています"}
                </p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="flex items-center text-sm text-muted-foreground">
                    コスト差異 (CV)
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          {<Info className="w-4 ml-2" />}
                        </TooltipTrigger>
                        <TooltipContent className="max-w-sm">
                          CV = EV - AC
                          <br />
                          コストが予算に対してどれだけ前後しているかを示す指標です。
                          <br />
                          正の値はコストが予算内であることを示し、負の値はコスト超過を示します。
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {getVarianceIcon(metrics.cv)}
                  <p className="text-xl font-semibold">
                    {formatValue(metrics.cv)}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {metrics.cv > 0
                    ? "コストが予算内です"
                    : "コストが予算を超過しています"}
                </p>
              </div>
              <div className="space-y-2">
                <p className="flex items-center text-sm text-muted-foreground">
                  残作業効率指数 (TCPI)
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {<Info className="w-4 ml-2" />}
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        TCPI = (BAC - EV) / (BAC - AC)
                        <br />
                        残りの作業を残りの予算で終えるために必要な効率です。
                        <br />
                        1を超えると計画以上の効率が必要です。現在のCPIより大きい場合、今のペースでは予算内に収まりません。
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </p>
                <p
                  className={`text-xl font-semibold ${
                    metrics.tcpi === null || metrics.tcpi > 1
                      ? "text-red-600"
                      : ""
                  }`}
                >
                  {metrics.tcpi !== null ? metrics.tcpi.toFixed(3) : "—"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {metrics.tcpi === null
                    ? "残予算がないため、予算内での完了はできません"
                    : metrics.tcpi > 1
                      ? `予算内に収めるには計画の${formatPercentage(metrics.tcpi)}の効率が必要です`
                      : "計画どおりの効率で予算内に完了できます"}
                </p>
              </div>
            </div>
            {/* 予測指標 */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-8">
              <div className="space-y-1">
                <p className="flex items-center text-sm text-muted-foreground">
                  完了時総コスト (EAC)
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Info className="w-4 ml-2" aria-label={eacDescription} />
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        {forecastMethodLabel}: {forecastMethodFormula}
                        <br />
                        プロジェクト完了時点の総コスト予測です。
                        <br />
                        算出方式はプロジェクト設定またはダッシュボードの「予測方式」で切り替えます。
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </p>
                <p className="text-xl font-semibold">
                  {formatValue(metrics.eac)}
                </p>
              </div>
              <div className="space-y-1">
                <p className="flex items-center text-sm text-muted-foreground">
                  残コスト (ETC)
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Info className="w-4 ml-2" aria-label={etcDescription} />
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        ETC = EAC - AC
                        <br />
                        評価日以降、残作業に必要なコストの予測です。
                        <br />
                        EACと同じ予測方式の前提で算出されます。
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </p>
                <p className="text-xl font-semibold">
                  {formatValue(metrics.etc)}
                </p>
              </div>
              <div className="space-y-1">
                <p className="flex items-center text-sm text-muted-foreground">
                  完了時差異 (VAC)
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {<Info className="w-4 ml-2" />}
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        VAC = BAC - EAC
                        <br />
                        プロジェクト完了時の予測差異を示す指標です。
                        <br />
                        予算に対して完了時にどれだけの差異があるかを予測します。
                        <br />
                        正の値は当初に計画した予算内でプロジェクトが完了する可能性が高く、負の値は予算オーバーになる可能性が高くなります。
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </p>
                <div className="flex items-center gap-2">
                  <p className="text-xl font-semibold">
                    {formatValue(metrics.vac)}
                  </p>
                  {getVarianceIcon(metrics.vac)}
                </div>
              </div>
              {renderForecastCompletion()}
            </div>
            {/* 基本指標 */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-8">
              <div className="space-y-1">
                <p className="flex items-center text-sm text-muted-foreground">
                  計画価値 (PV)
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {<Info className="w-4 ml-2" />}
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        評価日までの計画値の合計。
                        <br />
                        プロジェクトがどれだけ進むべきかを示す指標です。
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </p>
                <p className="text-xl font-semibold">{metrics.formattedPv}</p>
              </div>
              <div className="space-y-1">
                <p className="flex items-center text-sm text-muted-foreground">
                  出来高 (EV)
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {<Info className="w-4 ml-2" />}
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        評価日までに実際に完了した作業の価値の合計。
                        <br />
                        プロジェクトの進捗状況を示す指標です。
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </p>
                <p className="text-xl font-semibold">{metrics.formattedEv}</p>
              </div>
              <div className="space-y-1">
                <p className="flex items-center text-sm text-muted-foreground">
                  実コスト (AC)
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {<Info className="w-4 ml-2" />}
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        評価日までに実際に投入したコストの合計。
                        <br />
                        プロジェクトのコスト状況を示す指標です。
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </p>
                <p className="text-xl font-semibold">{metrics.formattedAc}</p>
              </div>
              <div className="space-y-1">
                <p className="flex items-center text-sm text-muted-foreground">
                  完了時予算 (BAC)
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {<Info className="w-4 ml-2" />}
                      </TooltipTrigger>
                      <TooltipContent className="max-w-sm">
                        プロジェクト完了時の予算総額。
                        <br />
                        プロジェクトの予算目標を示す指標です。
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </p>
                <p className="text-xl font-semibold">{metrics.formattedBac}</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
