import { resolveConfirmedDeletedTaskNos, resolveWbsSyncMode } from '@/applications/wbs-sync/wbs-sync-mode';

describe('resolveWbsSyncMode', () => {
  it('options未指定なら diff', () => {
    expect(resolveWbsSyncMode(undefined)).toBe('diff');
  });

  it('空optionsなら diff', () => {
    expect(resolveWbsSyncMode({})).toBe('diff');
  });

  it('syncMode=replace なら replace', () => {
    expect(resolveWbsSyncMode({ syncMode: 'replace' })).toBe('replace');
  });

  it('syncMode=diff なら diff', () => {
    expect(resolveWbsSyncMode({ syncMode: 'diff' })).toBe('diff');
  });

  it('不正な文字列値は diff にフォールバック', () => {
    expect(resolveWbsSyncMode({ syncMode: 'foo' })).toBe('diff');
  });

  it('文字列以外の値は diff にフォールバック', () => {
    expect(resolveWbsSyncMode({ syncMode: 123 })).toBe('diff');
    expect(resolveWbsSyncMode({ syncMode: true })).toBe('diff');
  });
});

describe('resolveConfirmedDeletedTaskNos', () => {
  it('プレビューで確認した削除のタスクNoを返す', () => {
    expect(resolveConfirmedDeletedTaskNos({ confirmedDeletedTaskNos: ['D1-0001', 'D1-0002'] })).toEqual([
      'D1-0001',
      'D1-0002',
    ]);
  });

  it.each([
    ['options未指定', undefined],
    ['指定がない', {}],
    ['配列ではない', { confirmedDeletedTaskNos: 'D1-0001' }],
  ])('%s なら、確認済みの削除はないものとして空を返す', (_, options) => {
    expect(resolveConfirmedDeletedTaskNos(options)).toEqual([]);
  });

  it('文字列以外の要素は無視する', () => {
    expect(resolveConfirmedDeletedTaskNos({ confirmedDeletedTaskNos: ['D1-0001', 1, null] })).toEqual(['D1-0001']);
  });
});
