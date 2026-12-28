import type { ManualSnapshotContext } from '@/applications/task/itask-repository';
import type { PlanChange } from '@/domains/plan-change/plan-change';
import type { Task } from '@/domains/task/task';

/** 計画変更の記録と一緒に反映する、タスクの変更（記録の明細と対になる） */
export type PlanChangeTaskWrites = Readonly<{
  /** 追加するタスク。予定と基準を持たせる */
  creates: ReadonlyArray<Task>;
  /** 基準を変えるタスク（変更後の値を持つ）と、変更後の進捗スナップショット。予定や担当者などは書き込まない */
  updates: ReadonlyArray<{ task: Task; snapshot: ManualSnapshotContext }>;
  /** 削除するタスクと、削除を示す進捗スナップショット（isRemoved=true） */
  removes: ReadonlyArray<{ taskId: number; tombstone: ManualSnapshotContext }>;
}>;

/** 計画変更の記録（集約）のリポジトリ。追記のみで、更新・削除はない */
export interface IPlanChangeRepository {
  /** 記録した順。確定し直す前の記録も含む（どの確定に対する変更かは confirmationEntryId で見分ける） */
  findByWbsId(wbsId: number): Promise<PlanChange[]>;

  /**
   * 記録とタスクの変更を1つのトランザクションで保存する。
   * バッファ計画が確定済みでないか、planVersion を読み込んだ後に計画が変わっていれば、何も書き込まず null を返す。
   * @param planVersion 変更の内容を決めるときに読み込んだ、バッファ計画の版
   * @returns 記録のID
   */
  register(change: PlanChange, writes: PlanChangeTaskWrites, planVersion: number): Promise<number | null>;
}
