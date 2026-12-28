import type { BufferDrawnTaskHandling, BufferPlanStatus } from '@/types/buffer';
import type { EvmBufferCostMethod } from '@/types/evm-buffer-cost-method';
import { judgeDrawdown } from './buffer-consumption';
import type { BufferItem, BufferTargetTask, RiskBufferItem, RiskReview } from './buffer-item';
import {
  calculateUnused,
  type BufferAdditionEntry,
  type BufferConfirmCancelEntry,
  type BufferConfirmEntry,
  type BufferDrawdownCancelEntry,
  type BufferDrawdownEntry,
  type BufferLedger,
  type BufferReleaseEntry,
} from './buffer-ledger';
import { roundAmount, roundHours } from './buffer-rounding';
import { BufferRuleError, requireText } from './buffer-rule-error';

const NOT_CONFIRMED = 'バッファ計画が確定していないため、この操作はできません';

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
  entry: BufferConfirmEntry;
  baselineTasks: ReadonlyArray<BufferBaselineTask>;
}>;

/** 確定の取り消しの結果。計画と台帳は、1つのトランザクションで保存する */
export type CanceledBufferPlan = Readonly<{
  plan: BufferPlan;
  entry: BufferConfirmCancelEntry;
}>;

export type AddBufferInput = Readonly<{
  /** 根拠つきの新しい明細 */
  item: BufferItem;
  /** 今の全タスク（比率の対象工数を固定するために使う） */
  tasks: ReadonlyArray<BufferTargetTask>;
  reason: string;
  approver: string;
  /** 日付のみ（UTC 0時）。以下の日付も同じ */
  approvedOn: Date;
  addedOn: Date;
  addedBy: string;
}>;

export type DrawDownInput = Readonly<{
  /** 取り崩す工数。作るタスクの基準工数になる */
  hours: number;
  cause: Readonly<{ type: 'RISK_OCCURRENCE'; itemId: number }> | Readonly<{ type: 'OMISSION' }>;
  reason: string;
  /** 作るタスク */
  task: Readonly<{ taskNo: string; name: string; costPerHour: number }>;
  /** 現在の超過（工数） */
  overrunHours: number;
  /** バッファ残を超えることを確認したか */
  acceptsShortage: boolean;
  drawnOn: Date;
  drawnBy: string;
}>;

export type CancelDrawdownInput = Readonly<{
  /** 取り消す取り崩しの記録 */
  drawdownEntryId: number;
  taskHandling: BufferDrawnTaskHandling;
  reason: string;
  canceledOn: Date;
  canceledBy: string;
}>;

export type ReleaseBufferInput = Readonly<{
  itemId: number;
  hours: number;
  reason: string;
  releasedOn: Date;
  releasedBy: string;
}>;

/** 追加の結果。明細と台帳は、1つのトランザクションで保存する（以下の操作も同じ） */
export type AddedBuffer = Readonly<{ plan: BufferPlan; item: BufferItem; entry: BufferAdditionEntry }>;

/** 取り崩しの結果。作るタスクも一緒に保存する */
export type DrawnBuffer = Readonly<{
  plan: BufferPlan;
  entry: BufferDrawdownEntry;
  /** 「発生」にしたリスクの明細。理由が計画漏れなら null */
  occurredRisk: RiskBufferItem | null;
}>;

/** 取り崩しの取り消しの結果。作ったタスクの削除か、計画変更の記録も一緒に保存する */
export type CanceledDrawdown = Readonly<{
  plan: BufferPlan;
  entry: BufferDrawdownCancelEntry;
  /** 取り消した取り崩し */
  drawdown: BufferDrawdownEntry;
}>;

export type ReleasedBuffer = Readonly<{ plan: BufferPlan; entry: BufferReleaseEntry }>;

/** 見直しの結果。台帳の操作ではないので、記録は残さない */
export type ReviewedRisk = Readonly<{ plan: BufferPlan; item: RiskBufferItem }>;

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
    const reason = requireText(input.reason, '取り消しの理由');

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

  /** 追加：決裁変更を経て、確保量を増やす。根拠つきの新しい明細として登録する */
  addBuffer(input: AddBufferInput): AddedBuffer {
    const { hourlyRate } = this.requireConfirmation();
    const reason = requireText(input.reason, '追加の理由');
    const approver = requireText(input.approver, '承認者');
    if (Number.isNaN(input.approvedOn.getTime())) throw new BufferRuleError('承認日を入力してください');
    if (input.approvedOn.getTime() > input.addedOn.getTime()) {
      throw new BufferRuleError('承認日は、登録日以前の日付にしてください');
    }
    const item = input.item.asAddition().fix(input.tasks);
    const hours = item.calculateSecuredHours(input.tasks);
    if (hours <= 0) throw new BufferRuleError('確保量が 0h のため、追加できません');

    return {
      plan: this,
      item,
      entry: {
        type: 'ADDITION',
        entryDate: input.addedOn,
        hours,
        amount: roundAmount(hours * hourlyRate),
        reason,
        decidedBy: input.addedBy,
        itemId: null,
        approver,
        approvedOn: input.approvedOn,
      },
    };
  }

  /**
   * 取り崩し：バッファから工数を移して、新しいタスクを作る。
   * すでに起きた超過の穴埋めには使わせないため、既存のタスクには取り崩せない。
   */
  drawDown(ledger: BufferLedger, input: DrawDownInput): DrawnBuffer {
    const unused = this.requireUnused(ledger);
    const reason = requireText(input.reason, '取り崩しの説明');
    const taskName = requireText(input.task.name, 'タスク名');
    const hours = requireHours(input.hours);
    const remaining = roundHours(unused - input.overrunHours);
    const judgement = judgeDrawdown(hours, { unused, remaining });
    if (judgement === 'OVER_UNUSED') {
      throw new BufferRuleError(
        `未使用の枠（${unused}h）を超えるため、取り崩せません。先に「追加」で確保量を増やしてください`
      );
    }
    if (judgement === 'OVER_REMAINING' && !input.acceptsShortage) {
      throw new BufferRuleError(
        `バッファ残（${remaining}h）を超えています。上位者へのエスカレーションを検討し、確認のうえで登録してください`
      );
    }
    const occurredRisk = input.cause.type === 'RISK_OCCURRENCE' ? this.findRisk(input.cause.itemId)?.occur() : null;
    if (occurredRisk === undefined) throw new BufferRuleError('発生したリスクの明細を選んでください');

    return {
      plan: occurredRisk ? this.replaceItem(occurredRisk) : this,
      occurredRisk,
      entry: {
        type: 'DRAWDOWN',
        entryDate: input.drawnOn,
        hours,
        amount: roundAmount(hours * input.task.costPerHour),
        reason,
        decidedBy: input.drawnBy,
        cause: input.cause.type,
        itemId: occurredRisk?.id ?? null,
        task: { taskId: null, taskNo: input.task.taskNo, name: taskName },
      },
    };
  }

  /** 取り崩しの取り消し：元の記録を消さず、逆向きの記録を足す。リスクの状態は自動では戻さない */
  cancelDrawdown(ledger: BufferLedger, input: CancelDrawdownInput): CanceledDrawdown {
    this.requireConfirmation();
    const reason = requireText(input.reason, '取り消しの理由');
    const drawdown = ledger.activeDrawdowns.find((entry) => entry.id === input.drawdownEntryId);
    if (!drawdown) {
      throw new BufferRuleError('取り消す取り崩しが見つかりません。すでに取り消されている可能性があります');
    }
    return {
      plan: this,
      drawdown,
      entry: {
        type: 'DRAWDOWN_CANCEL',
        entryDate: input.canceledOn,
        hours: drawdown.hours,
        amount: drawdown.amount,
        reason,
        decidedBy: input.canceledBy,
        canceledEntryId: input.drawdownEntryId,
        taskHandling: input.taskHandling,
      },
    };
  }

  /** 解放：見直しの結果、不要になった分を明細単位で落とす */
  release(ledger: BufferLedger, input: ReleaseBufferInput): ReleasedBuffer {
    const { hourlyRate } = this.requireConfirmation();
    const unused = this.requireUnused(ledger);
    const reason = requireText(input.reason, '解放の理由');
    const hours = requireHours(input.hours);
    const item = this.items.find((candidate) => candidate.id === input.itemId);
    if (!item) throw new BufferRuleError('明細が見つかりません');
    const unreleased = calculateUnreleasedHours(item, ledger);
    if (hours > unreleased) throw new BufferRuleError(`この明細で解放できるのは、残り ${unreleased}h までです`);
    if (hours > unused) throw new BufferRuleError(`未使用の枠（${unused}h）を超えて解放できません`);

    return {
      plan: this,
      entry: {
        type: 'RELEASE',
        entryDate: input.releasedOn,
        hours,
        amount: roundAmount(hours * hourlyRate),
        reason,
        decidedBy: input.releasedBy,
        itemId: input.itemId,
        destination: 'PROFIT_FORECAST',
      },
    };
  }

  /** 明細ごとの、解放できる工数の上限（その明細のまだ解放していない分までで、かつ未使用の枠まで） */
  releasableHoursOf(ledger: BufferLedger, itemId: number): number {
    const unused = this.requireUnused(ledger);
    const item = this.items.find((candidate) => candidate.id === itemId);
    return item ? Math.min(calculateUnreleasedHours(item, ledger), unused) : 0;
  }

  /** 見直し：リスクの明細の状態と、現在の発生確率を更新する。確保量は変わらない */
  reviewRisk(itemId: number, review: RiskReview): ReviewedRisk {
    this.requireConfirmation();
    const item = this.findRisk(itemId)?.review(review);
    if (!item) throw new BufferRuleError('見直すリスクの明細が見つかりません');
    return { plan: this.replaceItem(item), item };
  }

  /** スコープ変更で増えた範囲を対象に、バッファを追加したか */
  hasBufferForScopeChange(scopeChangeId: number | undefined): boolean {
    return this.items.some(
      (item) => item.type === 'RATIO' && item.scopeChangeId === scopeChangeId
    );
  }

  private requireConfirmation(): BufferPlanConfirmation {
    if (this.confirmation === null) throw new BufferRuleError(NOT_CONFIRMED);
    return this.confirmation;
  }

  /** 未使用の枠。計画か台帳のどちらかが未確定なら操作させない（読み込みの間に確定が取り消された場合を含む） */
  private requireUnused(ledger: BufferLedger): number {
    this.requireConfirmation();
    if (ledger.totals === null) throw new BufferRuleError(NOT_CONFIRMED);
    return calculateUnused(ledger.totals.hours);
  }

  private findRisk(itemId: number): RiskBufferItem | undefined {
    return this.items.find((item): item is RiskBufferItem => item.type === 'RISK' && item.id === itemId);
  }

  private replaceItem(item: BufferItem): BufferPlan {
    return new BufferPlan({ ...this, items: this.items.map((current) => (current.id === item.id ? item : current)) });
  }
}

/** 明細の確保量のうち、まだ解放していない分 */
function calculateUnreleasedHours(item: BufferItem, ledger: BufferLedger): number {
  return roundHours((item.securedHours ?? 0) - ledger.releasedHoursOf(item.id ?? -1));
}

function requireHours(value: number): number {
  const hours = roundHours(value);
  if (!Number.isFinite(hours) || hours <= 0) throw new BufferRuleError('工数は0より大きい数値で入力してください');
  return hours;
}
