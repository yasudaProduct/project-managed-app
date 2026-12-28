import { removeFloatError, roundHours } from '@/domains/buffer/buffer-rounding';
import { PLAN_CHANGE_CATEGORY_LABELS, type PlanChangeCategory, type PlanChangeSource } from '@/types/plan-change';
import type { PlanChangeItem } from './plan-change-item';
import { PlanChangeRuleError } from './plan-change-rule-error';

/** スコープ変更の承認の情報 */
export type ScopeChangeApproval = Readonly<{
  /** 有償なら true、無償なら false */
  isPaid: boolean;
  approver: string;
  /** 日付のみ（UTC 0時） */
  approvedOn: Date;
}>;

type PlanChangeProps = Readonly<{
  wbsId: number;
  /** どの確定に対する変更か（台帳の確定の記録のID）。確定し直した後は、前の確定に対する変更を数えない */
  confirmationEntryId: number;
  /** 登録日。日付のみ（UTC 0時） */
  changedOn: Date;
  category: PlanChangeCategory;
  /** スコープ変更以外では null */
  approval: ScopeChangeApproval | null;
  description: string;
  source: PlanChangeSource;
  /** 登録者（ユーザーID） */
  registeredBy: string;
  items: ReadonlyArray<PlanChangeItem>;
}>;

export type CreatePlanChangeInput = PlanChangeProps;

/**
 * 計画変更の記録（集約ルート。docs/specs/15-buffer.md 8章）
 * バッファ計画の確定後に行った、タスクの追加・削除・基準の変更を理由と一緒に残す。追記のみで、後から変えない。
 */
export class PlanChange {
  public readonly id?: number;
  public readonly wbsId: number;
  public readonly confirmationEntryId: number;
  public readonly changedOn: Date;
  public readonly category: PlanChangeCategory;
  public readonly approval: ScopeChangeApproval | null;
  public readonly description: string;
  public readonly source: PlanChangeSource;
  public readonly registeredBy: string;
  public readonly items: ReadonlyArray<PlanChangeItem>;

  private constructor(props: PlanChangeProps & { id?: number }) {
    this.id = props.id;
    this.wbsId = props.wbsId;
    this.confirmationEntryId = props.confirmationEntryId;
    this.changedOn = props.changedOn;
    this.category = props.category;
    this.approval = props.approval;
    this.description = props.description;
    this.source = props.source;
    this.registeredBy = props.registeredBy;
    this.items = props.items;
  }

  /** 新しい記録を作る。区分ごとのルールに反していれば PlanChangeRuleError */
  static create(input: CreatePlanChangeInput): PlanChange {
    const description = input.description.trim();
    if (description === '') throw new PlanChangeRuleError('説明を入力してください');
    assertItems(input.items);

    const change = new PlanChange({
      ...input,
      description,
      approval: input.category === 'SCOPE_CHANGE' ? resolveApproval(input.approval, input.changedOn) : null,
    });
    if (input.category === 'REPLAN') change.assertNoHoursChange();
    if (input.category === 'CORRECTION' && input.items.some((item) => item.type === 'ADD')) {
      throw new PlanChangeRuleError(`${PLAN_CHANGE_CATEGORY_LABELS.CORRECTION}では、タスクを追加できません`);
    }
    return change;
  }

  static createFromDb(props: PlanChangeProps & { id: number }): PlanChange {
    return new PlanChange(props);
  }

  /** 工数の増減の合計。BAC の内訳で合計するため、0.01h には丸めない */
  get deltaHours(): number {
    return removeFloatError(this.items.reduce((sum, item) => sum + item.deltaHours, 0));
  }

  private assertNoHoursChange(): void {
    const total = roundHours(this.deltaHours);
    if (total === 0) return;
    throw new PlanChangeRuleError(
      `${PLAN_CHANGE_CATEGORY_LABELS.REPLAN}は、工数の増減の合計が0hのときだけ登録できます（現在 ${total > 0 ? '+' : ''}${total}h）`
    );
  }
}

function assertItems(items: ReadonlyArray<PlanChangeItem>): void {
  if (items.length === 0) throw new PlanChangeRuleError('変更するタスクがありません');
  const taskNos = new Set<string>();
  for (const { taskNo } of items) {
    if (taskNos.has(taskNo)) throw new PlanChangeRuleError(`同じタスクの変更が重複しています（${taskNo}）`);
    taskNos.add(taskNo);
  }
}

function resolveApproval(approval: ScopeChangeApproval | null, changedOn: Date): ScopeChangeApproval {
  const approver = approval?.approver.trim() ?? '';
  if (approval === null || approver === '' || Number.isNaN(approval.approvedOn.getTime())) {
    throw new PlanChangeRuleError(
      `${PLAN_CHANGE_CATEGORY_LABELS.SCOPE_CHANGE}では、有償か無償か・承認者・承認日を入力してください`
    );
  }
  if (approval.approvedOn.getTime() > changedOn.getTime()) {
    throw new PlanChangeRuleError('承認日は、登録日以前の日付にしてください');
  }
  return { ...approval, approver };
}
