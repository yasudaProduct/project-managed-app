import type {
  BufferDrawdownCause,
  BufferDrawnTaskHandling,
  BufferLedgerEntryType,
  BufferReleaseDestination,
} from '@/types/buffer';
import { roundAmount, roundHours } from './buffer-rounding';

/** どの種類の記録にもある項目。hours / amount は種類によらず正の値で持ち、増減の向きは種類で決める */
type EntryCommon = Readonly<{
  id?: number;
  /** 日付のみ（UTC 0時） */
  entryDate: Date;
  hours: number;
  amount: number;
  /** 判断者（ユーザーID） */
  decidedBy: string;
}>;

/** 確定 */
export type BufferConfirmEntry = EntryCommon & Readonly<{ type: 'CONFIRM'; reason: null }>;

/** 確定の取り消し */
export type BufferConfirmCancelEntry = EntryCommon & Readonly<{ type: 'CONFIRM_CANCEL'; reason: string }>;

/** 追加 */
export type BufferAdditionEntry = EntryCommon &
  Readonly<{
    type: 'ADDITION';
    reason: string;
    /** 追加した明細。保存するまで null */
    itemId: number | null;
    approver: string;
    /** 日付のみ（UTC 0時） */
    approvedOn: Date;
  }>;

/** 取り崩し */
export type BufferDrawdownEntry = EntryCommon &
  Readonly<{
    type: 'DRAWDOWN';
    reason: string;
    cause: BufferDrawdownCause;
    /** 発生したリスクの明細。計画漏れでは null */
    itemId: number | null;
    /** 作ったタスク。削除した後も記録を読めるように、参照ではなく値で持つ。taskId は保存するまで null */
    task: Readonly<{ taskId: number | null; taskNo: string; name: string }>;
  }>;

/** 取り崩しの取り消し */
export type BufferDrawdownCancelEntry = EntryCommon &
  Readonly<{
    type: 'DRAWDOWN_CANCEL';
    reason: string;
    /** 取り消した取り崩しの記録 */
    canceledEntryId: number;
    taskHandling: BufferDrawnTaskHandling;
  }>;

/** 解放 */
export type BufferReleaseEntry = EntryCommon &
  Readonly<{ type: 'RELEASE'; reason: string; itemId: number; destination: BufferReleaseDestination }>;

/** 台帳の記録1件 */
export type BufferLedgerEntry =
  | BufferConfirmEntry
  | BufferConfirmCancelEntry
  | BufferAdditionEntry
  | BufferDrawdownEntry
  | BufferDrawdownCancelEntry
  | BufferReleaseEntry;

/** 台帳から求める量（工数または金額） */
export type BufferTotals = Readonly<{
  /** 確保量 = 当初確保量 ＋ 追加累計 */
  secured: number;
  /** 取り崩し累計（取り消した分を除く） */
  drawn: number;
  /** 解放累計 */
  released: number;
}>;

/**
 * バッファの台帳（docs/specs/15-buffer.md 15章）
 * 追記のみで、量は保存せずに記録の合計で求める。取り消しは逆向きの記録として足す。
 */
export class BufferLedger {
  /** @param entries 記録した順に並んだ台帳 */
  constructor(public readonly entries: ReadonlyArray<BufferLedgerEntry>) {}

  /** 確定中の量。未確定（確定の取り消し後を含む）なら null */
  get totals(): { hours: BufferTotals; amount: BufferTotals } | null {
    const entries = this.entriesSinceConfirmation;
    if (entries.length === 0) return null;
    return {
      hours: sumTotals(entries, (entry) => entry.hours, roundHours),
      amount: sumTotals(entries, (entry) => entry.amount, roundAmount),
    };
  }

  /** 最後の確定より後に、バッファの操作（追加・取り崩し・解放など）が1件でもあるか */
  get hasOperations(): boolean {
    return this.entriesSinceConfirmation.length > 1;
  }

  /** 有効な確定の記録。未確定（確定の取り消し後を含む）なら null */
  get confirmationEntry(): BufferLedgerEntry | null {
    return this.entriesSinceConfirmation[0] ?? null;
  }

  /** 取り消されていない取り崩し。紐付くタスクは、削除も基準の変更もさせない */
  get activeDrawdowns(): ReadonlyArray<BufferDrawdownEntry> {
    const canceledIds = new Set(
      this.entries.flatMap((entry) => (entry.type === 'DRAWDOWN_CANCEL' ? entry.canceledEntryId : []))
    );
    return this.entriesSinceConfirmation.flatMap((entry) =>
      entry.type === 'DRAWDOWN' && !canceledIds.has(entry.id ?? -1) ? entry : []
    );
  }

  /** 取り消されていない取り崩しで作ったタスクか */
  isDrawnTask(taskId: number | undefined): boolean {
    return taskId !== undefined && this.activeDrawdowns.some(({ task }) => task.taskId === taskId);
  }

  /** 解放の記録 */
  get releases(): ReadonlyArray<BufferReleaseEntry> {
    return this.entriesSinceConfirmation.flatMap((entry) => (entry.type === 'RELEASE' ? entry : []));
  }

  /** 明細ごとの、解放した工数の合計 */
  releasedHoursOf(itemId: number): number {
    return roundHours(
      this.releases.reduce((sum, entry) => (entry.itemId === itemId ? sum + entry.hours : sum), 0)
    );
  }

  /**
   * ある日付（日付のみ、UTC 0時）時点の台帳。その日の記録を含む。
   * フィーバーチャートの軌跡に使うため、有効な確定より前の日付は未確定とみなす
   */
  asOf(date: Date): BufferLedger {
    return new BufferLedger(
      this.entriesSinceConfirmation.filter((entry) => entry.entryDate.getTime() <= date.getTime())
    );
  }

  /** 有効な確定と、それ以降の記録。未確定なら空 */
  private get entriesSinceConfirmation(): ReadonlyArray<BufferLedgerEntry> {
    const types = this.entries.map((entry) => entry.type);
    const confirmedAt = types.lastIndexOf('CONFIRM');
    if (confirmedAt === -1 || types.lastIndexOf('CONFIRM_CANCEL') > confirmedAt) return [];
    return this.entries.slice(confirmedAt);
  }
}

/** 取り崩しで作ったタスクの、削除と基準の変更を断る理由（docs/specs/15-buffer.md 7.4） */
export function describeDrawnTaskProtection(taskNo: string): string {
  return `バッファの取り崩しで作ったタスクは、削除も基準の変更もできません。変えるときは、先に取り崩しを取り消してください（${taskNo}）`;
}

/** 未使用の枠 = 確保量 − 取り崩し累計 − 解放累計 */
export function calculateUnused({ secured, drawn, released }: BufferTotals): number {
  return roundHours(secured - drawn - released);
}

function sumTotals(
  entries: ReadonlyArray<BufferLedgerEntry>,
  valueOf: (entry: BufferLedgerEntry) => number,
  round: (value: number) => number
): BufferTotals {
  const sumOf = (type: BufferLedgerEntryType) =>
    entries.filter((entry) => entry.type === type).reduce((sum, entry) => sum + valueOf(entry), 0);
  return {
    secured: round(sumOf('CONFIRM') + sumOf('ADDITION')),
    drawn: round(sumOf('DRAWDOWN') - sumOf('DRAWDOWN_CANCEL')),
    released: round(sumOf('RELEASE')),
  };
}
