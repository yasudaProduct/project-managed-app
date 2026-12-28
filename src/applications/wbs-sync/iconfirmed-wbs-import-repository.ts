import type { ManualSnapshotContext, SyncLogData } from '@/applications/task/itask-repository';
import type { BufferPlan, DrawnBuffer } from '@/domains/buffer/buffer-plan';
import type { PlanChange } from '@/domains/plan-change/plan-change';
import type { Task } from '@/domains/task/task';

/** タスクと、反映した後の値の進捗スナップショット */
type TaskWrite = Readonly<{ task: Task; snapshot: ManualSnapshotContext }>;

/** 確定後のインポートで、1つのトランザクションで反映する内容 */
export type ConfirmedWbsImportWrites = Readonly<{
  /** 追加するタスク。IDがあれば、論理削除された同じ番号のタスクを復活させる */
  creates: ReadonlyArray<TaskWrite>;
  /** 名前・工程・担当者・予定を変えるタスク。基準・状態・進捗率は書き込まない */
  updates: ReadonlyArray<TaskWrite>;
  /** 論理削除するタスクと、削除を示す進捗スナップショット（isRemoved=true） */
  removes: ReadonlyArray<{ taskId: number; tombstone: ManualSnapshotContext }>;
  /** 追加と削除の、計画変更の記録。どちらもなければ null */
  planChange: PlanChange | null;
  /** 追加するタスクの分の取り崩し（記録する順） */
  drawdowns: ReadonlyArray<DrawnBuffer>;
  syncLog: SyncLogData;
}>;

export interface IConfirmedWbsImportRepository {
  /**
   * タスクの変更・計画変更の記録・取り崩し・インポートのログを、1つのトランザクションで保存する。
   * plan を読み込んだ後に計画が変わっていれば、何も書き込まず false を返す
   */
  apply(plan: BufferPlan, writes: ConfirmedWbsImportWrites): Promise<boolean>;
}
