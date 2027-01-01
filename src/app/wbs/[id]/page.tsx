export const dynamic = 'force-dynamic';

import { notFound } from "next/navigation";
import { getWbsById } from "@/features/wbs/actions/wbs-actions";
import { getProjectById } from "@/features/project/actions/project-actions";
import { getWbsPhases } from "@/features/phase/actions/wbs-phase-actions";
import { getWbsAssignees } from "@/features/assignee/actions/assignee-actions";
import { getTaskAll } from "@/features/task/actions/wbs-task-actions";
import { getMilestones, listMilestoneForecasts } from "@/features/milestone/actions/milestone-actions";
import { listTaskDelays } from "@/features/task-delay/actions/task-delay-actions";
import { getDataFreshness } from "@/features/data-freshness/actions/data-freshness-actions";
import { getPreviousReviewDate } from "@/features/progress-review/actions/progress-review-actions";
import { getBufferStatus, getEvmTrend } from "@/features/evm/actions/evm-actions";
import { isPlanChangeRequired } from "@/features/plan-change/actions/plan-change-actions";
import { getProjectSettings } from "@/features/project-settings/actions/project-settings-actions";
import { getWbsImportSchedule } from "@/features/import-schedule/actions/wbs-import-schedule-actions";
import { listSteadyWorkTasks } from "@/features/standing-work/actions/steady-work-plan-actions";
import { WbsManagementContent } from "@/features/wbs/components/wbs-management-content";

export default async function WbsManagementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: number }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const { tab } = await searchParams;

  const wbs = await getWbsById(id);
  if (!wbs) {
    notFound();
  }

  const project = await getProjectById(wbs.projectId);
  if (!project) {
    notFound();
  }

  const [tasks, phases, assignees, milestones, settings, importSchedule, planChangeRequired] =
    await Promise.all([
      getTaskAll(wbs.id),
      getWbsPhases(wbs.id),
      getWbsAssignees(wbs.id),
      getMilestones(wbs.id),
      getProjectSettings(wbs.projectId),
      getWbsImportSchedule(wbs.id),
      isPlanChangeRequired(wbs.id),
    ]);
  // 期限間近の日数・前回の確認日はプロジェクト設定に依存するため、設定の取得後に判定する
  const previousReviewDate = await getPreviousReviewDate(settings.progressReviewCycle);
  const [taskDelays, dataFreshness, milestoneForecasts, evmTrend, steadyWorkTasks, bufferStatus] = await Promise.all([
    listTaskDelays(wbs.id, settings.deadlineAlertDays, previousReviewDate ?? undefined),
    getDataFreshness(wbs.id),
    listMilestoneForecasts(wbs.id),
    getEvmTrend(wbs.id, wbs.projectId),
    // 常設プロジェクトのみ定常枠タブを表示する
    project.kind === "STANDING" ? listSteadyWorkTasks(wbs.id) : Promise.resolve([]),
    // 常設プロジェクトではバッファを使わない
    project.kind === "STANDING" ? Promise.resolve(null) : getBufferStatus(wbs.id),
  ]);

  return (
    <div className="container mx-auto mt-2">
      <WbsManagementContent
        wbsId={wbs.id}
        wbsName={wbs.name}
        project={project}
        tasks={tasks}
        phases={phases}
        assignees={assignees}
        milestones={milestones}
        milestoneForecasts={milestoneForecasts}
        steadyWorkTasks={steadyWorkTasks}
        taskDelays={taskDelays}
        dataFreshness={dataFreshness}
        previousReviewDate={previousReviewDate}
        evmTrend={evmTrend}
        bufferStatus={bufferStatus}
        importSchedule={importSchedule}
        defaultTab={tab}
        showEvm={true}
        showTags={true}
        defaultProgressMethod={settings.progressMeasurementMethod}
        defaultForecastMethod={settings.evmForecastMethod}
        progressReviewCycle={settings.progressReviewCycle}
        deadlineAlertDays={settings.deadlineAlertDays ?? 1}
        costOverrunThresholdPct={settings.costOverrunThresholdPct ?? 100}
        planChangeRequired={planChangeRequired}
      />
    </div>
  );
}
