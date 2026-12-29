import { buildWbsImportDiff, findRenumberedTasks, isStandardTaskNo } from '@/domains/wbs-sync/wbs-import-diff';
import { UNTITLED_TASK_NAME } from '@/domains/wbs-sync/excel-wbs';
import { Task } from '@/domains/task/task';
import { Period } from '@/domains/task/period';
import { ManHour } from '@/domains/task/man-hour';
import { ManHourType } from '@/domains/task/value-object/man-hour-type';
import { PeriodType } from '@/domains/task/value-object/period-type';
import { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import type { TaskStatus as TaskStatusType } from '@/types/wbs';

/**
 * ExcelのWBSと今のタスクの差分（インポートのプレビューと実行の両方で使う）。
 */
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

const period = (
  type: 'KIJUN' | 'YOTEI',
  start: string,
  end: string,
  kosu?: number,
  riskKosu?: number
): Period =>
  Period.create({
    type: new PeriodType({ type }),
    startDate: new Date(`${start}T00:00:00.000Z`),
    endDate: new Date(`${end}T00:00:00.000Z`),
    manHours: [
      ...(kosu === undefined ? [] : [ManHour.create({ kosu, type: new ManHourType({ type: 'NORMAL' }) })]),
      ...(riskKosu === undefined ? [] : [ManHour.create({ kosu: riskKosu, type: new ManHourType({ type: 'RISK' }) })]),
    ],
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
    periods: rest.periods ?? [],
  };
  return id === undefined ? Task.create(args) : Task.createFromDb({ ...args, id });
};

const taskNosOf = (tasks: Task[]) => tasks.map((task) => task.taskNo.getValue());

describe('buildWbsImportDiff', () => {
  it('タスクNoで照合し、追加・変更・変更なし・削除に分ける', () => {
    const diff = buildWbsImportDiff(
      [
        makeTask({ taskNo: 'D1-0001' }),
        makeTask({ taskNo: 'D1-0002', name: '名前を変えた' }),
        makeTask({ taskNo: 'D1-0004' }),
      ],
      [
        makeTask({ id: 1, taskNo: 'D1-0001' }),
        makeTask({ id: 2, taskNo: 'D1-0002' }),
        makeTask({ id: 3, taskNo: 'D1-0003' }),
      ]
    );

    expect(taskNosOf(diff.added)).toEqual(['D1-0004']);
    expect(diff.changed.map(({ after, changedFields }) => [after.taskNo.getValue(), changedFields])).toEqual([
      ['D1-0002', ['name']],
    ]);
    expect(taskNosOf(diff.unchanged)).toEqual(['D1-0001']);
    expect(taskNosOf(diff.deleted)).toEqual(['D1-0003']);
    expect(diff.summary).toEqual({ addedCount: 1, changedCount: 1, unchangedCount: 1, deletedCount: 1 });
  });

  it.each<[string, Partial<TaskArgs>, Partial<TaskArgs>, string[]]>([
    ['工程', { phaseId: 10 }, { phaseId: 11 }, ['phase']],
    ['担当者', { assigneeId: 1 }, { assigneeId: undefined }, ['assignee']],
    ['状態と進捗率', { status: 'NOT_STARTED' }, { status: 'IN_PROGRESS', progressRate: 30 }, ['status', 'progressRate']],
    [
      '基準の工数',
      { periods: [period('KIJUN', '2026-01-01', '2026-01-31', 10)] },
      { periods: [period('KIJUN', '2026-01-01', '2026-01-31', 12)] },
      ['baseline'],
    ],
    [
      '予定の日程',
      { periods: [period('YOTEI', '2026-01-01', '2026-01-31', 10)] },
      { periods: [period('YOTEI', '2026-01-01', '2026-02-05', 10)] },
      ['plan'],
    ],
    [
      '予定がなくなる',
      { periods: [period('YOTEI', '2026-01-01', '2026-01-31', 10)] },
      { periods: [] },
      ['plan'],
    ],
  ])('%s が違えば変更とし、変わった項目を返す', (_, before, after, expected) => {
    const diff = buildWbsImportDiff(
      [makeTask({ taskNo: 'D1-0001', ...after })],
      [makeTask({ id: 1, taskNo: 'D1-0001', ...before })]
    );

    expect(diff.changed.map(({ changedFields }) => changedFields)).toEqual([expected]);
  });

  it('進捗率の未入力と0%、取り込まなくなったタスク単位のバッファ工数（RISK）の有無は変更とみなさない', () => {
    const diff = buildWbsImportDiff(
      [makeTask({ taskNo: 'D1-0001', progressRate: 0, periods: [period('KIJUN', '2026-01-01', '2026-01-31', 10)] })],
      [makeTask({ id: 1, taskNo: 'D1-0001', periods: [period('KIJUN', '2026-01-01', '2026-01-31', 10, 2)] })]
    );

    expect(diff.changed).toEqual([]);
    expect(diff.summary.unchangedCount).toBe(1);
  });
});

describe('findRenumberedTasks - タスクNoの付け替えの疑い', () => {
  it('削除と追加で、名前と工程が同じタスクを組にする', () => {
    const diff = buildWbsImportDiff(
      [makeTask({ taskNo: 'D1-0010', name: '設計書作成' }), makeTask({ taskNo: 'D1-0011', name: '新しい作業' })],
      [makeTask({ id: 1, taskNo: 'D1-0001', name: '設計書作成' }), makeTask({ id: 2, taskNo: 'D1-0002', name: 'やめた作業' })]
    );

    expect(
      findRenumberedTasks(diff).map(({ deleted, added }) => [deleted.taskNo.getValue(), added.taskNo.getValue()])
    ).toEqual([['D1-0001', 'D1-0010']]);
  });

  it('名前が同じでも工程が違えば疑いにしない', () => {
    const diff = buildWbsImportDiff(
      [makeTask({ taskNo: 'D2-0001', name: 'レビュー', phaseId: 11 })],
      [makeTask({ id: 1, taskNo: 'D1-0001', name: 'レビュー', phaseId: 10 })]
    );

    expect(findRenumberedTasks(diff)).toEqual([]);
  });

  it('同じ名前のタスクが複数あっても、1つのタスクを二重に組にしない', () => {
    const diff = buildWbsImportDiff(
      [makeTask({ taskNo: 'D1-0010', name: 'レビュー' })],
      [makeTask({ id: 1, taskNo: 'D1-0001', name: 'レビュー' }), makeTask({ id: 2, taskNo: 'D1-0002', name: 'レビュー' })]
    );

    expect(findRenumberedTasks(diff)).toHaveLength(1);
  });

  it('名前のないタスクは、名前の一致を根拠にできないため疑いにしない', () => {
    const diff = buildWbsImportDiff(
      [makeTask({ taskNo: 'D1-0010', name: UNTITLED_TASK_NAME })],
      [makeTask({ id: 1, taskNo: 'D1-0001', name: UNTITLED_TASK_NAME })]
    );

    expect(findRenumberedTasks(diff)).toEqual([]);
  });
});

describe('isStandardTaskNo - タスクNoの形式（工程コード-4桁の連番）', () => {
  const phaseCodes = ['D1', 'D10'];

  it.each(['D1-0001', 'D10-1234'])('%s は形式どおり', (taskNo) => {
    expect(isStandardTaskNo(taskNo, phaseCodes)).toBe(true);
  });

  it.each([
    ['D1-001', '桁数が足りない'],
    ['D1-00001', '桁数が多い'],
    ['D1-000A', '数字ではない'],
    ['D1-0001-1', '枝番が付いている'],
    ['X9-0001', 'WBSにない工程コード'],
  ])('%s は形式から外れる（%s）', (taskNo) => {
    expect(isStandardTaskNo(taskNo, phaseCodes)).toBe(false);
  });
});
