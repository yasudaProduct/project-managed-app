import type { BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';

type EntryType = BufferLedgerEntry['type'];
type EntryOf<T extends EntryType> = Extract<BufferLedgerEntry, { type: T }>;

const common = {
  entryDate: new Date('2026-10-01T00:00:00.000Z'),
  hours: 10,
  amount: 60000,
  decidedBy: 'pm-1',
};

/** 種類ごとに必要な項目をそろえた、台帳の記録のひな形 */
const templates: { [T in EntryType]: EntryOf<T> } = {
  CONFIRM: { ...common, type: 'CONFIRM', reason: null },
  CONFIRM_CANCEL: { ...common, type: 'CONFIRM_CANCEL', reason: '入力の誤り' },
  ADDITION: {
    ...common,
    type: 'ADDITION',
    reason: '決裁の変更',
    itemId: 1,
    approver: '部門長',
    approvedOn: common.entryDate,
  },
  DRAWDOWN: {
    ...common,
    type: 'DRAWDOWN',
    reason: '作り直しが必要になった',
    cause: 'OMISSION',
    itemId: null,
    task: { taskId: 100, taskNo: 'D1-0100', name: '連携処理の作り直し' },
  },
  DRAWDOWN_CANCEL: {
    ...common,
    type: 'DRAWDOWN_CANCEL',
    reason: '作業が不要になった',
    canceledEntryId: 1,
    taskHandling: 'DELETE',
  },
  RELEASE: { ...common, type: 'RELEASE', reason: 'リスクがなくなった', itemId: 1, destination: 'PROFIT_FORECAST' },
};

/** テスト用の台帳の記録を作る。関心のある項目だけを上書きする */
export function ledgerEntry<T extends EntryType>(type: T, overrides: Partial<Omit<EntryOf<T>, 'type'>> = {}): EntryOf<T> {
  return { ...templates[type], ...overrides } as EntryOf<T>;
}
