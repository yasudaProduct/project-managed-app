import { WorkRecordRepository } from '@/infrastructures/work-record/work-record-repository';
// global.prisma は、このモジュールの読み込みで用意される
import '@/lib/prisma/prisma';

const USER_A = 'it-work-record-a';
const USER_B = 'it-work-record-b';
const utc = (date: string) => new Date(`${date}T00:00:00.000Z`);

describe('WorkRecordRepository（範囲の置き換え） Integration Tests', () => {
  const repository = new WorkRecordRepository();
  let projectId = '';
  let wbsId = 0;
  let otherWbsId = 0;
  let taskId = 0;

  const cleanupRecords = () => global.prisma.workRecord.deleteMany({ where: { userId: { in: [USER_A, USER_B] } } });
  const find = () =>
    global.prisma.workRecord
      .findMany({ where: { userId: { in: [USER_A, USER_B] } }, orderBy: [{ userId: 'asc' }, { date: 'asc' }, { id: 'asc' }] })
      .then((rows) => rows.map((row) => `${row.userId} ${row.date.toISOString().slice(0, 10)} wbs=${row.wbsId === wbsId ? 'main' : row.wbsId === otherWbsId ? 'other' : row.wbsId} task=${row.taskId === taskId ? 'task' : row.taskId} ${Number(row.hours_worked)}h`));

  beforeAll(async () => {
    await cleanupRecords();
    for (const id of [USER_A, USER_B]) {
      await global.prisma.users.upsert({
        where: { id },
        update: {},
        create: { id, email: `${id}@example.com`, name: id, displayName: id },
      });
    }
    const project = await global.prisma.projects.create({
      data: { name: `it-work-record-${Date.now()}`, status: 'ACTIVE', startDate: utc('2025-01-01'), endDate: utc('2025-12-31') },
    });
    projectId = project.id;
    wbsId = (await global.prisma.wbs.create({ data: { name: 'it-work-record-main', projectId } })).id;
    otherWbsId = (await global.prisma.wbs.create({ data: { name: 'it-work-record-other', projectId } })).id;
    const phase = await global.prisma.wbsPhase.create({ data: { wbsId, name: 'phase', code: 'P', seq: 1 } });
    taskId = (await global.prisma.wbsTask.create({ data: { taskNo: 'T-1', wbsId, phaseId: phase.id, name: 'task', status: 'IN_PROGRESS' } })).id;
  });

  beforeEach(async () => {
    await cleanupRecords();
    await global.prisma.workRecord.createMany({
      data: [
        { userId: USER_A, wbsId, taskId, date: utc('2025-09-01'), hours_worked: 8 },
        // wbsId 列ができる前の形（タスクにだけ紐づく）
        { userId: USER_A, wbsId: null, taskId, date: utc('2025-09-02'), hours_worked: 4 },
        { userId: USER_A, wbsId, taskId: null, date: utc('2025-10-01'), hours_worked: 1 },
        { userId: USER_A, wbsId: otherWbsId, taskId: null, date: utc('2025-09-01'), hours_worked: 2 },
        { userId: USER_B, wbsId, taskId: null, date: utc('2025-09-01'), hours_worked: 3 },
      ],
    });
  });

  afterAll(async () => {
    await cleanupRecords();
    await global.prisma.projects.delete({ where: { id: projectId } }).catch(() => { });
    await global.prisma.users.deleteMany({ where: { id: { in: [USER_A, USER_B] } } }).catch(() => { });
  });

  const scope = () => ({ from: utc('2025-09-01'), to: utc('2025-09-30'), userIds: [USER_A] as string[] | null, wbsIds: [wbsId] });

  it('範囲（期間 × 人 × WBS）の中の作業実績を数える。タスクにだけ紐づく実績も、そのタスクの WBS の実績として数える', async () => {
    expect(await repository.countInScope(scope())).toBe(2);
    expect(await repository.countInScope({ ...scope(), userIds: null })).toBe(3);
    expect(await repository.countInScope({ ...scope(), wbsIds: [wbsId, otherWbsId] })).toBe(3);
  });

  it('範囲の中の作業実績を置き換え、範囲の外（ほかの人・ほかの WBS・期間の外）には触れない', async () => {
    const result = await repository.replaceInScope(scope(), [
      { userId: USER_A, wbsId, taskId, date: utc('2025-09-03'), hours: 7.5 },
      { userId: USER_A, wbsId, taskId: null, date: utc('2025-09-30'), hours: 2 },
    ]);

    expect(result).toEqual({ deletedCount: 2, createdCount: 2 });
    expect(await find()).toEqual([
      `${USER_A} 2025-09-01 wbs=other task=null 2h`,
      `${USER_A} 2025-09-03 wbs=main task=task 7.5h`,
      `${USER_A} 2025-09-30 wbs=main task=null 2h`,
      `${USER_A} 2025-10-01 wbs=main task=null 1h`,
      `${USER_B} 2025-09-01 wbs=main task=null 3h`,
    ]);
  });

  it('人を絞らない範囲では、全員の実績を置き換える', async () => {
    const result = await repository.replaceInScope({ ...scope(), userIds: null }, []);

    expect(result).toEqual({ deletedCount: 3, createdCount: 0 });
    expect(await find()).toEqual([`${USER_A} 2025-09-01 wbs=other task=null 2h`, `${USER_A} 2025-10-01 wbs=main task=null 1h`]);
  });

  it('同じ内容で繰り返しても、結果は変わらない', async () => {
    const records = [{ userId: USER_A, wbsId, taskId, date: utc('2025-09-03'), hours: 7.5 }];
    await repository.replaceInScope(scope(), records);
    const after = await find();

    const result = await repository.replaceInScope(scope(), records);

    expect(result).toEqual({ deletedCount: 1, createdCount: 1 });
    expect(await find()).toEqual(after);
  });

  it('範囲の外の作業実績が混じっていたら、何も書き込まない', async () => {
    const before = await find();

    await expect(
      repository.replaceInScope(scope(), [{ userId: USER_A, wbsId, taskId: null, date: utc('2025-10-02'), hours: 1 }])
    ).rejects.toThrow('範囲の外の作業実績は書き込めません');
    await expect(
      repository.replaceInScope(scope(), [{ userId: USER_B, wbsId, taskId: null, date: utc('2025-09-02'), hours: 1 }])
    ).rejects.toThrow('範囲の外の作業実績は書き込めません');
    await expect(
      repository.replaceInScope(scope(), [{ userId: USER_A, wbsId: otherWbsId, taskId: null, date: utc('2025-09-02'), hours: 1 }])
    ).rejects.toThrow('範囲の外の作業実績は書き込めません');
    expect(await find()).toEqual(before);
  });
});
