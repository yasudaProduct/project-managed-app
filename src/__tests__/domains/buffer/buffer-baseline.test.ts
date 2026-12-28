import { resolveBaselines, type BufferSourceTask } from '@/domains/buffer/buffer-baseline';

/** 確定時の基準の補完（docs/specs/15-buffer.md 6章「単位とタイミング」） */
describe('resolveBaselines', () => {
  const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
  const schedule = (start: string, end: string, manHours: number | null) => ({
    startDate: d(start),
    endDate: d(end),
    manHours,
  });
  const task = (taskId: number, override: Partial<BufferSourceTask>): BufferSourceTask => ({
    taskId,
    taskNo: `D1-000${taskId}`,
    name: `タスク${taskId}`,
    phaseId: 1,
    costPerHour: 5000,
    baseline: null,
    plan: null,
    ...override,
  });

  it('基準があるタスクは、基準工数をそのまま使い、補完しない', () => {
    const result = resolveBaselines([
      task(1, { baseline: schedule('2026-10-01', '2026-10-05', 40), plan: schedule('2026-10-02', '2026-10-09', 60) }),
    ]);

    expect(result.baselineTasks).toEqual([
      { taskId: 1, taskNo: 'D1-0001', phaseId: 1, baseManHours: 40, costPerHour: 5000 },
    ]);
    expect(result.fills).toEqual([]);
    expect(result.unplannedTasks).toEqual([]);
  });

  it('基準工数が明示的に 0h のタスクは、未設定とみなさない', () => {
    const result = resolveBaselines([
      task(1, { baseline: schedule('2026-10-01', '2026-10-05', 0), plan: schedule('2026-10-01', '2026-10-05', 60) }),
    ]);

    expect(result.baselineTasks[0].baseManHours).toBe(0);
    expect(result.fills).toEqual([]);
  });

  it('基準がないタスクは、予定の日程と工数を基準として補う', () => {
    const result = resolveBaselines([task(1, { plan: schedule('2026-10-02', '2026-10-09', 60) })]);

    expect(result.baselineTasks[0].baseManHours).toBe(60);
    expect(result.fills).toEqual([
      {
        taskId: 1,
        taskNo: 'D1-0001',
        name: 'タスク1',
        startDate: d('2026-10-02'),
        endDate: d('2026-10-09'),
        manHours: 60,
      },
    ]);
  });

  it('基準の日程だけがあるタスクは、日程を残して工数だけを予定から補う', () => {
    const result = resolveBaselines([
      task(1, { baseline: schedule('2026-10-01', '2026-10-05', null), plan: schedule('2026-10-02', '2026-10-09', 60) }),
    ]);

    expect(result.fills[0]).toMatchObject({
      startDate: d('2026-10-01'),
      endDate: d('2026-10-05'),
      manHours: 60,
    });
  });

  it('予定の工数が未入力なら、0h の基準として補う', () => {
    const result = resolveBaselines([task(1, { plan: schedule('2026-10-02', '2026-10-09', null) })]);

    expect(result.baselineTasks[0].baseManHours).toBe(0);
    expect(result.fills[0].manHours).toBe(0);
  });

  it('基準も予定もないタスクは、補えないタスクとして返す', () => {
    const unplanned = task(2, {});
    const result = resolveBaselines([task(1, { plan: schedule('2026-10-02', '2026-10-09', 60) }), unplanned]);

    expect(result.unplannedTasks).toEqual([unplanned]);
    expect(result.fills.map((fill) => fill.taskId)).toEqual([1]);
    expect(result.baselineTasks.map((t) => [t.taskId, t.baseManHours])).toEqual([
      [1, 60],
      [2, 0],
    ]);
  });
});
