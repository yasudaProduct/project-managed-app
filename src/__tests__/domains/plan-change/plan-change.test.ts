import { PlanChange, type CreatePlanChangeInput } from '@/domains/plan-change/plan-change';
import {
  addTaskItem,
  changeBaselineItem,
  reclassifyTaskItem,
  removeTaskItem,
  type PlannedTask,
  type TaskBaseline,
} from '@/domains/plan-change/plan-change-item';
import { PlanChangeRuleError } from '@/domains/plan-change/plan-change-rule-error';

/** 計画変更の記録（docs/specs/15-buffer.md 8章） */
describe('計画変更の記録', () => {
  const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
  const baseline = (manHours: number, overrides: Partial<TaskBaseline> = {}): TaskBaseline => ({
    startDate: d('2026-10-05'),
    endDate: d('2026-10-09'),
    manHours,
    ...overrides,
  });
  const task = (taskNo: string, manHours: number, overrides: Partial<PlannedTask> = {}): PlannedTask => ({
    taskId: Number(taskNo.slice(-4)),
    taskNo,
    name: `タスク${taskNo}`,
    baseline: baseline(manHours),
    isStarted: false,
    isDrawnDown: false,
    ...overrides,
  });
  const addItem = (taskNo: string, manHours: number) =>
    addTaskItem({ taskNo, taskName: `追加${taskNo}`, baseline: baseline(manHours) });

  const approval = { isPaid: false, approver: '部門長', approvedOn: d('2026-10-15') };
  const input = (overrides: Partial<CreatePlanChangeInput> = {}): CreatePlanChangeInput => ({
    wbsId: 3,
    confirmationEntryId: 21,
    changedOn: d('2026-10-20'),
    category: 'SCOPE_CHANGE',
    approval,
    description: '帳票の出力を追加する',
    source: 'SCREEN',
    registeredBy: 'pm-1',
    items: [addItem('D3-0009', 40)],
    ...overrides,
  });

  describe('明細', () => {
    it('追加は、基準がすべて増える。タスクIDは保存するまで決まらない', () => {
      expect(addTaskItem({ taskNo: 'D3-0009', taskName: ' 帳票の実装 ', baseline: baseline(40.5) })).toEqual({
        type: 'ADD',
        taskId: null,
        taskNo: 'D3-0009',
        taskName: '帳票の実装',
        before: null,
        after: baseline(40.5),
        deltaHours: 40.5,
      });
    });

    it('削除は、基準がすべて減る。着手済みのタスクも削除できる', () => {
      expect(removeTaskItem(task('D3-0001', 40, { isStarted: true }))).toEqual({
        type: 'REMOVE',
        taskId: 1,
        taskNo: 'D3-0001',
        taskName: 'タスクD3-0001',
        before: baseline(40),
        after: null,
        deltaHours: -40,
      });
    });

    it('基準の変更は、変更前と変更後の差が増減になる。小数の計算誤差は残さない', () => {
      const item = changeBaselineItem(task('D3-0001', 40.1), baseline(40.4, { endDate: d('2026-10-16') }));

      expect(item).toMatchObject({
        type: 'BASELINE_CHANGE',
        taskId: 1,
        before: baseline(40.1),
        after: baseline(40.4, { endDate: d('2026-10-16') }),
        deltaHours: 0.3,
      });
    });

    it('0.01h より細かい工数は、丸めずに増減へ残す（丸めると、積み重なったときに BAC の内訳が合わなくなる）', () => {
      expect(removeTaskItem(task('D3-0001', 25 / 3)).deltaHours).toBeCloseTo(-25 / 3, 6);
    });

    it('日程だけの変更も記録する（増減は0h）', () => {
      expect(changeBaselineItem(task('D3-0001', 40), baseline(40, { startDate: d('2026-10-06') })).deltaHours).toBe(0);
    });

    it('着手済みのタスクの基準は変えられない（超過を基準の変更で隠せないようにする）', () => {
      expect(() => changeBaselineItem(task('D3-0001', 40, { isStarted: true }), baseline(60))).toThrow(
        new PlanChangeRuleError('着手済みのタスクの基準は変えられません（D3-0001）')
      );
    });

    it('基準が変わっていなければ記録しない', () => {
      expect(() => changeBaselineItem(task('D3-0001', 40), baseline(40))).toThrow(
        new PlanChangeRuleError('基準が変わっていません（D3-0001）')
      );
    });

    it.each([
      ['終了日が開始日より前', { endDate: d('2026-10-04') }, '基準の終了日は、開始日以降にしてください（D3-0009）'],
      ['日付が不正', { startDate: new Date('invalid') }, '基準の開始日と終了日を入力してください（D3-0009）'],
      ['工数がマイナス', { manHours: -1 }, '基準工数は0以上の数値で入力してください（D3-0009）'],
      ['工数が数値でない', { manHours: NaN }, '基準工数は0以上の数値で入力してください（D3-0009）'],
    ])('%sなら受け付けない', (_name, overrides, message) => {
      const invalid = baseline(40, overrides);

      expect(() => addTaskItem({ taskNo: 'D3-0009', taskName: '追加', baseline: invalid })).toThrow(
        new PlanChangeRuleError(message)
      );
      expect(() => changeBaselineItem(task('D3-0009', 10), invalid)).toThrow(new PlanChangeRuleError(message));
    });

    it('取り崩しで作ったタスクは、削除も基準の変更もできない（取り崩しの取り消しで扱う）', () => {
      const drawn = task('D1-0009', 80, { isDrawnDown: true });
      const refused = new PlanChangeRuleError(
        'バッファの取り崩しで作ったタスクは、削除も基準の変更もできません。変えるときは、先に取り崩しを取り消してください（D1-0009）'
      );

      expect(() => removeTaskItem(drawn)).toThrow(refused);
      expect(() => changeBaselineItem(drawn, baseline(60))).toThrow(refused);
    });

    it('取り崩しで作ったタスクは、今あるタスクのまま、追加として引き継げる', () => {
      expect(reclassifyTaskItem(task('D1-0009', 80, { isStarted: true, isDrawnDown: true }))).toEqual({
        type: 'ADD',
        taskId: task('D1-0009', 80).taskId,
        taskNo: 'D1-0009',
        taskName: task('D1-0009', 80).name,
        before: null,
        after: baseline(80),
        deltaHours: 80,
      });
    });

    it('追加するタスクの名前は必須', () => {
      expect(() => addTaskItem({ taskNo: 'D3-0009', taskName: ' ', baseline: baseline(40) })).toThrow(
        new PlanChangeRuleError('追加するタスクの名前を入力してください')
      );
    });
  });

  describe('スコープ変更', () => {
    it('追加・削除・基準の変更を1件にまとめ、増減を合計する', () => {
      const change = PlanChange.create(
        input({
          description: '  帳票の出力を追加する ',
          items: [addItem('D3-0009', 200), removeTaskItem(task('D3-0001', 30)), changeBaselineItem(task('D3-0002', 10), baseline(15.5))],
        })
      );

      expect(change).toMatchObject({
        wbsId: 3,
        confirmationEntryId: 21,
        category: 'SCOPE_CHANGE',
        approval,
        description: '帳票の出力を追加する',
        source: 'SCREEN',
        registeredBy: 'pm-1',
      });
      expect(change.items).toHaveLength(3);
      expect(change.deltaHours).toBe(175.5);
    });

    it('有償か無償か・承認者・承認日が必須', () => {
      const message = 'スコープ変更では、有償か無償か・承認者・承認日を入力してください';

      expect(() => PlanChange.create(input({ approval: null }))).toThrow(new PlanChangeRuleError(message));
      expect(() => PlanChange.create(input({ approval: { ...approval, approver: ' ' } }))).toThrow(
        new PlanChangeRuleError(message)
      );
      expect(() => PlanChange.create(input({ approval: { ...approval, approvedOn: new Date('invalid') } }))).toThrow(
        new PlanChangeRuleError(message)
      );
    });

    it('承認日は登録日以前（当日を含む）', () => {
      expect(PlanChange.create(input({ approval: { ...approval, approvedOn: d('2026-10-20') } })).approval?.approvedOn).toEqual(
        d('2026-10-20')
      );
      expect(() => PlanChange.create(input({ approval: { ...approval, approvedOn: d('2026-10-21') } }))).toThrow(
        new PlanChangeRuleError('承認日は、登録日以前の日付にしてください')
      );
    });
  });

  describe('計画の詳細化・組み替え', () => {
    const replan = (items: CreatePlanChangeInput['items']) =>
      PlanChange.create(input({ category: 'REPLAN', approval: null, items }));

    it('増減の合計が0hなら登録できる（例：40h のタスクを 20h ずつに分ける）', () => {
      const change = replan([removeTaskItem(task('D3-0001', 40)), addItem('D3-0009', 20), addItem('D3-0010', 20)]);

      expect(change.deltaHours).toBe(0);
    });

    it('小数の合計でも、計算誤差で断らない', () => {
      expect(replan([removeTaskItem(task('D3-0001', 0.3)), addItem('D3-0009', 0.1), addItem('D3-0010', 0.2)]).deltaHours).toBe(0);
    });

    it('合計は 0.01h 単位で判定する（8.333…h のタスクは、4.17h と 4.16h に分けられる）', () => {
      expect(() =>
        replan([removeTaskItem(task('D3-0001', 25 / 3)), addItem('D3-0009', 4.17), addItem('D3-0010', 4.16)])
      ).not.toThrow();
    });

    it.each([
      [50, '+10h'],
      [27.5, '-12.5h'],
    ])('合計が0hでなければ登録できない（40h → %sh）', (hours, total) => {
      expect(() => replan([removeTaskItem(task('D3-0001', 40)), addItem('D3-0009', hours)])).toThrow(
        new PlanChangeRuleError(`計画の詳細化・組み替えは、工数の増減の合計が0hのときだけ登録できます（現在 ${total}）`)
      );
    });
  });

  describe('入力の誤りの訂正', () => {
    const correction = (items: CreatePlanChangeInput['items']) =>
      PlanChange.create(input({ category: 'CORRECTION', approval: null, items }));

    it('削除と基準の変更に使える', () => {
      expect(
        correction([removeTaskItem(task('D3-0001', 10)), changeBaselineItem(task('D3-0002', 20), baseline(2))]).deltaHours
      ).toBe(-28);
    });

    it('タスクの追加には使えない', () => {
      expect(() => correction([addItem('D3-0009', 10)])).toThrow(
        new PlanChangeRuleError('入力の誤りの訂正では、タスクを追加できません')
      );
    });
  });

  describe('共通のルール', () => {
    it('スコープ変更以外では、承認の情報を持たない', () => {
      const change = PlanChange.create(
        input({ category: 'CORRECTION', items: [removeTaskItem(task('D3-0001', 10))], approval })
      );

      expect(change.approval).toBeNull();
    });

    it('説明は必須', () => {
      expect(() => PlanChange.create(input({ description: ' ' }))).toThrow(new PlanChangeRuleError('説明を入力してください'));
    });

    it('変更するタスクが1件もなければ登録できない', () => {
      expect(() => PlanChange.create(input({ items: [] }))).toThrow(
        new PlanChangeRuleError('変更するタスクがありません')
      );
    });

    it('同じタスクを1件の記録に2回入れられない', () => {
      const target = task('D3-0001', 40);

      expect(() =>
        PlanChange.create(input({ items: [changeBaselineItem(target, baseline(50)), removeTaskItem(target)] }))
      ).toThrow(new PlanChangeRuleError('同じタスクの変更が重複しています（D3-0001）'));
    });
  });
});
