import type { ManualSnapshotContext } from '@/applications/task/itask-repository';
import type { BaselineFill, BufferSourceTask } from '@/domains/buffer/buffer-baseline';
import type { BufferItem } from '@/domains/buffer/buffer-item';
import type { BufferLedger } from '@/domains/buffer/buffer-ledger';
import type {
  AddedBuffer,
  BufferPlan,
  CanceledBufferPlan,
  CanceledDrawdown,
  ConfirmedBufferPlan,
  DrawnBuffer,
  ReleasedBuffer,
  ReviewedRisk,
} from '@/domains/buffer/buffer-plan';
import type { PlanChange } from '@/domains/plan-change/plan-change';
import type { Task } from '@/domains/task/task';

/** 取り崩しを取り消すときの、作ったタスクの変更（取り消しの記録の「タスクの扱い」と対になる） */
export type DrawdownCancelTaskWrite =
  /** 削除する。tombstone は、削除を示す進捗スナップショット（isRemoved=true） */
  | Readonly<{ type: 'DELETE'; tombstone: ManualSnapshotContext }>
  /** 残して、計画変更で追加したものとして記録する */
  | Readonly<{ type: 'RECLASSIFY'; change: PlanChange }>;

/**
 * バッファ計画（集約）のリポジトリ
 * @description
 * 書き込みは計画の状態と版を照合してから行う。計画が確定済み・変更済みなどで反映しなかったときは
 * false を返し、何も書き込まない。
 */
export interface IBufferPlanRepository {
  /** 計画と明細（登録順）。計画がまだなければ null */
  findByWbsId(wbsId: number): Promise<BufferPlan | null>;

  /**
   * 台帳（記録順）。計画がなければ空の台帳。
   * 確定の取り消しでは、計画を読み込んだ後にこれを呼ぶ（間に記録が増えても、版の照合で検出できる）
   */
  findLedgerByWbsId(wbsId: number): Promise<BufferLedger>;

  /** 有効なタスク（工程順・タスクNo順）の、基準・予定・担当者の単価 */
  findSourceTasks(wbsId: number): Promise<BufferSourceTask[]>;

  /** 明細を追加する。計画がなければ作る。計画中でなければ false */
  addItem(wbsId: number, item: BufferItem): Promise<boolean>;

  /** 明細を更新する。計画中でないか、この WBS の明細でなければ false */
  updateItem(wbsId: number, item: BufferItem): Promise<boolean>;

  /** 明細を削除する。計画中でないか、この WBS の明細でなければ false */
  deleteItem(wbsId: number, itemId: number): Promise<boolean>;

  /**
   * 確定を保存する（計画・明細・台帳・確定時のタスク一覧と、基準の補完を1つのトランザクションで）。
   * 読み込んだ後に計画が変わったか、補うタスクに基準が入力されていれば false
   */
  confirm(confirmed: ConfirmedBufferPlan, fills: ReadonlyArray<BaselineFill>): Promise<boolean>;

  /** 確定の取り消しを保存する（計画・明細・台帳を1つのトランザクションで）。読み込んだ後に計画が変わっていれば false */
  cancelConfirmation(canceled: CanceledBufferPlan): Promise<boolean>;

  // 確定後の操作。どれも、確定済みで、読み込んだ後に計画が変わっていないときだけ、1つのトランザクションで反映する

  /** 追加：明細と台帳 */
  recordAddition(added: AddedBuffer): Promise<boolean>;

  /**
   * 取り崩し：タスクの作成と台帳。理由が「リスクの発生」なら、対象の明細の状態も更新する
   * @param task 作るタスク。基準工数は、台帳に記録する工数（drawn.entry.hours）と同じにする
   */
  recordDrawdown(drawn: DrawnBuffer, task: Task): Promise<boolean>;

  /** 取り崩しの取り消し：作ったタスクの削除か計画変更の記録と、台帳 */
  recordDrawdownCancel(canceled: CanceledDrawdown, write: DrawdownCancelTaskWrite): Promise<boolean>;

  /** 解放：台帳だけ */
  recordRelease(released: ReleasedBuffer): Promise<boolean>;

  /** 見直し：リスクの明細だけ。台帳の操作ではないので記録しない */
  recordRiskReview(reviewed: ReviewedRisk): Promise<boolean>;
}
