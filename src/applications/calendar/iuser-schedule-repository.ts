import { UserSchedule } from '@/domains/calendar/assignee-working-calendar';

export interface IUserScheduleRepository {
  findAll(): Promise<UserSchedule[]>;

  findByUserId(userId: string): Promise<UserSchedule[]>;

  findByUserIdAndDateRange(
    userId: string,
    startDate: Date,
    endDate: Date
  ): Promise<UserSchedule[]>;

  findByUsersAndDateRange(
    userIds: string[],
    startDate: Date,
    endDate: Date
  ): Promise<UserSchedule[]>;

  findByUserIdAndDate(userId: string, date: Date): Promise<UserSchedule[]>;

  save(schedule: UserSchedule): Promise<UserSchedule>;

  update(id: number, schedule: Partial<UserSchedule>): Promise<UserSchedule>;

  delete(id: number): Promise<void>;

  /** 範囲の中の予定の件数 */
  countInScope(scope: UserScheduleScope): Promise<number>;

  /**
   * 範囲の中の予定を、渡された予定で置き換える（削除と作成を1つのトランザクションで行う）。
   * 範囲の外の予定には触れない。範囲の外の予定が渡されたら、何も書き換えずに例外にする
   */
  replaceInScope(
    scope: UserScheduleScope,
    schedules: Omit<UserSchedule, "id">[]
  ): Promise<{ deletedCount: number; createdCount: number }>;
}

/** 予定を置き換える範囲 */
export interface UserScheduleScope {
  /** 期間の開始日（UTC の0時。この日を含む） */
  from: Date;
  /** 期間の終了日（UTC の0時。この日を含む） */
  to: Date;
  /** 対象の利用者。null は全員 */
  userIds: string[] | null;
}
