import { ledgerEntry } from '@/__tests__/helpers/buffer-ledger-helper';
import { BufferLedger, type BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';

/** バッファの台帳（docs/specs/15-buffer.md 7章・15章） */
describe('BufferLedger', () => {
  const entry = (type: BufferLedgerEntry['type'], hours: number, amount = hours * 6000): BufferLedgerEntry =>
    ledgerEntry(type, { hours, amount });

  it('記録がなければ、確定していないので集計はない', () => {
    const ledger = new BufferLedger([]);

    expect(ledger.totals).toBeNull();
    expect(ledger.hasOperations).toBe(false);
  });

  it('確定した確保量に追加を足し、取り崩しと解放を別に数える', () => {
    const ledger = new BufferLedger([
      entry('CONFIRM', 150),
      entry('ADDITION', 20),
      entry('DRAWDOWN', 80, 560000), // 単価の高い担当者のタスクに取り崩した
      entry('RELEASE', 15),
    ]);

    expect(ledger.totals).toEqual({
      hours: { secured: 170, drawn: 80, released: 15 },
      amount: { secured: 1020000, drawn: 560000, released: 90000 },
    });
  });

  it('取り崩しの取り消しは、取り崩し累計から差し引く', () => {
    const ledger = new BufferLedger([
      entry('CONFIRM', 150),
      entry('DRAWDOWN', 80),
      entry('DRAWDOWN', 10),
      entry('DRAWDOWN_CANCEL', 80),
    ]);

    expect(ledger.totals?.hours.drawn).toBe(10);
  });

  it('確定を取り消すと、集計はなくなる', () => {
    const ledger = new BufferLedger([entry('CONFIRM', 150), entry('CONFIRM_CANCEL', 150)]);

    expect(ledger.totals).toBeNull();
  });

  it('確定し直した後は、最後の確定からの記録だけを数える', () => {
    const ledger = new BufferLedger([
      entry('CONFIRM', 150),
      entry('CONFIRM_CANCEL', 150),
      entry('CONFIRM', 120),
    ]);

    expect(ledger.totals?.hours).toEqual({ secured: 120, drawn: 0, released: 0 });
    expect(ledger.hasOperations).toBe(false);
  });

  it.each(['ADDITION', 'DRAWDOWN', 'RELEASE'] as const)(
    '最後の確定より後に %s があれば、操作があったとみなす',
    (type) => {
      expect(new BufferLedger([entry('CONFIRM', 150), entry(type, 10)]).hasOperations).toBe(true);
    }
  );

  it('取り崩しを取り消して差し引き 0h になっても、操作があったことは残る', () => {
    const ledger = new BufferLedger([
      entry('CONFIRM', 150),
      entry('DRAWDOWN', 80),
      entry('DRAWDOWN_CANCEL', 80),
    ]);

    expect(ledger.totals?.hours.drawn).toBe(0);
    expect(ledger.hasOperations).toBe(true);
  });

  it('有効な確定の記録を返す。確定し直したら新しい方、取り消したらなし', () => {
    const first = { ...entry('CONFIRM', 150), id: 1 };
    const cancel = { ...entry('CONFIRM_CANCEL', 150), id: 2 };
    const second = { ...entry('CONFIRM', 120), id: 3 };

    expect(new BufferLedger([]).confirmationEntry).toBeNull();
    expect(new BufferLedger([first, entry('ADDITION', 10)]).confirmationEntry).toEqual(first);
    expect(new BufferLedger([first, cancel]).confirmationEntry).toBeNull();
    expect(new BufferLedger([first, cancel, second]).confirmationEntry).toEqual(second);
  });

  describe('明細ごとの解放', () => {
    it('明細ごとに解放した工数を合計する', () => {
      const ledger = new BufferLedger([
        entry('CONFIRM', 150),
        ledgerEntry('RELEASE', { itemId: 1, hours: 10.1 }),
        ledgerEntry('RELEASE', { itemId: 2, hours: 5 }),
        ledgerEntry('RELEASE', { itemId: 1, hours: 20.2 }),
      ]);

      expect(ledger.releasedHoursOf(1)).toBe(30.3);
      expect(ledger.releasedHoursOf(2)).toBe(5);
      expect(ledger.releasedHoursOf(3)).toBe(0);
    });
  });

  describe('ある日付時点の台帳（フィーバーチャートの軌跡に使う）', () => {
    const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
    const ledger = new BufferLedger([
      ledgerEntry('CONFIRM', { id: 1, hours: 999, entryDate: d('2026-09-01') }),
      ledgerEntry('CONFIRM_CANCEL', { id: 2, hours: 999, entryDate: d('2026-09-02') }),
      ledgerEntry('CONFIRM', { id: 3, hours: 150, entryDate: d('2026-10-01') }),
      ledgerEntry('DRAWDOWN', { id: 4, hours: 80, entryDate: d('2026-10-10') }),
      ledgerEntry('DRAWDOWN_CANCEL', { id: 5, hours: 80, canceledEntryId: 4, entryDate: d('2026-10-20') }),
      ledgerEntry('ADDITION', { id: 6, hours: 20, entryDate: d('2026-10-20') }),
    ]);

    it.each([
      ['2026-10-01', { secured: 150, drawn: 0, released: 0 }],
      ['2026-10-10', { secured: 150, drawn: 80, released: 0 }], // その日の記録を含む
      ['2026-10-19', { secured: 150, drawn: 80, released: 0 }],
      ['2026-10-20', { secured: 170, drawn: 0, released: 0 }],
    ])('%s 時点の量は、その日までの記録の合計', (date, expected) => {
      expect(ledger.asOf(d(date)).totals?.hours).toEqual(expected);
    });

    it('有効な確定より前の日付は、確定し直す前の記録があっても未確定とみなす', () => {
      expect(ledger.asOf(d('2026-09-01')).totals).toBeNull();
      expect(ledger.asOf(d('2026-09-30')).totals).toBeNull();
    });
  });

  it('解放の記録を、記録した順に返す。確定し直す前の記録は含めない', () => {
    const release = (id: number) => ledgerEntry('RELEASE', { id });

    expect(new BufferLedger([entry('CONFIRM', 150), release(2), entry('DRAWDOWN', 10), release(4)]).releases).toEqual([
      release(2),
      release(4),
    ]);
    expect(new BufferLedger([]).releases).toEqual([]);
  });

  describe('有効な取り崩し', () => {
    const drawdown = (id: number) =>
      ledgerEntry('DRAWDOWN', { id, task: { taskId: id * 10, taskNo: `D1-${id}`, name: `タスク${id}` } });

    it('取り消されていない取り崩しだけを返す（タスクの保護の判定に使う）', () => {
      const ledger = new BufferLedger([
        entry('CONFIRM', 150),
        drawdown(2),
        drawdown(3),
        ledgerEntry('DRAWDOWN_CANCEL', { id: 4, canceledEntryId: 2 }),
      ]);

      expect(ledger.activeDrawdowns).toEqual([drawdown(3)]);
    });

    it('取り消されていない取り崩しで作ったタスクかどうかを見分ける', () => {
      const ledger = new BufferLedger([
        entry('CONFIRM', 150),
        drawdown(2),
        drawdown(3),
        ledgerEntry('DRAWDOWN_CANCEL', { id: 4, canceledEntryId: 2 }),
      ]);

      expect(ledger.isDrawnTask(30)).toBe(true);
      expect(ledger.isDrawnTask(20)).toBe(false); // 取り消して、計画変更に付け替えたタスク
      expect(ledger.isDrawnTask(99)).toBe(false);
      expect(ledger.isDrawnTask(undefined)).toBe(false);
    });

    it('取り崩しがないか、確定していなければ空', () => {
      expect(new BufferLedger([entry('CONFIRM', 150)]).activeDrawdowns).toEqual([]);
      expect(new BufferLedger([]).activeDrawdowns).toEqual([]);
    });
  });
});
