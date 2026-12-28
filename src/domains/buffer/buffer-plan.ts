import type { BufferPlanStatus } from '@/types/buffer';
import type { EvmBufferCostMethod } from '@/types/evm-buffer-cost-method';
import type { BufferItem, BufferTargetTask } from './buffer-item';
import type { BufferLedger, BufferLedgerEntry } from './buffer-ledger';
import { roundAmount, roundHours } from './buffer-rounding';
import { BufferRuleError } from './buffer-rule-error';

/** 確定時に固定する値 */
export type BufferPlanConfirmation = Readonly<{
  /** 当初BAC（工数） */
  initialBacHours: number;
  /** 当初BAC（金額） */
  initialBacAmount: number;
  /** 換算単価（円/h） */
  hourlyRate: number;
  rateMethod: EvmBufferCostMethod;
}>;

/** 確定時のタスク一覧の1件。確定後に追加・削除・変更されたタスクを特定するために記録する */
export type BufferBaselineTask = BufferTargetTask &
  Readonly<{
    taskId: number;
    taskNo: string;
    costPerHour: number;
  }>;

export type ConfirmBufferPlanInput = Readonly<{
  /** 確定時点の全タスク（未設定の基準を予定の値で埋めた後） */
  tasks: ReadonlyArray<BufferBaselineTask>;
  hourlyRate: number;
  rateMethod: EvmBufferCostMethod;
  /** 確定日（日付のみ、UTC 0時） */
  confirmedOn: Date;
  /** 確定者（ユーザーID） */
  confirmedBy: string;
}>;

export type CancelBufferConfirmationInput = Readonly<{
  canceledOn: Date;
  canceledBy: string;
  reason: string;
}>;

/** 確定の結果。計画・台帳・確定時のタスク一覧は、1つのトランザクションで保存する */
export type ConfirmedBufferPlan = Readonly<{
  plan: BufferPlan;
  confirmation: BufferPlanConfirmation;
  entry: BufferLedgerEntry;
  baselineTasks: ReadonlyArray<BufferBaselineTask>;
}>;

/** 確定の取り消しの結果。計画と台帳は、1つのトランザクションで保存する */
export type CanceledBufferPlan = Readonly<{
  plan: BufferPlan;
  entry: BufferLedgerEntry;
}>;

type BufferPlanArgs = {
  id?: number;
  wbsId: number;
  items: ReadonlyArray<BufferItem>;
  confirmation: BufferPlanConfirmation | null;
  version: number;
};

/**
 * バッファ計画（集約ルート。WBS に1件）
 * @description
 * 計画中は明細を自由に編集でき、確保量は今のタスクから計算する。
 * 確定すると確保量・当初BAC・換算単価を固定し、以後の変化は台帳で追う（docs/specs/15-buffer.md 6章）。
 */
export class BufferPlan {
  public readonly id?: number;
  public readonly wbsId: number;
  public readonly items: ReadonlyArray<BufferItem>;
  public readonly confirmation: BufferPlanConfirmation | null;
  /** 読み込んだ時点の版。保存時に照合し、同時に変更された計画を上書きしない */
  public readonly version: number;

  private constructor(args: BufferPlanArgs) {
    this.id = args.id;
    this.wbsId = args.wbsId;
    this.items = args.items;
    this.confirmation = args.confirmation;
    this.version = args.version;
  }

  /** 明細のない新しい計画 */
  static create(wbsId: number): BufferPlan {
    return new BufferPlan({ wbsId, items: [], confirmation: null, version: 0 });
  }

  static createFromDb(args: BufferPlanArgs & { id: number }): BufferPlan {
    return new BufferPlan(args);
  }

  get status(): BufferPlanStatus {
    return this.confirmation === null ? 'PLANNING' : 'CONFIRMED';
  }

  /** 明細の確保量の合計（工数）。計画中は渡されたタスクから計算し、確定後は固定した値を使う */
  calculateSecuredHours(tasks: ReadonlyArray<BufferTargetTask>): number {
    return roundHours(this.items.reduce((sum, item) => sum + item.calculateSecuredHours(tasks), 0));
  }

  /** 明細の追加・編集・削除は計画中だけできる */
  assertItemsEditable(): void {
    if (this.status === 'CONFIRMED') {
      throw new BufferRuleError('バッファ計画は確定済みのため、明細を変更できません');
    }
  }

  confirm(input: ConfirmBufferPlanInput): ConfirmedBufferPlan {
    if (this.status === 'CONFIRMED') {
      throw new BufferRuleError('バッファ計画はすでに確定しています');
    }
    if (this.items.length === 0) {
      throw new BufferRuleError('バッファの明細がないため、確定できません');
    }
    const initialBacHours = roundHours(input.tasks.reduce((sum, task) => sum + task.baseManHours, 0));
    if (initialBacHours <= 0) {
      throw new BufferRuleError('タスクの基準工数の合計が 0h のため、確定できません');
    }
    const securedHours = this.calculateSecuredHours(input.tasks);
    if (securedHours <= 0) {
      throw new BufferRuleError('確保量が 0h のため、確定できません');
    }

    const confirmation: BufferPlanConfirmation = {
      initialBacHours,
      initialBacAmount: roundAmount(input.tasks.reduce((sum, task) => sum + task.baseManHours * task.costPerHour, 0)),
      hourlyRate: input.hourlyRate,
      rateMethod: input.rateMethod,
    };
    return {
      plan: new BufferPlan({ ...this, items: this.items.map((item) => item.fix(input.tasks)), confirmation }),
      confirmation,
      entry: {
        type: 'CONFIRM',
        entryDate: input.confirmedOn,
        hours: securedHours,
        amount: roundAmount(securedHours * input.hourlyRate),
        reason: null,
        decidedBy: input.confirmedBy,
      },
      baselineTasks: input.tasks,
    };
  }

  /** 確定を取り消す。入力ミスの訂正用なので、台帳に操作が1件でもあれば認めない */
  cancelConfirmation(ledger: BufferLedger, input: CancelBufferConfirmationInput): CanceledBufferPlan {
    const totals = ledger.totals;
    if (this.status !== 'CONFIRMED' || totals === null) {
      throw new BufferRuleError('バッファ計画は確定していません');
    }
    if (ledger.hasOperations) {
      throw new BufferRuleError('確定後にバッファの操作が記録されているため、確定を取り消せません');
    }
    const reason = input.reason.trim();
    if (reason === '') {
      throw new BufferRuleError('取り消しの理由を入力してください');
    }

    return {
      plan: new BufferPlan({
        ...this,
        items: this.items.map((item) => item.unfix()),
        confirmation: null,
      }),
      entry: {
        type: 'CONFIRM_CANCEL',
        entryDate: input.canceledOn,
        hours: totals.hours.secured,
        amount: totals.amount.secured,
        reason,
        decidedBy: input.canceledBy,
      },
    };
  }
}
