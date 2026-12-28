import { resolveWbsImportDecision, type WbsImportDecision } from '@/applications/wbs-sync/wbs-import-decision';

describe('resolveWbsImportDecision - ジョブに保存した、プレビューで決めた内容', () => {
  const decision: WbsImportDecision = {
    planVersion: 4,
    additions: [{ taskNo: 'D1-0004', manHours: 40, handling: 'PLAN_CHANGE' }],
    planChange: { category: 'REPLAN', approval: null, description: 'タスクの分割' },
    acceptsShortage: false,
  };

  it('保存した内容を、そのまま取り出す', () => {
    expect(resolveWbsImportDecision({ syncMode: 'diff', decision })).toEqual(decision);
  });

  it('内容がない（確定前のインポート）か、形が違えば undefined', () => {
    for (const options of [undefined, {}, { decision: null }, { decision: 'x' }, { decision: { planVersion: 4 } }]) {
      expect(resolveWbsImportDecision(options)).toBeUndefined();
    }
  });
});
