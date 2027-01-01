import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import type { IUserScheduleRepository } from '@/applications/calendar/iuser-schedule-repository';
import type { UserSchedule } from '@/domains/calendar/assignee-working-calendar';
import { dateRangeOf, ImportScope } from '@/domains/external-import/import-scope';
import { toScheduleStandardRow } from '@/domains/external-import/standard-row';
import type { ImportPeriod, ImportPlanSummary, RowError, ScopeUsersMode, StandardRecord, UnmatchedKeyDto } from '@/types/external-import';
import type { IKeyResolver } from './key-resolver';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';

/** プレビューに返す、読めない値の上限 */
const MAX_ERRORS = 200;
/** プレビューに返す、登録する行の上限 */
const MAX_SAMPLE_ROWS = 20;

const SAMPLE_COLUMNS = [
  { key: 'rowNumber', label: '行' },
  { key: 'user', label: '利用者' },
  { key: 'date', label: '日付' },
  { key: 'startTime', label: '開始時刻' },
  { key: 'endTime', label: '終了時刻' },
  { key: 'title', label: '件名' },
  { key: 'location', label: '場所' },
];

export interface ScheduleImportInput {
  /** マッピングを当てた行（標準形式） */
  records: StandardRecord[];
  /** 送信元（標準形式どおりのファイルは null） */
  sourceId: number | null;
  usersMode: ScopeUsersMode;
  /** 省略すると、ファイルの中の日付の最小〜最大 */
  period?: ImportPeriod;
}

export interface ScheduleImportPlan {
  summary: ImportPlanSummary;
  /** 置き換えの対象の利用者。null は全員 */
  scopeUserIds: string[] | null;
  schedules: Omit<UserSchedule, 'id'>[];
}

export interface IScheduleImportService {
  /** 何を取り込み、何を取り込まないかを決める（書き込まない） */
  plan(input: ScheduleImportInput): Promise<ScheduleImportPlan>;
  /** 範囲の中の予定を、計画の予定で置き換える */
  execute(plan: ScheduleImportPlan): Promise<{ deletedCount: number; createdCount: number }>;
}

/**
 * スケジュールの取り込み。入力は標準形式の行で、取り込み元には依存しない。
 *
 * 行の扱い:
 * - 利用者が対応づかない行は取り込まない（外部の出力には、当システムを使わない人も含まれるため）。件数を必ず返す
 * - 利用者が対応づく行に読めない値があれば、エラーにして全体を取り込まない
 * - 期間の外の日付の行は取り込まない
 */
@injectable()
export class ScheduleImportService implements IScheduleImportService {
  constructor(
    @inject(SYMBOL.IUserScheduleRepository) private readonly userScheduleRepository: IUserScheduleRepository,
    @inject(SYMBOL.IKeyResolver) private readonly keyResolver: IKeyResolver
  ) { }

  async plan(input: ScheduleImportInput): Promise<ScheduleImportPlan> {
    const { records, usersMode } = input;
    const keys = [...new Set(records.map((record) => record.values.userKey).filter((key) => key !== ''))];
    const users = await this.keyResolver.resolveUsers(input.sourceId, keys);

    const errors: RowError[] = [];
    let errorRowCount = 0;
    const unmatched = new Map<string, number>();
    const matchedUserIds = new Set<string>();
    /** 利用者が対応づき、日付が読めた行 */
    const candidates: { record: StandardRecord; userId: string; userName: string }[] = [];

    for (const record of records) {
      const userKey = record.values.userKey;
      if (userKey === '') {
        errors.push(...record.errors);
        errorRowCount++;
        continue;
      }
      const user = users.get(userKey);
      if (!user) {
        unmatched.set(userKey, (unmatched.get(userKey) ?? 0) + 1);
        continue;
      }
      matchedUserIds.add(user.id);
      const dateError = record.errors.find((error) => error.field === 'date');
      if (dateError) {
        errors.push(dateError);
        errorRowCount++;
        continue;
      }
      candidates.push({ record, userId: user.id, userName: user.name });
    }

    const fileDateRange = dateRangeOf(candidates.map(({ record }) => record.values.date));
    const period = input.period ?? fileDateRange;
    const scope = period ? ImportScope.create({ ...period, usersMode }) : null;

    const schedules: Omit<UserSchedule, 'id'>[] = [];
    const sampleRows: Record<string, string>[] = [];
    let outOfPeriodCount = 0;
    for (const { record, userId, userName } of candidates) {
      if (!scope || !scope.containsDate(record.values.date)) {
        outOfPeriodCount++;
        continue;
      }
      if (record.errors.length > 0) {
        errors.push(...record.errors);
        errorRowCount++;
        continue;
      }
      const row = toScheduleStandardRow(record);
      schedules.push({
        userId,
        date: new Date(`${row.date}T00:00:00.000Z`),
        startTime: row.startTime,
        endTime: row.endTime,
        title: row.title,
        location: row.location,
        description: row.description,
      });
      if (sampleRows.length < MAX_SAMPLE_ROWS) {
        sampleRows.push({
          rowNumber: String(row.rowNumber),
          user: userName,
          date: row.date,
          startTime: row.startTime,
          endTime: row.endTime,
          title: row.title,
          location: row.location,
        });
      }
    }

    const scopeUserIds = usersMode === 'ALL' ? null : [...matchedUserIds];
    const canCount = scope !== null && schedules.length > 0;
    const deleteCount = canCount
      ? await this.userScheduleRepository.countInScope({ from: scope.fromDate, to: scope.toDate, userIds: scopeUserIds })
      : 0;

    const unmatchedUsers: UnmatchedKeyDto[] = [...unmatched].map(([key, rowCount]) => ({ key, rowCount }));
    const blockReason = this.blockReasonOf(errorRowCount, schedules.length);

    return {
      scopeUserIds,
      schedules,
      summary: {
        totalRows: records.length,
        fileDateRange,
        period,
        usersMode,
        targetUserCount: matchedUserIds.size,
        importCount: schedules.length,
        deleteCount,
        outOfPeriodCount,
        unmatchedUsers,
        unmatchedRowCount: unmatchedUsers.reduce((sum, { rowCount }) => sum + rowCount, 0),
        errors: errors.slice(0, MAX_ERRORS),
        errorCount: errorRowCount,
        sampleColumns: SAMPLE_COLUMNS,
        sampleRows,
        canExecute: blockReason === null,
        blockReason,
      },
    };
  }

  async execute(plan: ScheduleImportPlan): Promise<{ deletedCount: number; createdCount: number }> {
    const { summary } = plan;
    if (!summary.canExecute || !summary.period) {
      throw new ImportRuleError(summary.blockReason ?? '取り込めません');
    }
    const scope = ImportScope.create({ ...summary.period, usersMode: summary.usersMode });
    return this.userScheduleRepository.replaceInScope(
      { from: scope.fromDate, to: scope.toDate, userIds: plan.scopeUserIds },
      plan.schedules
    );
  }

  private blockReasonOf(errorRowCount: number, importCount: number): string | null {
    if (errorRowCount > 0) return `読めない値のある行が ${errorRowCount} 件あります。ファイルかマッピングを直してください`;
    // 取り込む行がないのに範囲だけ消すことはしない（設定やファイルの取り違えで、予定が消えるのを防ぐ）
    if (importCount === 0) return '取り込む行がありません';
    return null;
  }
}
