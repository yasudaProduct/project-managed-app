import type { BufferItemOrigin, BufferProbabilityLevel, BufferRiskStatus } from '@/types/buffer';
import { roundHours } from './buffer-rounding';
import { BufferRuleError, requireText } from './buffer-rule-error';

/** 比率の対象になるタスク */
export type BufferTargetTask = Readonly<{
  phaseId: number | null;
  /** 基準工数 */
  baseManHours: number;
}>;

type CommonArgs = {
  id?: number;
  /** 内容 */
  title: string;
  /** 確定時（追加した明細は追加したとき）に固定した確保量。計画中は null */
  securedHours?: number | null;
  /** 出どころ。省略すると「当初」 */
  origin?: BufferItemOrigin;
};

export type RiskBufferItemArgs = CommonArgs & {
  /** リスクの記述（原因 → 事象 → 影響） */
  riskDescription: string;
  impactHours: number;
  impactBreakdown: string;
  probabilityLevel: BufferProbabilityLevel;
  /** 登録したときの発生確率(%)。システムの設定が後で変わっても、この値で計算する */
  probabilityPct: number;
  probabilityReason: string;
  /** 不要になる条件 */
  releaseCondition: string;
  /** 状態。省略すると「未発生」 */
  status?: BufferRiskStatus;
  /** 現在の発生確率。省略すると、登録したときと同じ */
  currentProbabilityLevel?: BufferProbabilityLevel;
  currentProbabilityPct?: number;
};

/** 見直しで変えられる値（確定後のリスクの明細） */
export type RiskReview = Readonly<{
  status: BufferRiskStatus;
  probabilityLevel: BufferProbabilityLevel;
  probabilityPct: number;
}>;

export type RatioBufferItemArgs = CommonArgs & {
  /** 対象の工程。null は WBS 全体 */
  phaseId: number | null;
  ratioPct: number;
  ratioReason: string;
  /** 不要になる条件（任意） */
  releaseCondition?: string | null;
  /** 確定時（追加した明細は追加したとき）に固定した対象工数。計画中は null */
  targetHours?: number | null;
  /** 対象のスコープ変更（計画変更の記録のID）。指定すると、その変更で増えた範囲だけを対象にする */
  scopeChangeId?: number | null;
};

/** リスクの明細：確保量 = 発生確率 × 影響工数 */
export class RiskBufferItem {
  public readonly type = 'RISK' as const;
  public readonly id?: number;
  public readonly title: string;
  public readonly riskDescription: string;
  public readonly impactHours: number;
  public readonly impactBreakdown: string;
  public readonly probabilityLevel: BufferProbabilityLevel;
  public readonly probabilityPct: number;
  public readonly probabilityReason: string;
  public readonly releaseCondition: string;
  public readonly securedHours: number | null;
  public readonly origin: BufferItemOrigin;
  public readonly status: BufferRiskStatus;
  public readonly currentProbabilityLevel: BufferProbabilityLevel;
  public readonly currentProbabilityPct: number;

  private constructor(args: RiskBufferItemArgs) {
    this.id = args.id;
    this.title = requireText(args.title, '内容');
    this.riskDescription = requireText(args.riskDescription, 'リスクの記述');
    if (!Number.isFinite(args.impactHours) || args.impactHours <= 0) {
      throw new BufferRuleError('影響工数は0より大きい数値で入力してください');
    }
    this.impactHours = args.impactHours;
    this.impactBreakdown = requireText(args.impactBreakdown, '影響工数の内訳');
    this.probabilityLevel = args.probabilityLevel;
    this.probabilityPct = requireProbabilityPct(args.probabilityPct);
    this.probabilityReason = requireText(args.probabilityReason, '発生確率の根拠');
    this.releaseCondition = requireText(args.releaseCondition, '不要になる条件');
    this.securedHours = args.securedHours ?? null;
    this.origin = args.origin ?? 'INITIAL';
    this.status = args.status ?? 'OPEN';
    this.currentProbabilityLevel = args.currentProbabilityLevel ?? args.probabilityLevel;
    this.currentProbabilityPct = requireProbabilityPct(args.currentProbabilityPct ?? args.probabilityPct);
  }

  static create(args: RiskBufferItemArgs): RiskBufferItem {
    return new RiskBufferItem(args);
  }

  /** 確保量。確定後は固定した値を返す（引数は比率の明細と呼び方をそろえるためで、リスクでは使わない） */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  calculateSecuredHours(_tasks: ReadonlyArray<BufferTargetTask>): number {
    return this.securedHours ?? roundHours((this.impactHours * this.probabilityPct) / 100);
  }

  /** 確定時に確保量を固定する */
  fix(tasks: ReadonlyArray<BufferTargetTask>): RiskBufferItem {
    return new RiskBufferItem({ ...this, securedHours: this.calculateSecuredHours(tasks) });
  }

  /** 確定の取り消しで固定を解く。計画中は登録時の値を編集するので、見直した値も元に戻す */
  unfix(): RiskBufferItem {
    return new RiskBufferItem({
      ...this,
      securedHours: null,
      status: undefined,
      currentProbabilityLevel: undefined,
      currentProbabilityPct: undefined,
    });
  }

  /** 確定後の「追加」で加える明細にする */
  asAddition(): RiskBufferItem {
    return new RiskBufferItem({ ...this, origin: 'ADDITION' });
  }

  /** 見直し。登録時の発生確率と確保量は変えない */
  review({ status, probabilityLevel, probabilityPct }: RiskReview): RiskBufferItem {
    return new RiskBufferItem({
      ...this,
      status,
      currentProbabilityLevel: probabilityLevel,
      currentProbabilityPct: probabilityPct,
    });
  }

  /** 取り崩しの理由になったリスクを「発生」にする */
  occur(): RiskBufferItem {
    return new RiskBufferItem({ ...this, status: 'OCCURRED' });
  }
}

/** 比率の明細：確保量 = 対象（WBS全体／工程／スコープ変更で増えた範囲）の基準工数 × 比率 */
export class RatioBufferItem {
  public readonly type = 'RATIO' as const;
  public readonly id?: number;
  public readonly title: string;
  public readonly phaseId: number | null;
  public readonly ratioPct: number;
  public readonly ratioReason: string;
  public readonly releaseCondition: string | null;
  public readonly targetHours: number | null;
  public readonly securedHours: number | null;
  public readonly origin: BufferItemOrigin;
  public readonly scopeChangeId: number | null;

  private constructor(args: RatioBufferItemArgs) {
    this.id = args.id;
    this.title = requireText(args.title, '内容');
    this.phaseId = args.phaseId;
    if (!Number.isFinite(args.ratioPct) || args.ratioPct <= 0 || args.ratioPct > 100) {
      throw new BufferRuleError('比率は0より大きく100以下の数値で入力してください');
    }
    this.ratioPct = args.ratioPct;
    this.ratioReason = requireText(args.ratioReason, '比率の理由');
    this.releaseCondition = args.releaseCondition?.trim() || null;
    this.targetHours = args.targetHours ?? null;
    this.securedHours = args.securedHours ?? null;
    this.origin = args.origin ?? 'INITIAL';
    this.scopeChangeId = args.scopeChangeId ?? null;
  }

  static create(args: RatioBufferItemArgs): RatioBufferItem {
    return new RatioBufferItem(args);
  }

  /**
   * スコープ変更で増えた範囲を対象にした明細（docs/specs/15-buffer.md 7.3）。
   * WBS全体を対象にすると当初の範囲の分まで二重に確保するため、対象工数を増えた分だけにする。
   */
  static createForScopeChange(
    args: Omit<RatioBufferItemArgs, 'phaseId' | 'scopeChangeId' | 'targetHours'>,
    change: Readonly<{ id: number; deltaHours: number }>
  ): RatioBufferItem {
    const targetHours = roundHours(change.deltaHours);
    if (targetHours <= 0) throw new BufferRuleError('工数が増えていないスコープ変更は、比率の対象にできません');
    return new RatioBufferItem({ ...args, phaseId: null, scopeChangeId: change.id, targetHours });
  }

  /** 対象工数。確定後は固定した値を返す */
  calculateTargetHours(tasks: ReadonlyArray<BufferTargetTask>): number {
    if (this.targetHours !== null) return this.targetHours;
    const targets = this.phaseId === null ? tasks : tasks.filter((task) => task.phaseId === this.phaseId);
    return roundHours(targets.reduce((sum, task) => sum + task.baseManHours, 0));
  }

  /** 確保量。確定後は固定した値を返す */
  calculateSecuredHours(tasks: ReadonlyArray<BufferTargetTask>): number {
    return this.securedHours ?? roundHours((this.calculateTargetHours(tasks) * this.ratioPct) / 100);
  }

  /** 確定時に対象工数と確保量を固定する */
  fix(tasks: ReadonlyArray<BufferTargetTask>): RatioBufferItem {
    return new RatioBufferItem({
      ...this,
      targetHours: this.calculateTargetHours(tasks),
      securedHours: this.calculateSecuredHours(tasks),
    });
  }

  /** 確定の取り消しで固定を解く */
  unfix(): RatioBufferItem {
    return new RatioBufferItem({ ...this, targetHours: null, securedHours: null });
  }

  /** 確定後の「追加」で加える明細にする */
  asAddition(): RatioBufferItem {
    return new RatioBufferItem({ ...this, origin: 'ADDITION' });
  }
}

/** バッファの明細（docs/specs/15-buffer.md 5章） */
export type BufferItem = RiskBufferItem | RatioBufferItem;

function requireProbabilityPct(pct: number): number {
  if (!Number.isInteger(pct) || pct < 1 || pct > 100) {
    throw new BufferRuleError('発生確率は1〜100%の整数で指定してください');
  }
  return pct;
}
