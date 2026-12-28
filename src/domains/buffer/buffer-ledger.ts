import type { BufferLedgerEntryType } from '@/types/buffer';
import { roundAmount, roundHours } from './buffer-rounding';

/** 台帳の記録1件。hours / amount は種類によらず正の値で持ち、増減の向きは種類で決める */
export type BufferLedgerEntry = Readonly<{
  id?: number;
  type: BufferLedgerEntryType;
  /** 日付のみ（UTC 0時） */
  entryDate: Date;
  hours: number;
  amount: number;
  reason: string | null;
  /** 判断者（ユーザーID） */
  decidedBy: string;
}>;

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

  /** 有効な確定と、それ以降の記録。未確定なら空 */
  private get entriesSinceConfirmation(): ReadonlyArray<BufferLedgerEntry> {
    const types = this.entries.map((entry) => entry.type);
    const confirmedAt = types.lastIndexOf('CONFIRM');
    if (confirmedAt === -1 || types.lastIndexOf('CONFIRM_CANCEL') > confirmedAt) return [];
    return this.entries.slice(confirmedAt);
  }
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
