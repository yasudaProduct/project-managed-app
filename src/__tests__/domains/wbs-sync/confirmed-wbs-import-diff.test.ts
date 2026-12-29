import { buildConfirmedWbsImportDiff } from '@/domains/wbs-sync/confirmed-wbs-import-diff';
import { ManHour } from '@/domains/task/man-hour';
import { Period } from '@/domains/task/period';
import { Task } from '@/domains/task/task';
import { ManHourType } from '@/domains/task/value-object/man-hour-type';
import { PeriodType } from '@/domains/task/value-object/period-type';
import { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import type { TaskStatus as TaskStatusType } from '@/types/wbs';

/** バッファ計画の確定後の差分（docs/plans/excel-wbs-import-as-input-aid.md 3章） */
type TaskArgs = {
  taskNo: string;
  id?: number;
  name?: string;
  phaseId?: number;
  assigneeId?: number;
  status?: TaskStatusType;
  progressRate?: number;
  periods?: Period[];
};

const period = (type: 'KIJUN' | 'YOTEI', kosu?: number, end = '2026-10-09'): Period =>
  Period.create({
    type: new PeriodType({ type }),
    startDate: new Date('2026-10-05T00:00:00.000Z'),
    endDate: new Date(`${end}T00:00:00.000Z`),
    manHours: kosu === undefined ? [] : [ManHour.create({ kosu, type: new ManHourType({ type: 'NORMAL' }) })],
  });

const makeTask = ({ taskNo, id, ...rest }: TaskArgs): Task => {
  const args = {
    taskNo: TaskNo.reconstruct(taskNo),
    wbsId: 1,
    name: rest.name ?? 'タスク',
    status: new TaskStatus({ status: rest.status ?? 'NOT_STARTED' }),
    phaseId: rest.phaseId ?? 10,
    assigneeId: rest.assigneeId,
    progressRate: rest.progressRate,
    periods: rest.periods ?? [period('KIJUN', 10), period('YOTEI', 10)],
  };
  return id === undefined ? Task.create(args) : Task.createFromDb({ ...args, id });
};

const taskNosOf = (tasks: Task[]) => tasks.map((task) => task.taskNo.getValue());
const noDrawnTasks = () => false;

describe('buildConfirmedWbsImportDiff - 確定後の差分', () => {
  it('既存のタスクには名前・工程・担当者・予定だけを取り込み、基準・状態・進捗率は今の値を残す', () => {
    const before = makeTask({
      taskNo: 'D1-0001', id: 1, name: '旧名', assigneeId: 5, status: 'IN_PROGRESS', progressRate: 40,
      periods: [period('KIJUN', 10), period('YOTEI', 12)],
    });
    const imported = makeTask({
      taskNo: 'D1-0001', name: '新名', phaseId: 20, status: 'COMPLETED', progressRate: 100,
      periods: [period('KIJUN', 99, '2026-12-31'), period('YOTEI', 15, '2026-10-16')],
    });

    const { changed, ignored } = buildConfirmedWbsImportDiff([imported], [before], noDrawnTasks);

    expect(changed).toHaveLength(1);
    const [{ after, changedFields }] = changed;
    expect(changedFields).toEqual(['name', 'phase', 'assignee', 'plan']);
    expect(after).toMatchObject({ id: 1, name: '新名', phaseId: 20, assigneeId: undefined, progressRate: 40 });
    expect(after.getStatus()).toBe('IN_PROGRESS');
    expect([after.getKijunKosus(), after.getKijunEnd()]).toEqual([10, new Date('2026-10-09T00:00:00.000Z')]);
    expect([after.getYoteiKosus(), after.getYoteiEnd()]).toEqual([15, new Date('2026-10-16T00:00:00.000Z')]);
    // 取り込まない項目の違いは、別に示す
    expect(ignored).toEqual([{ task: before, ignoredFields: ['status', 'progressRate', 'baseline'] }]);
    // 書き込む内容を作るときに、今のタスクは変えない
    expect([before.name, before.getYoteiKosus()]).toEqual(['旧名', 12]);
  });

  it('取り込む項目に違いがなければ、基準や進捗が違っていても変更なしとする', () => {
    const { changed, ignored, unchangedCount } = buildConfirmedWbsImportDiff(
      [makeTask({ taskNo: 'D1-0001' }), makeTask({ taskNo: 'D1-0002', progressRate: 50 })],
      [makeTask({ taskNo: 'D1-0001', id: 1 }), makeTask({ taskNo: 'D1-0002', id: 2 })],
      noDrawnTasks
    );

    expect(changed).toEqual([]);
    expect(unchangedCount).toBe(2);
    expect(ignored.map(({ ignoredFields }) => ignoredFields)).toEqual([['progressRate']]);
  });

  it('新しいタスクは未着手・0%で作り、基準の日程か工数がない行は追加できない', () => {
    const { added, unaddable } = buildConfirmedWbsImportDiff(
      [
        makeTask({ taskNo: 'D1-0001', status: 'IN_PROGRESS', progressRate: 30, assigneeId: 5 }),
        makeTask({ taskNo: 'D1-0002', periods: [period('YOTEI', 8)] }),
        makeTask({ taskNo: 'D1-0003', periods: [period('KIJUN'), period('YOTEI', 8)] }),
        makeTask({ taskNo: 'D1-0004', periods: [period('KIJUN', 0)] }),
      ],
      [],
      noDrawnTasks
    );

    expect(taskNosOf(added)).toEqual(['D1-0001', 'D1-0004']);
    expect(added[0]).toMatchObject({ assigneeId: 5, progressRate: undefined });
    expect(added[0].getStatus()).toBe('NOT_STARTED');
    expect([added[0].getKijunKosus(), added[0].getYoteiKosus()]).toEqual([10, 10]);
    expect(taskNosOf(unaddable)).toEqual(['D1-0002', 'D1-0003']);
  });

  it('Excelにないタスクは、削除の候補として返す', () => {
    const { deletable } = buildConfirmedWbsImportDiff(
      [makeTask({ taskNo: 'D1-0001' })],
      [makeTask({ taskNo: 'D1-0001', id: 1 }), makeTask({ taskNo: 'D1-0002', id: 2 })],
      noDrawnTasks
    );

    expect(taskNosOf(deletable)).toEqual(['D1-0002']);
  });

  it('取り崩しで作ったタスクは、変更も削除もせず、対象外として示す（違いがなければ示さない）', () => {
    const { changed, deletable, ignored, protectedTasks, unchangedCount } = buildConfirmedWbsImportDiff(
      [
        makeTask({ taskNo: 'D1-0001', name: '新名', progressRate: 50 }),
        makeTask({ taskNo: 'D1-0003' }),
        makeTask({ taskNo: 'D1-0004', progressRate: 50 }),
      ],
      [1, 2, 3, 4].map((id) => makeTask({ taskNo: `D1-000${id}`, id })),
      () => true
    );

    expect([changed, deletable, ignored]).toEqual([[], [], []]);
    expect(
      protectedTasks.map(({ task, changedFields, isMissing }) => [task.taskNo.getValue(), changedFields, isMissing])
    ).toEqual([
      ['D1-0001', ['name'], false],
      ['D1-0002', [], true],
    ]);
    expect(unchangedCount).toBe(2);
  });
});
