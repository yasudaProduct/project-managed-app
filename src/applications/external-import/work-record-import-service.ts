import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import type {
  IWorkRecordRepository,
  ImportedWorkRecord,
  WorkRecordScope,
} from '@/applications/work-record/iwork-record-repository';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';
import { ImportScope, dateRangeOf, expandToMonths } from '@/domains/external-import/import-scope';
import { toWorkRecordStandardRow } from '@/domains/external-import/standard-row';
import type {
  ImportPeriod,
  ImportPlanSummary,
  RowError,
  ScopeUsersMode,
  StandardRecord,
  UnmatchedKeyDto,
} from '@/types/external-import';
import { taskKeyOf, type IKeyResolver, type ResolvedProject, type ResolvedUser } from './key-resolver';

/** プレビューに出すエラーの上限 */
const MAX_ERRORS = 100;
/** プレビューに出す「登録する行」の上限 */
const MAX_SAMPLE_ROWS = 20;
/** 取り込めない理由に並べる、対応づかない利用者キーの上限 */
const MAX_KEYS_IN_REASON = 10;

const SAMPLE_COLUMNS = [
  { key: 'user', label: '利用者' },
  { key: 'date', label: '日付' },
  { key: 'wbs', label: 'WBS' },
  { key: 'task', label: 'タスク' },
  { key: 'hours', label: '作業時間' },
];

export interface WorkRecordImportInput {
  /** 標準形式（作業実績）の行 */
  records: StandardRecord[];
  /** 送信元（標準形式どおりのファイルは null）。キーの対応表を引くのに使う */
  sourceId: number | null;
  usersMode: ScopeUsersMode;
  /** 取り込み範囲の期間。省くと、取り込む行の日付から決める */
  period?: ImportPeriod;
  /** 期間を省いたときの決め方。month は、先頭の月の初日〜最後の月の末日（月単位のデータ用） */
  defaultPeriodUnit?: 'day' | 'month';
  /** 対象の WBS。指定すると、その WBS に対応する行だけを取り込む */
  targetWbsIds?: number[];
}

export interface WorkRecordImportPlan {
  summary: ImportPlanSummary;
  /** 置き換える範囲。取り込む行がなく決められないときは null */
  scope: WorkRecordScope | null;
  workRecords: ImportedWorkRecord[];
}

export interface IWorkRecordImportService {
  /** 取り込みの計画を立てる（何も書き込まない） */
  plan(input: WorkRecordImportInput): Promise<WorkRecordImportPlan>;
  /** 計画のとおりに、範囲の中の作業実績を置き換える */
  execute(plan: WorkRecordImportPlan): Promise<{ deletedCount: number; createdCount: number }>;
}

const countUp = (counter: Map<string, number>, key: string) => counter.set(key, (counter.get(key) ?? 0) + 1);
const toUnmatched = (counter: Map<string, number>): UnmatchedKeyDto[] => [...counter].map(([key, rowCount]) => ({ key, rowCount }));
const sumOf = (items: UnmatchedKeyDto[]) => items.reduce((sum, { rowCount }) => sum + rowCount, 0);

/**
 * 作業実績の取り込み。標準形式の行を、範囲（期間 × 人 × WBS）の置き換えとして取り込む。
 * ファイルからの取り込みと、月報のデータベースからの取り込みの、どちらもここを通る。
 *
 * - WBS に対応しない行（案件外の作業など）は取り込まず、件数を示す
 * - WBS に対応する行の利用者が対応づかなければ、全体を取り込まない（実績の抜けに気づけるようにするため）
 * - WBS に対応する行に読めない値があれば、全体を取り込まない
 * - タスクが見つからない行は、WBS にだけ紐づけ、警告として示す
 * - 0時間の行は登録しないが、その人と WBS を置き換えの対象にする（実績を0に訂正したとき、古い実績を消すため）
 * - 期間の外の日付の行は取り込まない
 */
@injectable()
export class WorkRecordImportService implements IWorkRecordImportService {
  constructor(
    @inject(SYMBOL.IWorkRecordRepository) private readonly workRecordRepository: IWorkRecordRepository,
    @inject(SYMBOL.IKeyResolver) private readonly keyResolver: IKeyResolver
  ) { }

  async plan(input: WorkRecordImportInput): Promise<WorkRecordImportPlan> {
    const { records, usersMode, targetWbsIds } = input;
    const uniqueKeys = (field: string) => [...new Set(records.map((record) => record.values[field]).filter((key) => key !== ''))];
    const [projects, users] = await Promise.all([
      this.keyResolver.resolveProjects(input.sourceId, uniqueKeys('projectKey')),
      this.keyResolver.resolveUsers(input.sourceId, uniqueKeys('userKey')),
    ]);

    const errors: RowError[] = [];
    let errorRowCount = 0;
    const unmatchedProjects = new Map<string, number>();
    const unmatchedUsers = new Map<string, number>();
    let outOfTargetRowCount = 0;
    const scopeUsers = new Map<string, ResolvedUser>();
    const scopeWbs = new Map<number, ResolvedProject>();
    /** WBS と利用者が対応づき、日付が読めた行 */
    const candidates: { record: StandardRecord; user: ResolvedUser; wbs: ResolvedProject }[] = [];

    for (const record of records) {
      const { projectKey, userKey } = record.values;
      const user = users.get(userKey);
      const wbs = projects.get(projectKey);
      if (!wbs) {
        countUp(unmatchedProjects, projectKey);
        // 対象の WBS を絞らない取り込みでは、案件の実績がなくなった人の古い実績も消せるように、
        // WBS に対応しない行にだけ載っている人も、置き換えの対象にする
        if (user && targetWbsIds === undefined) scopeUsers.set(user.id, user);
        continue;
      }
      if (targetWbsIds !== undefined && !targetWbsIds.includes(wbs.id)) {
        outOfTargetRowCount++;
        continue;
      }
      scopeWbs.set(wbs.id, wbs);
      if (userKey === '') {
        errors.push(...record.errors);
        errorRowCount++;
        continue;
      }
      if (!user) {
        countUp(unmatchedUsers, userKey);
        continue;
      }
      scopeUsers.set(user.id, user);
      const dateError = record.errors.find((error) => error.field === 'date');
      if (dateError) {
        errors.push(dateError);
        errorRowCount++;
        continue;
      }
      candidates.push({ record, user, wbs });
    }

    const fileDateRange = dateRangeOf(candidates.map(({ record }) => record.values.date));
    const defaultPeriod = fileDateRange && input.defaultPeriodUnit === 'month' ? expandToMonths(fileDateRange) : fileDateRange;
    const period = input.period ?? defaultPeriod;
    const importScope = period ? ImportScope.create({ ...period, usersMode }) : null;

    const taskEntries = new Map<string, { wbsId: number; taskKey: string }>();
    for (const { record, wbs } of candidates) {
      const taskKey = record.values.taskKey;
      if (taskKey !== '') taskEntries.set(taskKeyOf(wbs.id, taskKey), { wbsId: wbs.id, taskKey });
    }
    const taskIds = taskEntries.size > 0 ? await this.keyResolver.resolveTasks([...taskEntries.values()]) : new Map<string, number>();

    const workRecords: ImportedWorkRecord[] = [];
    const sampleRows: Record<string, string>[] = [];
    const unmatchedTasks = new Map<string, number>();
    let outOfPeriodCount = 0;
    let zeroHourRowCount = 0;
    let inScopeRowCount = 0;
    for (const { record, user, wbs } of candidates) {
      if (!importScope || !importScope.containsDate(record.values.date)) {
        outOfPeriodCount++;
        continue;
      }
      if (record.errors.length > 0) {
        errors.push(...record.errors);
        errorRowCount++;
        continue;
      }
      inScopeRowCount++;
      const row = toWorkRecordStandardRow(record);
      if (row.hours === 0) {
        zeroHourRowCount++;
        continue;
      }
      const taskId = row.taskKey === '' ? null : taskIds.get(taskKeyOf(wbs.id, row.taskKey)) ?? null;
      if (row.taskKey !== '' && taskId === null) countUp(unmatchedTasks, `${wbs.name} / ${row.taskKey}`);

      workRecords.push({ userId: user.id, wbsId: wbs.id, taskId, date: new Date(`${row.date}T00:00:00.000Z`), hours: row.hours });
      if (sampleRows.length < MAX_SAMPLE_ROWS) {
        sampleRows.push({
          rowNumber: String(row.rowNumber),
          user: user.name,
          date: row.date,
          wbs: wbs.name,
          task: row.taskKey,
          hours: String(row.hours),
        });
      }
    }

    const scope: WorkRecordScope | null =
      importScope && scopeWbs.size > 0
        ? {
          from: importScope.fromDate,
          to: importScope.toDate,
          userIds: usersMode === 'ALL' ? null : [...scopeUsers.keys()],
          wbsIds: [...scopeWbs.keys()],
        }
        : null;
    const canCount = scope !== null && inScopeRowCount > 0;
    const deleteCount = canCount ? await this.workRecordRepository.countInScope(scope) : 0;

    const unmatchedUserList = toUnmatched(unmatchedUsers);
    const unmatchedProjectList = toUnmatched(unmatchedProjects);
    const unmatchedTaskList = toUnmatched(unmatchedTasks);
    const blockReason = this.blockReasonOf(errorRowCount, unmatchedUserList, canCount);

    return {
      scope,
      workRecords,
      summary: {
        totalRows: records.length,
        fileDateRange,
        period,
        usersMode,
        targetUserCount: scopeUsers.size,
        importCount: workRecords.length,
        deleteCount,
        outOfPeriodCount,
        unmatchedUsers: unmatchedUserList,
        unmatchedRowCount: sumOf(unmatchedUserList),
        errors: errors.slice(0, MAX_ERRORS),
        errorCount: errorRowCount,
        sampleColumns: SAMPLE_COLUMNS,
        sampleRows,
        canExecute: blockReason === null,
        blockReason,
        workRecord: {
          targetWbsNames: [...scopeWbs.values()].map((wbs) => wbs.name),
          unmatchedProjects: unmatchedProjectList,
          unmatchedProjectRowCount: sumOf(unmatchedProjectList),
          outOfTargetRowCount,
          unmatchedTasks: unmatchedTaskList,
          unmatchedTaskRowCount: sumOf(unmatchedTaskList),
          zeroHourRowCount,
        },
      },
    };
  }

  async execute(plan: WorkRecordImportPlan): Promise<{ deletedCount: number; createdCount: number }> {
    const { summary, scope } = plan;
    if (!summary.canExecute || !scope) {
      throw new ImportRuleError(summary.blockReason ?? '取り込めません');
    }
    return this.workRecordRepository.replaceInScope(scope, plan.workRecords);
  }

  private blockReasonOf(errorRowCount: number, unmatchedUsers: UnmatchedKeyDto[], hasRowsInScope: boolean): string | null {
    if (errorRowCount > 0) return `読めない値のある行が ${errorRowCount} 件あります。ファイルかマッピングを直してください`;
    if (unmatchedUsers.length > 0) {
      const keys = unmatchedUsers.slice(0, MAX_KEYS_IN_REASON).map(({ key }) => key).join('、');
      const more = unmatchedUsers.length > MAX_KEYS_IN_REASON ? ` ほか${unmatchedUsers.length - MAX_KEYS_IN_REASON}件` : '';
      return `利用者が対応づかない行があります（${keys}${more}）。キーの対応表で、当システムの利用者に対応づけてください`;
    }
    // 取り込む行がないのに範囲だけ消すことはしない（設定やデータの取り違えで、実績が消えるのを防ぐ）
    if (!hasRowsInScope) return '取り込む行がありません';
    return null;
  }
}
