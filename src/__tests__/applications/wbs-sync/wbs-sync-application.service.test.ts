import { WbsSyncApplicationService } from '@/applications/wbs-sync/wbs-sync-application-service';
import { ExcelWbs, SyncErrorType, ValidationError } from '@/domains/wbs-sync/excel-wbs';
import type { IWbsRepository } from '@/applications/wbs/iwbs-repository';
import type { IExcelWbsRepository } from '@/applications/wbs-sync/iexcel-wbs-repository';
import type { ISyncLogRepository } from '@/applications/wbs-sync/isync-log-repository';
import type { IPhaseRepository } from '@/applications/phase/iphase-repository';
import type { IWbsAssigneeRepository } from '@/applications/wbs/iwbs-assignee-repository';
import type { ITaskRepository, SyncDiffBuckets, TaskSyncState } from '@/applications/task/itask-repository';
import type { ITaskDependencyRepository } from '@/applications/task-dependency/itask-dependency-repository';
import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import type { IConfirmedWbsImportService } from '@/applications/wbs-sync/confirmed-wbs-import-service';
import type { WbsImportDecision } from '@/applications/wbs-sync/wbs-import-decision';
import { BufferPlan } from '@/domains/buffer/buffer-plan';
import { Phase } from '@/domains/phase/phase';
import { PhaseCode } from '@/domains/phase/phase-code';
import { Task } from '@/domains/task/task';
import { TaskDependency } from '@/domains/task-dependency/task-dependency';
import { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import { WorkRecord } from '@/domains/work-record/work-record';
import type { ConfirmedImportChangesDto } from '@/types/wbs-import';

const WBS_ID = 1;
const PROJECT_ID = 'PJ-1';
const PHASE_NAME = '設計';

function makeExcelRow(overrides: Partial<ExcelWbs> = {}): ExcelWbs {
  return {
    ROW_NO: 1,
    PROJECT_ID,
    WBS_ID: 'D1-0001',
    PHASE: PHASE_NAME,
    ACTIVITY: '',
    TASK: 'タスク',
    TANTO: null,
    TANTO_REV: null,
    KIJUN_START_DATE: null,
    KIJUN_END_DATE: null,
    YOTEI_START_DATE: null,
    YOTEI_END_DATE: null,
    JISSEKI_START_DATE: null,
    JISSEKI_END_DATE: null,
    KIJUN_KOSU: null,
    YOTEI_KOSU: null,
    JISSEKI_KOSU: null,
    KIJUN_KOSU_BUFFER: null,
    STATUS: null,
    BIKO: null,
    PROGRESS_RATE: null,
    ...overrides,
  };
}

describe('WbsSyncApplicationService', () => {
  let wbsRepository: jest.Mocked<IWbsRepository>;
  let excelWbsRepository: jest.Mocked<IExcelWbsRepository>;
  let syncLogRepository: jest.Mocked<ISyncLogRepository>;
  let phaseRepository: jest.Mocked<IPhaseRepository>;
  let wbsAssigneeRepository: jest.Mocked<IWbsAssigneeRepository>;
  let taskRepository: jest.Mocked<ITaskRepository>;
  let taskDependencyRepository: jest.Mocked<ITaskDependencyRepository>;
  let bufferPlanRepository: jest.Mocked<IBufferPlanRepository>;
  let confirmedImportService: jest.Mocked<IConfirmedWbsImportService>;
  let service: WbsSyncApplicationService;

  // applySyncDiff に渡されたバケット／context を取り出すヘルパ
  const lastBuckets = (): SyncDiffBuckets =>
    (taskRepository.applySyncDiff as jest.Mock).mock.calls.at(-1)![1];
  const lastContext = () =>
    (taskRepository.applySyncDiff as jest.Mock).mock.calls.at(-1)![3];

  beforeEach(() => {
    wbsRepository = { findById: jest.fn() } as unknown as jest.Mocked<IWbsRepository>;
    excelWbsRepository = { findByWbsName: jest.fn() } as unknown as jest.Mocked<IExcelWbsRepository>;
    syncLogRepository = { recordSync: jest.fn() } as unknown as jest.Mocked<ISyncLogRepository>;
    phaseRepository = { findByWbsId: jest.fn() } as unknown as jest.Mocked<IPhaseRepository>;
    wbsAssigneeRepository = { findByWbsId: jest.fn() } as unknown as jest.Mocked<IWbsAssigneeRepository>;
    taskRepository = {
      findSyncStateByWbsId: jest.fn().mockResolvedValue([]),
      findActiveByWbsId: jest.fn().mockResolvedValue([]),
      findIncludingDeletedByWbsId: jest.fn().mockResolvedValue([]),
      applySyncDiff: jest.fn().mockResolvedValue({ syncLogId: 1 }),
      replaceAllTasks: jest.fn().mockResolvedValue({ deleted: 0, added: 0 }),
    } as unknown as jest.Mocked<ITaskRepository>;
    taskDependencyRepository = {
      findByWbsId: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<ITaskDependencyRepository>;
    bufferPlanRepository = {
      findByWbsId: jest.fn().mockResolvedValue(null),
    } as unknown as jest.Mocked<IBufferPlanRepository>;
    confirmedImportService = { preview: jest.fn(), execute: jest.fn() };

    // 既定のスタブ
    (wbsRepository.findById as jest.Mock).mockResolvedValue({ id: WBS_ID, name: 'WBS-A' });
    (phaseRepository.findByWbsId as jest.Mock).mockResolvedValue([
      Phase.createFromDb({ id: 10, name: PHASE_NAME, code: new PhaseCode('D1'), seq: 1 }),
    ]);
    (wbsAssigneeRepository.findByWbsId as jest.Mock).mockResolvedValue([]);

    service = new WbsSyncApplicationService(
      wbsRepository,
      excelWbsRepository,
      syncLogRepository,
      phaseRepository,
      wbsAssigneeRepository,
      taskRepository,
      taskDependencyRepository,
      bufferPlanRepository,
      confirmedImportService,
    );
  });

  function stubExcel(rows: ExcelWbs[]) {
    (excelWbsRepository.findByWbsName as jest.Mock).mockResolvedValue(rows);
  }
  /** 今のタスク（名前などは Excel の行の既定値と同じ） */
  function makeTask(id: number, taskNo: string, overrides: Partial<Parameters<typeof Task.createFromDb>[0]> = {}): Task {
    return Task.createFromDb({
      id,
      taskNo: TaskNo.reconstruct(taskNo),
      wbsId: WBS_ID,
      name: 'タスク',
      status: new TaskStatus({ status: 'NOT_STARTED' }),
      phaseId: 10,
      periods: [],
      ...overrides,
    });
  }
  /** 今のタスクの状態。有効なタスクは findActiveByWbsId でも返す */
  function stubState(state: TaskSyncState[], tasks = state.map((s) => makeTask(s.id, s.taskNo))) {
    (taskRepository.findSyncStateByWbsId as jest.Mock).mockResolvedValue(state);
    (taskRepository.findIncludingDeletedByWbsId as jest.Mock).mockResolvedValue(tasks);
    (taskRepository.findActiveByWbsId as jest.Mock).mockResolvedValue(
      tasks.filter((task) => state.some((s) => s.id === task.id && !s.isDeleted))
    );
  }

  it('新規タスクは toCreate に振り分けられ addedCount に計上される', async () => {
    stubExcel([
      makeExcelRow({ WBS_ID: 'D1-0001' }),
      makeExcelRow({ WBS_ID: 'D1-0002', ROW_NO: 2 }),
    ]);
    stubState([]);

    const result = await service.syncDiff(WBS_ID);

    expect(taskRepository.applySyncDiff).toHaveBeenCalledTimes(1);
    const buckets = lastBuckets();
    expect(buckets.toCreate.map((t) => t.taskNo.getValue())).toEqual(['D1-0001', 'D1-0002']);
    expect(buckets.toUpdate).toHaveLength(0);
    expect(buckets.toSoftDeleteIds).toHaveLength(0);
    expect(result.success).toBe(true);
    expect(result.addedCount).toBe(2);
    expect(result.updatedCount).toBe(0);
    expect(result.deletedCount).toBe(0);
    expect(result.recordCount).toBe(2);
    // 成功時は applySyncDiff の context 内で SyncLog を採番・記録する（recordSyncは呼ばない）
    expect(syncLogRepository.recordSync).not.toHaveBeenCalled();
    const ctx = lastContext();
    expect(ctx.syncLogData).toEqual(
      expect.objectContaining({ syncStatus: 'SUCCESS', addedCount: 2, recordCount: 2 }),
    );
    // 新規2件分のスナップショット入力（taskIdはnull＝create後にtaskNoで解決）
    expect(ctx.snapshotInputs).toHaveLength(2);
    expect(ctx.snapshotInputs.every((s: { taskId: number | null; isRemoved: boolean }) => s.taskId === null && !s.isRemoved)).toBe(true);
  });

  it('存続タスクは toUpdate に振り分けられ id を保持する', async () => {
    stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
    stubState([{ id: 99, taskNo: 'D1-0001', isDeleted: false }]);

    const result = await service.syncDiff(WBS_ID);

    const buckets = lastBuckets();
    expect(buckets.toCreate).toHaveLength(0);
    expect(buckets.toUpdate).toHaveLength(1);
    expect(buckets.toUpdate[0].id).toBe(99);
    expect(buckets.toUpdate[0].taskNo.getValue()).toBe('D1-0001');
    expect(buckets.toSoftDeleteIds).toHaveLength(0);
    expect(result.updatedCount).toBe(1);
  });

  it('Excelから消えた有効タスクは toSoftDeleteIds に入る', async () => {
    stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
    stubState([
      { id: 1, taskNo: 'D1-0001', isDeleted: false },
      { id: 2, taskNo: 'D1-0099', isDeleted: false }, // Excelに無い
    ]);

    const result = await service.syncDiff(WBS_ID, { confirmedDeletedTaskNos: ['D1-0099'] });

    const buckets = lastBuckets();
    expect(buckets.toSoftDeleteIds).toEqual([2]);
    expect(result.deletedCount).toBe(1);
    expect(result.updatedCount).toBe(1);
  });

  it('既にtombstoneのタスクは（Excelに無くても）削除に二重計上しない', async () => {
    stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
    stubState([
      { id: 1, taskNo: 'D1-0001', isDeleted: false },
      { id: 2, taskNo: 'D1-0099', isDeleted: true }, // 既に論理削除済み
    ]);

    const result = await service.syncDiff(WBS_ID);

    expect(lastBuckets().toSoftDeleteIds).toEqual([]);
    expect(result.deletedCount).toBe(0);
  });

  it('tombstoneのtaskNoが再登場したら revive（toUpdate）になり削除にはならない', async () => {
    stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
    stubState([{ id: 5, taskNo: 'D1-0001', isDeleted: true }]);

    const result = await service.syncDiff(WBS_ID);

    const buckets = lastBuckets();
    expect(buckets.toUpdate).toHaveLength(1);
    expect(buckets.toUpdate[0].id).toBe(5);
    expect(buckets.toSoftDeleteIds).toHaveLength(0);
    expect(result.updatedCount).toBe(1);
    expect(result.deletedCount).toBe(0);
  });

  it('snapshotInputs：存続はtaskId付き(isRemoved=false)、消失はtombstone(isRemoved=true)', async () => {
    stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
    stubState([
      { id: 1, taskNo: 'D1-0001', isDeleted: false },
      { id: 2, taskNo: 'D1-0099', isDeleted: false }, // Excelに無い → tombstone
    ]);

    await service.syncDiff(WBS_ID, { confirmedDeletedTaskNos: ['D1-0099'] });

    const inputs = lastContext().snapshotInputs as Array<{
      taskId: number | null;
      taskNo: string;
      isRemoved: boolean;
    }>;
    const active = inputs.find((s) => s.taskNo === 'D1-0001')!;
    const tombstone = inputs.find((s) => s.taskNo === 'D1-0099')!;
    expect(active.taskId).toBe(1);
    expect(active.isRemoved).toBe(false);
    expect(tombstone.taskId).toBe(2);
    expect(tombstone.isRemoved).toBe(true);
  });

  it('事前検証でエラーがあれば applySyncDiff を呼ばず FAILED で返す（原子性）', async () => {
    stubExcel([
      makeExcelRow({ WBS_ID: 'D1-0001' }),
      makeExcelRow({ WBS_ID: 'D1-0002', ROW_NO: 2, PHASE: '' }), // フェーズ必須エラー
    ]);
    stubState([]);

    const result = await service.syncDiff(WBS_ID);

    expect(taskRepository.applySyncDiff).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(result.addedCount).toBe(0);
    expect(result.errorDetails).toBeDefined();
    expect(syncLogRepository.recordSync).toHaveBeenCalledWith(
      expect.objectContaining({ syncStatus: 'FAILED' }),
    );
  });

  it('Excel内に重複したタスクNoがあると事前検証で失敗し applySyncDiff を呼ばない', async () => {
    stubExcel([
      makeExcelRow({ WBS_ID: 'D1-0001', ROW_NO: 1 }),
      makeExcelRow({ WBS_ID: 'D1-0002', ROW_NO: 3 }),
      makeExcelRow({ WBS_ID: 'D1-0001', ROW_NO: 5 }), // 重複
    ]);
    stubState([]);

    const result = await service.syncDiff(WBS_ID);

    expect(taskRepository.applySyncDiff).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    const errors = (result.errorDetails as { validationErrors: ValidationError[] })
      .validationErrors;
    const dup = errors.find((e) => e.field === 'taskNo' && e.taskNo === 'D1-0001');
    expect(dup).toBeDefined();
    expect(dup!.message).toContain('重複');
    expect(dup!.message).toContain('1, 5'); // 重複行番号が特定できる
    expect(syncLogRepository.recordSync).toHaveBeenCalledWith(
      expect.objectContaining({ syncStatus: 'FAILED' }),
    );
  });

  it('存在しない担当者は検証エラー（field=assignee）になる', async () => {
    stubExcel([makeExcelRow({ TANTO: '存在しない担当者' })]);
    stubState([]);

    const result = await service.syncDiff(WBS_ID);

    expect(result.success).toBe(false);
    const errors = (result.errorDetails as { validationErrors: ValidationError[] })
      .validationErrors;
    expect(errors).toHaveLength(1);
    expect(errors[0].field).toBe('assignee');
    expect(errors[0].value).toBe('存在しない担当者');
  });

  it('PROGRESS_RATE のクランプと STATUS のマッピングがドメインに反映される', async () => {
    stubExcel([
      makeExcelRow({ WBS_ID: 'D1-0001', PROGRESS_RATE: 150, STATUS: '完了' }),
      makeExcelRow({ WBS_ID: 'D1-0002', ROW_NO: 2, PROGRESS_RATE: -10, STATUS: '着手中' }),
    ]);
    stubState([]);

    await service.syncDiff(WBS_ID);

    const [t1, t2] = lastBuckets().toCreate;
    expect(t1.progressRate).toBe(100);
    expect(t1.status.status).toBe('COMPLETED');
    expect(t2.progressRate).toBe(0);
    expect(t2.status.status).toBe('IN_PROGRESS');
  });

  it('snapshotInputs に工数・単価・実績日・進捗率が時点データとして入る', async () => {
    (wbsAssigneeRepository.findByWbsId as jest.Mock).mockResolvedValue([
      { id: 7, userName: '田中', getCostPerHour: () => 4000 },
    ]);
    stubExcel([
      makeExcelRow({
        TANTO: '田中',
        KIJUN_START_DATE: new Date('2025-05-01'),
        KIJUN_END_DATE: new Date('2025-05-31'),
        KIJUN_KOSU: 10,
        YOTEI_START_DATE: new Date('2025-06-01'),
        YOTEI_END_DATE: new Date('2025-06-30'),
        YOTEI_KOSU: 20,
        JISSEKI_START_DATE: new Date('2025-06-02'),
        JISSEKI_END_DATE: new Date('2025-06-20'),
        PROGRESS_RATE: 55,
      }),
    ]);
    stubState([]);

    await service.syncDiff(WBS_ID);

    const input = lastContext().snapshotInputs[0];
    expect(input).toEqual(
      expect.objectContaining({
        taskNo: 'D1-0001',
        progressRate: 55,
        plannedManHours: 20,
        baseManHours: 10,
        costPerHour: 4000,
        plannedStart: new Date('2025-06-01'),
        plannedEnd: new Date('2025-06-30'),
        baseStart: new Date('2025-05-01'),
        baseEnd: new Date('2025-05-31'),
        actualStart: new Date('2025-06-02'),
        actualEnd: new Date('2025-06-20'),
        isRemoved: false,
      }),
    );
  });

  it('YOTEI期間が無い場合 plannedManHours は KIJUN 工数にフォールバックし、担当者未設定はデフォルト単価になる', async () => {
    stubExcel([
      makeExcelRow({
        TANTO: null,
        KIJUN_START_DATE: new Date('2025-05-01'),
        KIJUN_END_DATE: new Date('2025-05-31'),
        KIJUN_KOSU: 12,
      }),
    ]);
    stubState([]);

    await service.syncDiff(WBS_ID);

    const input = lastContext().snapshotInputs[0];
    expect(input.plannedManHours).toBe(12); // KIJUNへフォールバック
    expect(input.baseManHours).toBe(12);
    expect(input.plannedStart).toBeNull();
    expect(input.costPerHour).toBe(5000); // デフォルト単価
  });

  it('revive されたタスクも snapshotInputs に taskId 付き（isRemoved=false）で含まれる', async () => {
    stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
    stubState([{ id: 5, taskNo: 'D1-0001', isDeleted: true }]);

    await service.syncDiff(WBS_ID);

    const inputs = lastContext().snapshotInputs as Array<{
      taskId: number | null;
      taskNo: string;
      isRemoved: boolean;
    }>;
    const revived = inputs.find((s) => s.taskNo === 'D1-0001')!;
    expect(revived.taskId).toBe(5);
    expect(revived.isRemoved).toBe(false);
  });

  it('WBSが存在しない場合は throw せず errorDetails を返す（Excelへアクセスしない）', async () => {
    (wbsRepository.findById as jest.Mock).mockResolvedValue(null);

    const result = await service.syncDiff(WBS_ID);

    expect(result.success).toBe(false);
    expect(result.errorDetails).toEqual({ message: 'WBSが見つかりません' });
    expect(excelWbsRepository.findByWbsName).not.toHaveBeenCalled();
  });

  it('Excelデータが0件なら VALIDATION_ERROR の SyncError を投げ FAILED ログを残す', async () => {
    stubExcel([]);
    stubState([]);

    await expect(service.syncDiff(WBS_ID)).rejects.toMatchObject({
      name: 'SyncError',
      type: SyncErrorType.VALIDATION_ERROR, // 接続エラーへ誤分類しない
    });
    expect(taskRepository.applySyncDiff).not.toHaveBeenCalled();
    expect(syncLogRepository.recordSync).toHaveBeenCalledWith(
      expect.objectContaining({ syncStatus: 'FAILED' }),
    );
  });

  it('applySyncDiff が失敗したら FAILED ログを記録し SyncError(TRANSACTION_ERROR) を投げる', async () => {
    stubExcel([makeExcelRow()]);
    stubState([]);
    (taskRepository.applySyncDiff as jest.Mock).mockRejectedValue(new Error('DB接続断'));

    await expect(service.syncDiff(WBS_ID)).rejects.toMatchObject({
      name: 'SyncError',
      type: SyncErrorType.TRANSACTION_ERROR,
    });
    expect(syncLogRepository.recordSync).toHaveBeenCalledWith(
      expect.objectContaining({
        syncStatus: 'FAILED',
        errorDetails: expect.objectContaining({ message: 'DB接続断' }),
      }),
    );
  });

  describe('プレビューで確認していない削除', () => {
    const unconfirmed = {
      message: expect.stringContaining('プレビューで確認していない削除'),
      unconfirmedDeletedTaskNos: ['D1-0099'],
    };

    beforeEach(() => {
      stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
      stubState([
        { id: 1, taskNo: 'D1-0001', isDeleted: false },
        { id: 2, taskNo: 'D1-0098', isDeleted: false }, // プレビューで確認済み
        { id: 3, taskNo: 'D1-0099', isDeleted: false }, // プレビューの後に増えた
      ]);
    });

    it('差分：確認していない削除が1件でもあれば、何も取り込まずに失敗を記録する', async () => {
      const result = await service.syncDiff(WBS_ID, { confirmedDeletedTaskNos: ['D1-0098'] });

      expect(result.success).toBe(false);
      expect(result.errorDetails).toEqual(unconfirmed);
      expect(taskRepository.applySyncDiff).not.toHaveBeenCalled();
      expect(syncLogRepository.recordSync).toHaveBeenCalledWith(
        expect.objectContaining({ syncStatus: 'FAILED', addedCount: 0, updatedCount: 0, deletedCount: 0 }),
      );
    });

    it('洗い替え：Excelにないタスクを確認していなければ、何も取り込まずに失敗を記録する', async () => {
      const result = await service.replaceAll(WBS_ID, { confirmedDeletedTaskNos: ['D1-0098'] });

      expect(result.success).toBe(false);
      expect(result.errorDetails).toEqual(unconfirmed);
      expect(taskRepository.replaceAllTasks).not.toHaveBeenCalled();
      expect(syncLogRepository.recordSync).toHaveBeenCalledWith(
        expect.objectContaining({ syncStatus: 'FAILED' }),
      );
    });

    it('確認済みの削除の指定がない場合は、確認していないものとして扱う', async () => {
      const result = await service.syncDiff(WBS_ID);

      expect(result.success).toBe(false);
      expect(result.errorDetails).toEqual(
        expect.objectContaining({ unconfirmedDeletedTaskNos: ['D1-0098', 'D1-0099'] }),
      );
    });

    it('確認したタスクがすでになくなっていても、残りの確認済みの削除は実行する', async () => {
      const result = await service.syncDiff(WBS_ID, {
        confirmedDeletedTaskNos: ['D1-0097', 'D1-0098', 'D1-0099'],
      });

      expect(result.success).toBe(true);
      expect(lastBuckets().toSoftDeleteIds).toEqual([2, 3]);
    });
  });

  describe('内容の要約（プレビューと同じ数え方）', () => {
    const rows = [
      makeExcelRow({ WBS_ID: 'D1-0001' }), // 変更なし
      makeExcelRow({ WBS_ID: 'D1-0002', ROW_NO: 2, TASK: '名前を変えた' }), // 変更
      makeExcelRow({ WBS_ID: 'D1-0003', ROW_NO: 3 }), // 追加（論理削除済みからの復活）
      makeExcelRow({ WBS_ID: 'D1-0004', ROW_NO: 4 }), // 追加
    ];
    const state = [
      { id: 1, taskNo: 'D1-0001', isDeleted: false },
      { id: 2, taskNo: 'D1-0002', isDeleted: false },
      { id: 3, taskNo: 'D1-0003', isDeleted: true },
      { id: 5, taskNo: 'D1-0005', isDeleted: false }, // 削除
    ];
    const summary = { addedCount: 2, changedCount: 1, unchangedCount: 1, deletedCount: 1 };
    const options = { confirmedDeletedTaskNos: ['D1-0005'] };

    beforeEach(() => {
      stubExcel(rows);
      stubState(state);
    });

    it('プレビュー・差分・洗い替えのどれでも同じ件数になる', async () => {
      const preview = await service.previewImport(WBS_ID, 'diff');

      expect(preview.success && preview.data.changes?.summary).toEqual(summary);
      expect((await service.syncDiff(WBS_ID, options)).summary).toEqual(summary);
      expect((await service.replaceAll(WBS_ID, options)).summary).toEqual(summary);
    });
  });

  describe('previewImport（プレビュー）', () => {
    const previewChanges = async (mode: 'diff' | 'replace' = 'diff') => {
      const result = await service.previewImport(WBS_ID, mode);
      if (!result.success) throw new Error(result.error);
      if (!result.data.changes) throw new Error('changes がない');
      return result.data.changes;
    };

    it('追加・変更・削除されるタスクと工数の増減を返し、DBは変更しない', async () => {
      stubExcel([
        makeExcelRow({
          WBS_ID: 'D1-0001',
          YOTEI_START_DATE: new Date('2026-01-01'),
          YOTEI_END_DATE: new Date('2026-01-31'),
          YOTEI_KOSU: 20,
        }),
        makeExcelRow({
          WBS_ID: 'D1-0002',
          ROW_NO: 2,
          TASK: '新しい作業',
          KIJUN_START_DATE: new Date('2026-01-01'),
          KIJUN_END_DATE: new Date('2026-01-31'),
          KIJUN_KOSU: 8,
        }),
      ]);
      stubState([
        { id: 1, taskNo: 'D1-0001', isDeleted: false },
        { id: 2, taskNo: 'D1-0099', isDeleted: false },
      ]);

      const changes = await previewChanges();

      expect(changes.added).toEqual([
        { taskNo: 'D1-0002', name: '新しい作業', phaseName: PHASE_NAME, plannedManHours: 0, isRevived: false },
      ]);
      expect(changes.changed).toEqual([
        { taskNo: 'D1-0001', name: 'タスク', phaseName: PHASE_NAME, plannedManHours: 20, changedFields: ['plan'] },
      ]);
      expect(changes.deleted.map((task) => task.taskNo)).toEqual(['D1-0099']);
      expect(changes.plannedManHours).toEqual({ before: 0, after: 20 });
      expect(changes.baselineManHours).toEqual({ before: 0, after: 8 });
      expect(changes.replaceImpact).toBeNull();
      expect(taskRepository.applySyncDiff).not.toHaveBeenCalled();
      expect(taskRepository.replaceAllTasks).not.toHaveBeenCalled();
      expect(syncLogRepository.recordSync).not.toHaveBeenCalled();
    });

    it('削除されるタスクの作業実績の時間と、依存関係の有無を返す', async () => {
      const workRecord = (id: number, manHours: number) =>
        WorkRecord.createFromDb({
          id,
          userId: 'u1',
          taskId: 2,
          startDate: new Date('2026-01-05'),
          endDate: new Date('2026-01-05'),
          manHours,
        });
      stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
      stubState(
        [
          { id: 1, taskNo: 'D1-0001', isDeleted: false },
          { id: 2, taskNo: 'D1-0002', isDeleted: false },
          { id: 3, taskNo: 'D1-0003', isDeleted: false },
        ],
        [
          makeTask(1, 'D1-0001'),
          makeTask(2, 'D1-0002', { workRecords: [workRecord(1, 3), workRecord(2, 4.5)] }),
          makeTask(3, 'D1-0003', { workRecords: [] }),
        ]
      );
      (taskDependencyRepository.findByWbsId as jest.Mock).mockResolvedValue([
        TaskDependency.create({ predecessorTaskId: 1, successorTaskId: 3, wbsId: WBS_ID }),
      ]);

      const { deleted } = await previewChanges();

      expect(taskDependencyRepository.findByWbsId).toHaveBeenCalledWith(WBS_ID);
      expect(deleted.map(({ taskNo, workRecordHours, hasDependencies }) => [taskNo, workRecordHours, hasDependencies])).toEqual([
        ['D1-0002', 7.5, false],
        ['D1-0003', 0, true],
      ]);
    });

    it('システムで削除したタスクがExcelに残っていれば、復活として示す', async () => {
      stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
      stubState([{ id: 1, taskNo: 'D1-0001', isDeleted: true }]);

      const { added } = await previewChanges();

      expect(added).toEqual([expect.objectContaining({ taskNo: 'D1-0001', isRevived: true })]);
    });

    it('タスクNoの付け替えの疑いと、形式から外れるタスクNoを返す', async () => {
      stubExcel([makeExcelRow({ WBS_ID: 'D1-10', TASK: '設計書作成' })]);
      stubState(
        [{ id: 1, taskNo: 'D1-0001', isDeleted: false }],
        [makeTask(1, 'D1-0001', { name: '設計書作成' })]
      );

      const changes = await previewChanges();

      expect(changes.renumberedTasks).toEqual([
        { name: '設計書作成', phaseName: PHASE_NAME, deletedTaskNo: 'D1-0001', addedTaskNo: 'D1-10' },
      ]);
      expect(changes.irregularTaskNos).toEqual(['D1-10']);
    });

    it('洗い替えでは、失われるもの（論理削除済みを含むタスク・作業実績の紐付け・依存関係）の件数を返す', async () => {
      stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
      stubState(
        [
          { id: 1, taskNo: 'D1-0001', isDeleted: false },
          { id: 2, taskNo: 'D1-0002', isDeleted: true },
        ],
        [1, 2].map((id) =>
          makeTask(id, `D1-000${id}`, {
            workRecords: [
              WorkRecord.createFromDb({
                id,
                userId: 'u1',
                taskId: id,
                startDate: new Date('2026-01-05'),
                endDate: new Date('2026-01-05'),
                manHours: 1,
              }),
            ],
          })
        )
      );
      (taskDependencyRepository.findByWbsId as jest.Mock).mockResolvedValue([
        TaskDependency.create({ predecessorTaskId: 1, successorTaskId: 2, wbsId: WBS_ID }),
      ]);

      const changes = await previewChanges('replace');

      expect(changes.replaceImpact).toEqual({ taskCount: 2, workRecordCount: 2, dependencyCount: 1 });
    });

    it('取り込めない行があれば、行番号と理由だけを返す（差分は出さない）', async () => {
      stubExcel([
        makeExcelRow({ WBS_ID: 'D1-0001' }),
        makeExcelRow({ WBS_ID: 'D1-0002', ROW_NO: 2, TANTO: '存在しない担当者' }),
      ]);

      const result = await service.previewImport(WBS_ID, 'diff');

      expect(result).toEqual({
        success: true,
        data: {
          mode: 'diff',
          recordCount: 2,
          validationErrors: [
            { rowNumber: 2, taskNo: 'D1-0002', message: '担当者「存在しない担当者」が見つかりません' },
          ],
          changes: null,
        },
      });
    });

    it('WBSがない・Excel側にデータがない・取得に失敗した場合は、throw せずエラーを返す', async () => {
      (wbsRepository.findById as jest.Mock).mockResolvedValueOnce(null);
      await expect(service.previewImport(WBS_ID, 'diff')).resolves.toEqual({
        success: false,
        error: 'WBSが見つかりません',
      });

      stubExcel([]);
      await expect(service.previewImport(WBS_ID, 'diff')).resolves.toEqual({
        success: false,
        error: 'Excel側のデータが見つかりません',
      });

      (excelWbsRepository.findByWbsName as jest.Mock).mockRejectedValue(new Error('接続できない'));
      await expect(service.previewImport(WBS_ID, 'diff')).resolves.toEqual({
        success: false,
        error: 'Excel側のデータ取得に失敗しました',
      });
    });
  });

  describe('replaceAll（洗い替え）の事前検証', () => {
    it('Excel内に重複したタスクNoがあると replaceAllTasks を呼ばず FAILED で返す', async () => {
      stubExcel([
        makeExcelRow({ WBS_ID: 'D1-0001', ROW_NO: 1 }),
        makeExcelRow({ WBS_ID: 'D1-0001', ROW_NO: 2 }), // 重複
      ]);

      const result = await service.replaceAll(WBS_ID);

      expect(taskRepository.replaceAllTasks).not.toHaveBeenCalled();
      expect(result.success).toBe(false);
      const errors = (result.errorDetails as { validationErrors: ValidationError[] })
        .validationErrors;
      expect(errors.some((e) => e.field === 'taskNo' && e.message.includes('重複'))).toBe(true);
      expect(syncLogRepository.recordSync).toHaveBeenCalledWith(
        expect.objectContaining({ syncStatus: 'FAILED' }),
      );
    });
  });

  describe('バッファ計画の確定後', () => {
    const planOf = (confirmed: boolean) =>
      BufferPlan.createFromDb({
        id: 1,
        wbsId: WBS_ID,
        items: [],
        confirmation: confirmed
          ? { initialBacHours: 100, initialBacAmount: 500000, hourlyRate: 5000, rateMethod: 'AVERAGE_RATE' }
          : null,
        version: 1,
      });
    const decision: WbsImportDecision = { planVersion: 1, additions: [], planChange: null, acceptsShortage: false };
    const options = { decision, confirmedDeletedTaskNos: ['D1-0009'], executedBy: 'pm-1' };
    const summary = { addedCount: 1, changedCount: 2, unchangedCount: 3, deletedCount: 1 };

    beforeEach(() => {
      stubExcel([makeExcelRow({ WBS_ID: 'D1-0001' })]);
      stubState([]);
      bufferPlanRepository.findByWbsId.mockResolvedValue(planOf(true));
      confirmedImportService.execute.mockResolvedValue({ success: true, data: summary });
    });
    const expectNothingImported = () => {
      expect(taskRepository.applySyncDiff).not.toHaveBeenCalled();
      expect(taskRepository.replaceAllTasks).not.toHaveBeenCalled();
      expect(confirmedImportService.execute).not.toHaveBeenCalled();
    };

    it('洗い替えは、プレビューも実行も受け付けず、Excelにもアクセスしない', async () => {
      const message = 'バッファ計画を確定したWBSには、洗い替えでインポートできません。差分のインポートを使ってください';

      const result = await service.replaceAll(WBS_ID);

      expect(result.success).toBe(false);
      expect(result.errorDetails).toEqual({ message });
      await expect(service.previewImport(WBS_ID, 'replace')).resolves.toEqual({ success: false, error: message });
      expect(excelWbsRepository.findByWbsName).not.toHaveBeenCalled();
      expectNothingImported();
    });

    it('差分のプレビューは、確定後のルールの内容を返す', async () => {
      const confirmedChanges = { planVersion: 1 } as ConfirmedImportChangesDto;
      confirmedImportService.preview.mockResolvedValue({ success: true, data: confirmedChanges });

      await expect(service.previewImport(WBS_ID, 'diff')).resolves.toEqual({
        success: true,
        data: { mode: 'diff', recordCount: 1, validationErrors: [], changes: null, confirmedChanges },
      });
      const [{ wbsId, plan, source }] = confirmedImportService.preview.mock.calls[0];
      expect([wbsId, plan.version]).toEqual([WBS_ID, 1]);
      expect(source.tasks.map((task) => task.taskNo.getValue())).toEqual(['D1-0001']);
    });

    it('差分のプレビューで、取り込めない行があれば、確定後のルールの内容は出さない', async () => {
      stubExcel([makeExcelRow({ WBS_ID: 'D1-0001', TANTO: '存在しない担当者' })]);

      const result = await service.previewImport(WBS_ID, 'diff');

      expect(result.success && result.data.validationErrors).toHaveLength(1);
      expect(confirmedImportService.preview).not.toHaveBeenCalled();
    });

    it('差分は、プレビューで決めた内容と実行者を渡して、確定後のルールで取り込む', async () => {
      const result = await service.syncDiff(WBS_ID, options);

      expect(result).toMatchObject({ success: true, recordCount: 1, summary, addedCount: 1, updatedCount: 2, deletedCount: 1 });
      expect(confirmedImportService.execute).toHaveBeenCalledWith(
        expect.objectContaining({ wbsId: WBS_ID }),
        { decision, deletedTaskNos: ['D1-0009'], executedBy: 'pm-1', projectId: PROJECT_ID, recordCount: 1 }
      );
      expect(taskRepository.applySyncDiff).not.toHaveBeenCalled();
      expect(syncLogRepository.recordSync).not.toHaveBeenCalled(); // 成功のログは、取り込みと同じトランザクションで残す
    });

    it('ルールに反して取り込めなければ、理由を返して失敗のログを残す', async () => {
      confirmedImportService.execute.mockResolvedValue({ success: false, error: '未使用の枠を超えています' });

      const result = await service.syncDiff(WBS_ID, options);

      expect(result).toMatchObject({ success: false, errorDetails: { message: '未使用の枠を超えています' } });
      expect(syncLogRepository.recordSync).toHaveBeenCalledWith(expect.objectContaining({ syncStatus: 'FAILED' }));
    });

    it('取り込めない行があれば、確定前と同じく何も取り込まない', async () => {
      stubExcel([makeExcelRow({ WBS_ID: 'D1-0001', TANTO: '存在しない担当者' })]);

      expect((await service.syncDiff(WBS_ID, options)).errorDetails).toHaveProperty('validationErrors');
      expectNothingImported();
    });

    it.each([
      ['確定した', true, {}],
      ['確定を取り消した', false, options],
    ])('プレビューの後に%s場合は、プレビューと違う取り込みになるため中止する', async (_, isConfirmed, importOptions) => {
      bufferPlanRepository.findByWbsId.mockResolvedValue(planOf(isConfirmed));

      const result = await service.syncDiff(WBS_ID, importOptions);

      expect(result).toMatchObject({
        success: false,
        errorDetails: { message: expect.stringContaining('もう一度プレビューを確認してから') },
      });
      expectNothingImported();
    });

    it('計画中（確定の取り消し後を含む）なら、これまでどおり取り込める', async () => {
      bufferPlanRepository.findByWbsId.mockResolvedValue(planOf(false));

      expect((await service.syncDiff(WBS_ID)).success).toBe(true);
      expect(taskRepository.applySyncDiff).toHaveBeenCalledTimes(1);
      expect(confirmedImportService.execute).not.toHaveBeenCalled();
    });
  });
});
