import type { WorkRecordDetail } from '@/types/work-record'

/** ユーザー・日付ごとの実績時間の合計（全WBS横断） */
export type DailyWorkHours = {
  userId: string
  date: Date
  hours: number
}

/**
 * 作業実績の置き換えの範囲（期間 × 人 × WBS）。
 * WBS の実績には、wbsId で直接紐づくものと、その WBS のタスクに紐づくものの両方を含める
 */
export type WorkRecordScope = {
  /** 期間の開始日（この日を含む。UTC 0時） */
  from: Date
  /** 期間の終了日（この日を含む。UTC 0時） */
  to: Date
  /** 対象の人。null は全員 */
  userIds: string[] | null
  wbsIds: number[]
}

/** 取り込みで登録する作業実績 */
export type ImportedWorkRecord = {
  userId: string
  wbsId: number
  /** WBS にだけ紐づく実績は null */
  taskId: number | null
  /** 作業した日（UTC 0時） */
  date: Date
  hours: number
}

export interface IWorkRecordRepository {
  findAll(): Promise<WorkRecordDetail[]>
  /** 期間内（両端含む）のユーザー・日付ごとの実績時間の合計（全WBS横断） */
  findDailyHoursByUsers(userIds: string[], startDate: Date, endDate: Date): Promise<DailyWorkHours[]>
  /** 指定日以前で実績時間が0より大きい最終日（ユーザーごと。実績がなければ含まない） */
  findLastRecordDateByUsers(userIds: string[], onOrBefore: Date): Promise<Map<string, Date>>
  /** 範囲の中にある作業実績の件数 */
  countInScope(scope: WorkRecordScope): Promise<number>
  /**
   * 範囲の中の作業実績を、渡した内容で置き換える（削除と作成を1つのトランザクションで行う）。
   * 範囲の外の作業実績が混じっていれば、何も書き込まずに失敗する
   */
  replaceInScope(scope: WorkRecordScope, workRecords: ImportedWorkRecord[]): Promise<{ deletedCount: number; createdCount: number }>
}