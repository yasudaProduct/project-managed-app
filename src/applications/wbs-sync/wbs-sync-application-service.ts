import { injectable, inject } from 'inversify';
import { ExcelWbs, SyncResult, SyncError, SyncErrorType } from '@/domains/wbs-sync/excel-wbs';
import { buildWbsImportDiff } from '@/domains/wbs-sync/wbs-import-diff';
import type { WbsImportDiff } from '@/domains/wbs-sync/wbs-import-diff';
import type { BufferPlan } from '@/domains/buffer/buffer-plan';
import { Task } from '@/domains/task/task';
import type { IExcelWbsRepository } from '@/applications/wbs-sync/iexcel-wbs-repository';
import type { ISyncLogRepository } from '@/applications/wbs-sync/isync-log-repository';
import { SYMBOL } from '@/types/symbol';
import type { IPhaseRepository } from '@/applications/phase/iphase-repository';
import { WbsAssignee } from '@/domains/wbs/wbs-assignee';
import type { IWbsAssigneeRepository } from '@/applications/wbs/iwbs-assignee-repository';
import type { ITaskRepository, TaskSyncState, TaskProgressSnapshotInput } from '@/applications/task/itask-repository';
import { buildProgressSnapshotInput, DEFAULT_COST_PER_HOUR } from '@/applications/task/progress-snapshot-input-builder';
import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import type { ITaskDependencyRepository } from '@/applications/task-dependency/itask-dependency-repository';
import type { WbsImportChangesDto, WbsImportReplaceImpactDto } from '@/types/wbs-import';
import type { WbsSyncMode } from '@/types/wbs-sync-mode';
import type { IWbsRepository } from '../wbs/iwbs-repository';
import { buildImportSource } from './build-import-source';
import type { ImportSource } from './build-import-source';
import type { IConfirmedWbsImportService } from './confirmed-wbs-import-service';
import { WbsImportPreviewMapper } from './wbs-import-preview-mapper';
import type {
  IWbsSyncApplicationService,
  WbsImportOptions,
  WbsImportPreviewResult,
} from './iwbs-sync-application-service';

/** 洗い替えは、バッファ計画の確定後の記録（基準・取り崩しで作ったタスク）を守れないため受け付けない */
const REPLACE_REFUSED_AFTER_CONFIRMATION =
  'バッファ計画を確定したWBSには、洗い替えでインポートできません。差分のインポートを使ってください';

/** 確定の前と後では、差分の取り込み方が違う。プレビューで確認したときと状態が違えば、取り込まない */
const CONFIRMATION_CHANGED =
  'プレビューの後に、バッファ計画の確定の状態が変わりました。もう一度プレビューを確認してから実行してください';

/**
 * ExcelのWBSのインポート
 * タスク（WBS）の正はシステム。Excelは初回作成などの入力補助として取り込む（docs/plans/excel-wbs-import-as-input-aid.md）
 */
@injectable()
export class WbsSyncApplicationService implements IWbsSyncApplicationService {
  constructor(
    @inject(SYMBOL.IWbsRepository) private wbsRepository: IWbsRepository,
    @inject(SYMBOL.IExcelWbsRepository) private excelWbsRepository: IExcelWbsRepository,
    @inject(SYMBOL.ISyncLogRepository) private syncLogRepository: ISyncLogRepository,
    @inject(SYMBOL.IPhaseRepository) private phaseRepository: IPhaseRepository,
    @inject(SYMBOL.IWbsAssigneeRepository) private wbsAssigneeRepository: IWbsAssigneeRepository,
    @inject(SYMBOL.ITaskRepository) private taskRepository: ITaskRepository,
    @inject(SYMBOL.ITaskDependencyRepository) private taskDependencyRepository: ITaskDependencyRepository,
    @inject(SYMBOL.IBufferPlanRepository) private bufferPlanRepository: IBufferPlanRepository,
    @inject(SYMBOL.IConfirmedWbsImportService) private confirmedImportService: IConfirmedWbsImportService,
  ) { }

  /** 確定済みのバッファ計画。未確定（確定の取り消し後を含む）なら null */
  private async findConfirmedPlan(wbsId: number): Promise<BufferPlan | null> {
    const plan = await this.bufferPlanRepository.findByWbsId(wbsId);
    return plan?.status === 'CONFIRMED' ? plan : null;
  }

  // プレビュー（DBは変更しない）
  async previewImport(wbsId: number, mode: WbsSyncMode): Promise<WbsImportPreviewResult> {
    const wbs = await this.wbsRepository.findById(wbsId);
    if (!wbs) {
      return { success: false, error: 'WBSが見つかりません' };
    }
    const confirmedPlan = await this.findConfirmedPlan(wbsId);
    if (confirmedPlan && mode === 'replace') {
      return { success: false, error: REPLACE_REFUSED_AFTER_CONFIRMATION };
    }

    let excelData: ExcelWbs[];
    try {
      excelData = await this.fetchExcelData(wbs.name);
    } catch (error) {
      if (error instanceof SyncError) {
        return { success: false, error: error.message };
      }
      throw error;
    }

    const { validationErrors, ...source } = await this.loadImportSource(wbsId, excelData);
    const preview = {
      mode,
      recordCount: excelData.length,
      validationErrors: validationErrors.map(({ rowNumber, taskNo, message }) => ({
        rowNumber: rowNumber ?? null,
        taskNo,
        message,
      })),
    };
    // 取り込めない行を除いて差分を求めると、その行のタスクが削除に見えてしまう
    if (validationErrors.length > 0) {
      return { success: true, data: { ...preview, changes: null } };
    }
    if (confirmedPlan) {
      const changes = await this.confirmedImportService.preview({ wbsId, plan: confirmedPlan, source });
      if (!changes.success) return changes;
      return { success: true, data: { ...preview, changes: null, confirmedChanges: changes.data } };
    }
    return { success: true, data: { ...preview, changes: await this.buildPreviewChanges(wbsId, mode, source) } };
  }

  // 洗い替え処理（全削除→全インポート）
  async replaceAll(wbsId: number, options: WbsImportOptions = {}): Promise<SyncResult> {
    const result: SyncResult = {
      success: false,
      projectId: '',
      recordCount: 0,
      addedCount: 0,
      updatedCount: 0,
      deletedCount: 0,
    };

    try {
      // wbs存在チェック
      const wbs = await this.wbsRepository.findById(wbsId);
      if (!wbs) {
        // 予見可能な検証失敗は throw せず Result で返す（docs/08 §5・行検証エラーと統一）
        result.errorDetails = { message: 'WBSが見つかりません' };
        return result;
      }
      if (await this.findConfirmedPlan(wbsId)) {
        result.errorDetails = { message: REPLACE_REFUSED_AFTER_CONFIRMATION };
        return result;
      }

      // Excelデータを取得
      const excelData = await this.fetchExcelData(wbs.name);

      // プロジェクトIDを設定
      result.projectId = excelData[0].PROJECT_ID;
      result.recordCount = excelData.length;

      // [事前検証フェーズ] 全Excel行をドメイン構築＆検証（DB無変更）。
      // 1行でもエラーがあればmutationせず中断し、部分置換を起こさない。
      const { tasks, validationErrors } = await this.loadImportSource(wbsId, excelData);

      if (validationErrors.length > 0) {
        // DBを一切更新しない
        result.errorDetails = { validationErrors };
      } else {
        const diff = buildWbsImportDiff(tasks, await this.taskRepository.findActiveByWbsId(wbsId));
        const unconfirmedError = this.findUnconfirmedDeletionError(diff, options);
        if (unconfirmedError) {
          result.errorDetails = unconfirmedError;
        } else {
          // [適用：単一トランザクション] 全削除＋スナップショット履歴クリア＋全再作成（原子的）
          const { deleted, added } = await this.taskRepository.replaceAllTasks(wbsId, tasks);
          result.deletedCount = deleted;
          result.addedCount = added;
          result.updatedCount = 0;
          result.summary = diff.summary;
          result.success = true;
        }
      }

      // インポートのログを記録
      await this.syncLogRepository.recordSync({
        projectId: result.projectId,
        syncStatus: result.success ? 'SUCCESS' : 'FAILED',
        syncedAt: new Date(),
        recordCount: result.recordCount,
        addedCount: result.addedCount,
        updatedCount: result.updatedCount,
        deletedCount: result.deletedCount,
        errorDetails: result.errorDetails,
      });

      return result;
    } catch (error) {
      // エラーログを記録
      await this.syncLogRepository.recordSync({
        projectId: result.projectId || 'unknown',
        syncStatus: 'FAILED',
        syncedAt: new Date(),
        recordCount: 0,
        addedCount: 0,
        updatedCount: 0,
        deletedCount: 0,
        errorDetails: error instanceof Error ? { message: error.message } : { message: String(error) },
      });

      if (error instanceof SyncError) {
        throw error;
      }

      throw new SyncError(
        'WBSのインポート中にエラーが発生しました',
        SyncErrorType.TRANSACTION_ERROR,
        { message: String(error) }
      );
    }
  }

  // 差分（taskNo upsert＋revive＋soft-delete）
  // 事前検証で原子性を担保し、差分適用は単一トランザクションで行う。
  async syncDiff(wbsId: number, options: WbsImportOptions = {}): Promise<SyncResult> {
    const result: SyncResult = {
      success: false,
      projectId: '',
      recordCount: 0,
      addedCount: 0,
      updatedCount: 0,
      deletedCount: 0,
    };

    const now = new Date();

    try {
      // wbs存在チェック
      const wbs = await this.wbsRepository.findById(wbsId);
      if (!wbs) {
        // 予見可能な検証失敗は throw せず Result で返す（docs/08 §5・行検証エラーと統一）
        result.errorDetails = { message: 'WBSが見つかりません' };
        return result;
      }
      const { decision } = options;
      const confirmedPlan = await this.findConfirmedPlan(wbsId);
      if ((confirmedPlan === null) !== (decision === undefined)) {
        result.errorDetails = { message: CONFIRMATION_CHANGED };
        return result;
      }

      // Excelデータを取得
      const excelData = await this.fetchExcelData(wbs.name);
      result.projectId = excelData[0].PROJECT_ID;
      result.recordCount = excelData.length;

      // [事前検証フェーズ] 全Excel行をドメイン構築＆検証（DB更新なし）
      const { validationErrors, ...source } = await this.loadImportSource(wbsId, excelData);

      if (validationErrors.length > 0) {
        // 1件でもエラーがあればDBを一切更新しない（原子性担保）
        result.errorDetails = { validationErrors };
      } else if (confirmedPlan && decision) {
        const imported = await this.confirmedImportService.execute(
          { wbsId, plan: confirmedPlan, source },
          {
            decision,
            deletedTaskNos: options.confirmedDeletedTaskNos ?? [],
            executedBy: options.executedBy,
            projectId: result.projectId,
            recordCount: result.recordCount,
          }
        );
        if (imported.success) {
          result.summary = imported.data;
          result.addedCount = imported.data.addedCount;
          result.updatedCount = imported.data.changedCount;
          result.deletedCount = imported.data.deletedCount;
          result.success = true;
        } else {
          result.errorDetails = { message: imported.error };
        }
      } else {
        await this.applyDiff(wbsId, { source, excelData, options, now }, result);
      }

      // 取り込まなかった場合のみ FAILED ログを記録（成功時は取り込みと同じトランザクションで記録済み）
      if (!result.success) {
        await this.syncLogRepository.recordSync({
          projectId: result.projectId,
          syncStatus: 'FAILED',
          syncedAt: now,
          recordCount: result.recordCount,
          addedCount: result.addedCount,
          updatedCount: result.updatedCount,
          deletedCount: result.deletedCount,
          errorDetails: result.errorDetails,
        });
      }

      return result;
    } catch (error) {
      await this.syncLogRepository.recordSync({
        projectId: result.projectId || 'unknown',
        syncStatus: 'FAILED',
        syncedAt: new Date(),
        recordCount: 0,
        addedCount: 0,
        updatedCount: 0,
        deletedCount: 0,
        errorDetails: error instanceof Error ? { message: error.message } : { message: String(error) },
      });

      if (error instanceof SyncError) {
        throw error;
      }
      throw new SyncError(
        'WBSのインポート中にエラーが発生しました',
        SyncErrorType.TRANSACTION_ERROR,
        { message: String(error) }
      );
    }
  }

  /** 確定前の差分を適用し、件数を result に入れる。確認していない削除があれば、何も取り込まずに理由を入れる */
  private async applyDiff(
    wbsId: number,
    { source: { tasks, assignees }, excelData, options, now }: {
      source: ImportSource;
      excelData: ExcelWbs[];
      options: WbsImportOptions;
      now: Date;
    },
    result: SyncResult
  ): Promise<void> {
    const [activeTasks, state] = await Promise.all([
      this.taskRepository.findActiveByWbsId(wbsId),
      // 既存の状態（id/taskNo/isDeleted、論理削除込み）
      this.taskRepository.findSyncStateByWbsId(wbsId),
    ]);
    const diff = buildWbsImportDiff(tasks, activeTasks);
    const unconfirmedError = this.findUnconfirmedDeletionError(diff, options);
    if (unconfirmedError) {
      result.errorDetails = unconfirmedError;
      return;
    }

    // [差分バケット構築（純粋計算）]
    const existingByTaskNo = new Map(state.map((s) => [s.taskNo, s]));

    const toCreate: Task[] = [];
    const toUpdate: Task[] = [];
    for (const task of tasks) {
      const existing = existingByTaskNo.get(task.taskNo.getValue());
      if (existing) {
        // 存続/復活：id保持でupdate（reviveはapplySyncDiff側でisDeleted解除）
        task.id = existing.id;
        toUpdate.push(task);
      } else {
        toCreate.push(task);
      }
    }
    // 消失：Excelに無い有効タスクのみ論理削除（既存tombstoneは対象外）。
    // 確認済みかどうかを検査した差分から選び、検査していないタスクを削除しない
    const deletedTaskNos = new Set(diff.deleted.map((t) => t.taskNo.getValue()));
    const tombstoneStates = state.filter((s) => deletedTaskNos.has(s.taskNo));
    const toSoftDeleteIds = tombstoneStates.map((s) => s.id);

    result.addedCount = toCreate.length;
    result.updatedCount = toUpdate.length;
    result.deletedCount = toSoftDeleteIds.length;

    // スナップショット入力（時点データ・自己完結）を構築
    const snapshotInputs = this.buildSnapshotInputs(
      [...toCreate, ...toUpdate],
      tombstoneStates,
      assignees,
      // taskNo→Excel行（実績日付の参照用）
      new Map(excelData.map((d) => [d.WBS_ID, d]))
    );

    // [適用：単一トランザクション] SyncLog採番＋差分適用＋スナップショット追記
    await this.taskRepository.applySyncDiff(
      wbsId,
      { toCreate, toUpdate, toSoftDeleteIds },
      now,
      {
        syncLogData: {
          projectId: result.projectId,
          syncStatus: 'SUCCESS',
          syncedAt: now,
          recordCount: result.recordCount,
          addedCount: result.addedCount,
          updatedCount: result.updatedCount,
          deletedCount: result.deletedCount,
        },
        snapshotInputs,
        snapshotAt: now,
      }
    );

    result.summary = diff.summary;
    result.success = true;
  }

  private async loadImportSource(wbsId: number, excelData: ExcelWbs[]) {
    const [phases, assignees] = await Promise.all([
      this.phaseRepository.findByWbsId(wbsId),
      this.wbsAssigneeRepository.findByWbsId(wbsId),
    ]);
    return buildImportSource({ wbsId, excelData, phases, assignees });
  }

  /**
   * プレビューで確認していない削除があれば、そのエラーを返す。
   * プレビューの後にシステムでタスクが増えたり、Excelの行が減ったりした場合に、確認なしで削除しないための検査
   */
  private findUnconfirmedDeletionError(
    diff: WbsImportDiff,
    options: WbsImportOptions
  ): { message: string; unconfirmedDeletedTaskNos: string[] } | null {
    const confirmed = new Set(options.confirmedDeletedTaskNos);
    const unconfirmedDeletedTaskNos = diff.deleted
      .map((task) => task.taskNo.getValue())
      .filter((taskNo) => !confirmed.has(taskNo));
    if (unconfirmedDeletedTaskNos.length === 0) return null;
    return {
      message: 'プレビューで確認していない削除があるため、取り込みを中止しました。もう一度プレビューを確認してから実行してください',
      unconfirmedDeletedTaskNos,
    };
  }

  private async buildPreviewChanges(
    wbsId: number,
    mode: WbsSyncMode,
    { tasks, phases }: ImportSource
  ): Promise<WbsImportChangesDto> {
    const [activeTasks, state, dependencies] = await Promise.all([
      this.taskRepository.findActiveByWbsId(wbsId),
      this.taskRepository.findSyncStateByWbsId(wbsId),
      this.taskDependencyRepository.findByWbsId(wbsId),
    ]);
    const diff = buildWbsImportDiff(tasks, activeTasks);

    const mapper = new WbsImportPreviewMapper(phases, dependencies);
    const existingTaskNos = new Set(state.map((s) => s.taskNo));
    const total = (list: Task[], kosuOf: (task: Task) => number | undefined) =>
      list.reduce((sum, task) => sum + (kosuOf(task) ?? 0), 0);

    return {
      summary: diff.summary,
      plannedManHours: {
        before: total(activeTasks, (task) => task.getYoteiKosus()),
        after: total(tasks, (task) => task.getYoteiKosus()),
      },
      baselineManHours: {
        before: total(activeTasks, (task) => task.getKijunKosus()),
        after: total(tasks, (task) => task.getKijunKosus()),
      },
      added: diff.added.map((task) => ({
        ...mapper.toTask(task),
        // 有効なタスクにないのに番号が残っているのは、論理削除されたタスク
        isRevived: existingTaskNos.has(task.taskNo.getValue()),
      })),
      changed: diff.changed.map(({ after, changedFields }) => ({ ...mapper.toTask(after), changedFields })),
      deleted: diff.deleted.map((task) => mapper.toDeletedTask(task)),
      renumberedTasks: mapper.toRenumberedTasks(diff),
      irregularTaskNos: mapper.listIrregularTaskNos(tasks),
      replaceImpact: mode === 'replace'
        ? await this.buildReplaceImpact(wbsId, dependencies.length)
        : null,
    };
  }

  /** 洗い替えは論理削除済みを含む全タスクを物理削除するため、失われるものも論理削除済みを含めて数える */
  private async buildReplaceImpact(
    wbsId: number,
    dependencyCount: number
  ): Promise<WbsImportReplaceImpactDto> {
    const tasks = await this.taskRepository.findIncludingDeletedByWbsId(wbsId);
    return {
      taskCount: tasks.length,
      workRecordCount: tasks.reduce((sum, task) => sum + (task.workRecords?.length ?? 0), 0),
      dependencyCount,
    };
  }

  // エクセル側のでwbsデータを取得
  // エクセルデータはWBS名で取得する
  private async fetchExcelData(wbsName: string): Promise<ExcelWbs[]> {
    try {
      const excelWbs = await this.excelWbsRepository.findByWbsName(wbsName);
      if (!excelWbs || excelWbs.length === 0) {
        throw new SyncError(
          'Excel側のデータが見つかりません',
          SyncErrorType.VALIDATION_ERROR,
          { wbsName }
        );
      }

      return excelWbs;
    } catch (error) {
      // 自分で投げた検証エラー（0件）まで接続エラーに変換しない
      if (error instanceof SyncError) {
        throw error;
      }
      throw new SyncError(
        'Excel側のデータ取得に失敗しました',
        SyncErrorType.CONNECTION_ERROR,
        { error: error instanceof Error ? error.message : String(error) }
      );
    }
  }

  /**
   * 進捗スナップショット入力を構築する（時点データ・自己完結）。
   * - activeTasks（新規/存続/復活）：Task のperiods/status/progressRate＋担当者単価＋ExcelのJISSEKI実績から構築
   * - tombstoneStates（消失）：isRemoved=true。工数・単価は読み出し時に無視されるため0
   */
  private buildSnapshotInputs(
    activeTasks: Task[],
    tombstoneStates: TaskSyncState[],
    assignees: WbsAssignee[],
    excelByTaskNo: Map<string, ExcelWbs>,
  ): TaskProgressSnapshotInput[] {
    const costByAssigneeId = new Map<number, number>();
    assignees.forEach(a => {
      if (a.id !== undefined) costByAssigneeId.set(a.id, a.getCostPerHour());
    });

    const inputs: TaskProgressSnapshotInput[] = activeTasks.map((task) => {
      const excel = excelByTaskNo.get(task.taskNo.getValue());
      return buildProgressSnapshotInput({
        task,
        costPerHour:
          task.assigneeId !== undefined
            ? (costByAssigneeId.get(task.assigneeId) ?? DEFAULT_COST_PER_HOUR)
            : DEFAULT_COST_PER_HOUR,
        actualStart: excel?.JISSEKI_START_DATE ?? null,
        actualEnd: excel?.JISSEKI_END_DATE ?? null,
      });
    });

    // 消失タスクは tombstone スナップショット（値は読み出し時に無視）
    for (const s of tombstoneStates) {
      inputs.push({
        taskId: s.id,
        taskNo: s.taskNo,
        progressRate: null,
        status: 'NOT_STARTED',
        plannedManHours: 0,
        baseManHours: 0,
        costPerHour: 0,
        plannedStart: null,
        plannedEnd: null,
        baseStart: null,
        baseEnd: null,
        actualStart: null,
        actualEnd: null,
        isRemoved: true,
        phaseId: null,
      });
    }

    return inputs;
  }
}
