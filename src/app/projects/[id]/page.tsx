export const dynamic = 'force-dynamic';

import { notFound } from "next/navigation";
import { getProjectById } from "@/features/project/actions/project-actions";
import { getLatestWbsByProjectId } from "@/features/wbs/actions/wbs-actions";
import { getWbsPhases } from "@/features/phase/actions/wbs-phase-actions";
import { getWbsAssignees } from "@/features/assignee/actions/assignee-actions";
import { getTaskAll } from "@/features/task/actions/wbs-task-actions";
import { getMilestones, listMilestoneForecasts } from "@/features/milestone/actions/milestone-actions";
import { listTaskDelays } from "@/features/task-delay/actions/task-delay-actions";
import { getDataFreshness } from "@/features/data-freshness/actions/data-freshness-actions";
import { getPreviousReviewDate } from "@/features/progress-review/actions/progress-review-actions";
import { getBufferStatus, getEvmTrend } from "@/features/evm/actions/evm-actions";
import { isPlanChangeRequired } from "@/features/plan-change/actions/plan-change-actions";
import { ArrowLeft, Edit } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getProjectSettings } from "@/features/project-settings/actions/project-settings-actions";
import { getWbsImportSchedule } from "@/features/import-schedule/actions/wbs-import-schedule-actions";
import { listSteadyWorkTasks } from "@/features/standing-work/actions/steady-work-plan-actions";
import { Badge } from "@/components/ui/badge";
import { getProjectStatusName } from "@/utils/utils";
import { WbsManagementContent } from "@/features/wbs/components/wbs-management-content";

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id: projectId } = await params;
  const { tab } = await searchParams;

  const project = await getProjectById(projectId);
  if (!project) {
    notFound();
  }

  // プロジェクトに対する最新のWBSを取得
  const latestWbs = await getLatestWbsByProjectId(projectId);
  if (!latestWbs) {
    // WBSが存在しない場合は、プロジェクトの基本情報のみ表示
    return (
      <div className="container mx-auto py-8 px-4">
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-4">
            <Link
              href="/projects"
              className="text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <span className="text-muted-foreground">/</span>
            <Link
              href="/projects"
              className="text-muted-foreground hover:text-foreground"
            >
              プロジェクト一覧
            </Link>
            <span className="text-muted-foreground">/</span>
            <span className="font-medium">{project.name}</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-3">
              <h1 className="text-3xl font-bold">{project.name}</h1>
              <Badge
                variant={project.status === "ACTIVE" ? "default" : "secondary"}
                className="text-xs"
              >
                {getProjectStatusName(project.status)}
              </Badge>
            </div>

            <div className="flex flex-wrap gap-2">
              <Link href={`/projects/${project.id}/edit`}>
                <Button size="sm" className="gap-2">
                  <Edit className="h-4 w-4" />
                  編集
                </Button>
              </Link>
            </div>
          </div>
        </div>

        <div className="text-center py-8">
          <p className="text-muted-foreground">
            このプロジェクトにはまだWBSが作成されていません。
          </p>
        </div>
      </div>
    );
  }

  // WBS関連のデータを取得
  const [tasks, phases, assignees, milestones, settings, importSchedule, planChangeRequired] =
    await Promise.all([
      getTaskAll(latestWbs.id),
      getWbsPhases(latestWbs.id),
      getWbsAssignees(latestWbs.id),
      getMilestones(latestWbs.id),
      getProjectSettings(projectId),
      getWbsImportSchedule(latestWbs.id),
      isPlanChangeRequired(latestWbs.id),
    ]);
  // 期限間近の日数・前回の確認日はプロジェクト設定に依存するため、設定の取得後に判定する
  const previousReviewDate = await getPreviousReviewDate(settings.progressReviewCycle);
  const [taskDelays, dataFreshness, milestoneForecasts, evmTrend, steadyWorkTasks, bufferStatus] = await Promise.all([
    listTaskDelays(latestWbs.id, settings.deadlineAlertDays, previousReviewDate ?? undefined),
    getDataFreshness(latestWbs.id),
    listMilestoneForecasts(latestWbs.id),
    getEvmTrend(latestWbs.id, projectId),
    // 常設プロジェクトのみ定常枠タブを表示する
    project.kind === "STANDING" ? listSteadyWorkTasks(latestWbs.id) : Promise.resolve([]),
    // 常設プロジェクトではバッファを使わない
    project.kind === "STANDING" ? Promise.resolve(null) : getBufferStatus(latestWbs.id),
  ]);

  return (
    <div className="container mx-auto mt-2">
      <WbsManagementContent
        wbsId={latestWbs.id}
        wbsName={latestWbs.name}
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
        showTags={false}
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
