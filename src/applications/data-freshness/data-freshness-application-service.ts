import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import { calendarDateInTimeZone, utcDateKey } from '@/utils/date-util';
import { CompanyCalendar } from '@/domains/calendar/company-calendar';
import { isFullDayOffTitle } from '@/domains/calendar/full-day-off';
import {
  listRecentBusinessDays,
  findMissingWorkEntryDates,
  type PlannedPeriod,
} from '@/domains/work-record/missing-work-entry';
import type { Task } from '@/domains/task/task';
import type { ITaskRepository } from '@/applications/task/itask-repository';
import type { IWbsAssigneeRepository } from '@/applications/wbs/iwbs-assignee-repository';
import type { IWorkRecordRepository } from '@/applications/work-record/iwork-record-repository';
import type { IUserScheduleRepository } from '@/applications/calendar/iuser-schedule-repository';
import type { ICompanyHolidayRepository } from '@/applications/calendar/icompany-holiday-repository';
import type { ISystemSettingsRepository } from '@/applications/system-settings/isystem-settings-repository';
import type { IWbsRepository } from '@/applications/wbs/iwbs-repository';
import type { IImportJobRepository } from '@/applications/import-job/iimport-job-repository';
import type { ISteadyWorkPlanRepository } from '@/applications/standing-work/isteady-work-plan-repository';
import type { SteadyWorkPlan } from '@/domains/standing-work/steady-work-plan';

/** 入力漏れを確認する営業日数（前日まで）。毎日入力する運用で、2週間分見れば漏れに気づける */
export const MISSING_ENTRY_CHECK_BUSINESS_DAYS = 10;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** データの鮮度（Server Action 経由でクライアントへ渡すため日付は ISO 文字列） */
export type DataFreshnessDto = {
  /**
   * 月報（実績）を最後に取り込んだ日時。取り込んだことがなければ null。
   * - targetMonth: 月報のデータベースからの取り込みの対象月（全期間なら null）
   * - period: ファイルからの取り込みの期間（YYYY-MM-DD）。データベースからの取り込みなら null
   */
  lastActualsImport: {
    completedAt: string;
    targetMonth: string | null;
    period: { from: string; to: string } | null;
  } | null;
  entryCheck: {
    windowStart: string | null;
    windowEnd: string | null;
    assignees: Array<{
      userId: string;
      name: string;
      lastRecordDate: string | null;
      missingDates: string[];
    }>;
  };
  taskIssues: {
    noAssigneeCount: number;
    noBaselineCount: number;
    zeroProgressInProgressCount: number;
  };
};

export type GetDataFreshnessOptions = {
  now?: Date;
};

export interface IDataFreshnessApplicationService {
  getDataFreshness(wbsId: number, options?: GetDataFreshnessOptions): Promise<DataFreshnessDto>;
}

/**
 * 「この数字は信用できるか」を判断するためのデータの鮮度
 * （docs/plans/progress-management-analysis-requirements.md 1-4）。
 */
@injectable()
export class DataFreshnessApplicationService implements IDataFreshnessApplicationService {
  constructor(
    @inject(SYMBOL.ITaskRepository)
    private readonly taskRepository: ITaskRepository,
    @inject(SYMBOL.IWbsAssigneeRepository)
    private readonly wbsAssigneeRepository: IWbsAssigneeRepository,
    @inject(SYMBOL.IWorkRecordRepository)
    private readonly workRecordRepository: IWorkRecordRepository,
    @inject(SYMBOL.IUserScheduleRepository)
    private readonly userScheduleRepository: IUserScheduleRepository,
    @inject(SYMBOL.ICompanyHolidayRepository)
    private readonly companyHolidayRepository: ICompanyHolidayRepository,
    @inject(SYMBOL.ISystemSettingsRepository)
    private readonly systemSettingsRepository: ISystemSettingsRepository,
    @inject(SYMBOL.IWbsRepository)
    private readonly wbsRepository: IWbsRepository,
    @inject(SYMBOL.IImportJobRepository)
    private readonly importJobRepository: IImportJobRepository,
    @inject(SYMBOL.ISteadyWorkPlanRepository)
    private readonly steadyWorkPlanRepository: ISteadyWorkPlanRepository
  ) {}

  public async getDataFreshness(
    wbsId: number,
    options: GetDataFreshnessOptions = {}
  ): Promise<DataFreshnessDto> {
    const today = calendarDateInTimeZone(options.now ?? new Date());
    const [tasks, assignees, lastActualsImport, steadyPlans] = await Promise.all([
      this.taskRepository.findActiveByWbsId(wbsId),
      this.wbsAssigneeRepository.findByWbsId(wbsId),
      this.findLastActualsImport(wbsId),
      // 常設プロジェクトの定常枠は有効期間を予定期間とみなす
      this.steadyWorkPlanRepository.findByWbsId(wbsId),
    ]);

    return {
      lastActualsImport,
      entryCheck: await this.checkWorkEntries(
        tasks,
        steadyPlans,
        assignees.map((assignee) => ({
          userId: assignee.userId,
          name: assignee.userName ?? assignee.userId,
        })),
        today
      ),
      taskIssues: this.countTaskIssues(tasks),
    };
  }

  /** 実績の取り込みのジョブは、対象を WBS 名で持つ（月報のデータベースは PROJECT_ID、ファイルは取り込んだ WBS の名前） */
  private async findLastActualsImport(wbsId: number): Promise<DataFreshnessDto['lastActualsImport']> {
    const wbs = await this.wbsRepository.findById(wbsId);
    if (!wbs) return null;
    const job = await this.importJobRepository.findLastCompletedActualsImport(wbs.name);
    if (!job?.completedAt) return null;
    const { from, to } = job.options ?? {};
    return {
      completedAt: job.completedAt.toISOString(),
      targetMonth: job.targetMonth ?? null,
      period: job.type === 'WORK_RECORD' && typeof from === 'string' && typeof to === 'string' ? { from, to } : null,
    };
  }

  private async checkWorkEntries(
    tasks: Task[],
    steadyPlans: SteadyWorkPlan[],
    assignees: Array<{ userId: string; name: string }>,
    today: Date
  ): Promise<DataFreshnessDto['entryCheck']> {
    const userIds = assignees.map((assignee) => assignee.userId);
    const yesterday = new Date(today.getTime() - MS_PER_DAY);
    // 確認期間の最も古い日は、休日を挟んでも営業日数の3倍まで遡れば必ず含まれる
    const lookbackStart = new Date(
      yesterday.getTime() - MISSING_ENTRY_CHECK_BUSINESS_DAYS * 3 * MS_PER_DAY
    );
    const [systemSettings, companyHolidays] = await Promise.all([
      this.systemSettingsRepository.get(),
      this.companyHolidayRepository.findByDateRange(lookbackStart, yesterday),
    ]);
    const calendar = new CompanyCalendar(systemSettings.standardWorkingHours, companyHolidays);
    const businessDays = listRecentBusinessDays(
      (date) => !calendar.isCompanyHoliday(date),
      yesterday,
      MISSING_ENTRY_CHECK_BUSINESS_DAYS
    );
    const windowStart = businessDays[0] ?? null;
    const windowEnd = businessDays[businessDays.length - 1] ?? null;

    const [dailyHours, schedules, lastRecordDates] = await Promise.all([
      windowStart && windowEnd
        ? this.workRecordRepository.findDailyHoursByUsers(userIds, windowStart, windowEnd)
        : Promise.resolve([]),
      windowStart && windowEnd
        ? this.userScheduleRepository.findByUsersAndDateRange(userIds, windowStart, windowEnd)
        : Promise.resolve([]),
      this.workRecordRepository.findLastRecordDateByUsers(userIds, today),
    ]);

    return {
      windowStart: windowStart?.toISOString() ?? null,
      windowEnd: windowEnd?.toISOString() ?? null,
      assignees: assignees.map((assignee) => {
        const missingDates = findMissingWorkEntryDates({
          businessDays,
          plannedPeriods: this.plannedPeriodsOf(tasks, steadyPlans, assignee.userId, today),
          recordedDateKeys: new Set(
            dailyHours
              .filter((row) => row.userId === assignee.userId && row.hours > 0)
              .map((row) => utcDateKey(row.date))
          ),
          dayOffDateKeys: new Set(
            schedules
              .filter(
                (schedule) =>
                  schedule.userId === assignee.userId && isFullDayOffTitle(schedule.title)
              )
              .map((schedule) => utcDateKey(schedule.date))
          ),
        });
        return {
          userId: assignee.userId,
          name: assignee.name,
          lastRecordDate: lastRecordDates.get(assignee.userId)?.toISOString() ?? null,
          missingDates: missingDates.map((date) => date.toISOString()),
        };
      }),
    };
  }

  /** 担当者の予定期間 = 担当タスクの YOTEI 期間 + 担当タスクの定常枠の有効期間（無期限は今日まで） */
  private plannedPeriodsOf(
    tasks: Task[],
    steadyPlans: SteadyWorkPlan[],
    userId: string,
    today: Date
  ): PlannedPeriod[] {
    const periods: PlannedPeriod[] = [];
    for (const task of tasks) {
      if (task.assignee?.userId !== userId) continue;
      const start = task.getYoteiStart();
      const end = task.getYoteiEnd();
      if (start && end) periods.push({ start, end });
      for (const plan of steadyPlans) {
        if (plan.taskId !== task.id) continue;
        periods.push({ start: plan.validFrom, end: plan.validTo ?? today });
      }
    }
    return periods;
  }

  private countTaskIssues(tasks: Task[]): DataFreshnessDto['taskIssues'] {
    return {
      noAssigneeCount: tasks.filter((task) => !task.assignee).length,
      // 基準（KIJUN）未設定のタスクは EVM の BAC が予定工数にフォールバックする
      noBaselineCount: tasks.filter((task) => !task.getKijunKosus()).length,
      zeroProgressInProgressCount: tasks.filter(
        (task) => task.getStatus() === 'IN_PROGRESS' && !task.progressRate
      ).length,
    };
  }
}
