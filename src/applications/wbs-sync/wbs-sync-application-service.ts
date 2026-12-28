import { injectable, inject } from 'inversify';
import { ExcelWbs, SyncResult, SyncError, SyncErrorType, UNTITLED_TASK_NAME, ValidationError } from '@/domains/sync/excel-wbs';
import { buildWbsImportDiff, findRenumberedTasks, isStandardTaskNo } from '@/domains/sync/wbs-import-diff';
import type { WbsImportDiff } from '@/domains/sync/wbs-import-diff';
import { Task } from '@/domains/task/task';
import { WbsDataMapper } from '@/domains/sync/wbs-data-mapper';
import type { IExcelWbsRepository } from '@/applications/wbs-sync/iexcel-wbs-repository';
import type { ISyncLogRepository } from '@/applications/wbs-sync/isync-log-repository';
import { SYMBOL } from '@/types/symbol';
import type { IPhaseRepository } from '@/applications/task/iphase-repository';
import type { Phase } from '@/domains/phase/phase';
import { WbsAssignee } from '@/domains/wbs/wbs-assignee';
import type { IWbsAssigneeRepository } from '@/applications/wbs/iwbs-assignee-repository';
import type { ITaskRepository, TaskSyncState, TaskProgressSnapshotInput } from '@/applications/task/itask-repository';
import { buildProgressSnapshotInput, DEFAULT_COST_PER_HOUR } from '@/applications/task/progress-snapshot-input-builder';
import { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import type { ITaskDependencyRepository } from '@/applications/task-dependency/itask-dependency-repository';
import type { WbsImportChangesDto, WbsImportReplaceImpactDto } from '@/types/wbs-import';
import type { WbsSyncMode } from '@/types/wbs-sync-mode';
import type { IWbsRepository } from '../wbs/iwbs-repository';
import type {
  IWbsSyncApplicationService,
  WbsImportOptions,
  WbsImportPreviewResult,
} from './iwbs-sync-application-service';

/** Excelの行から作ったタスクと、その組み立てに使った情報 */
interface ImportSource {
  tasks: Task[];
  validationErrors: ValidationError[];
  phases: Phase[];
  assignees: WbsAssignee[];
}

/**
 * バッファ計画の確定後は、記録なしで BAC が変わらないように、プレビューも取り込みも受け付けない。
 * 差分は、計画変更の記録に取り込めるようにするまでの間の制限（docs/plans/buffer-implementation-roadmap.md 段階7）
 */
const IMPORT_REFUSED_AFTER_CONFIRMATION =
  'バッファ計画を確定したWBSには、ExcelのWBSをインポートできません。タスクの追加・削除・基準の変更は、計画変更として登録してください';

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
  ) { }

  private async isBufferPlanConfirmed(wbsId: number): Promise<boolean> {
    const plan = await this.bufferPlanRepository.findByWbsId(wbsId);
    return plan?.status === 'CONFIRMED';
  }

  // プレビュー（DBは変更しない）
  async previewImport(wbsId: number, mode: WbsSyncMode): Promise<WbsImportPreviewResult> {
    const wbs = await this.wbsRepository.findById(wbsId);
    if (!wbs) {
      return { success: false, error: 'WBSが見つかりません' };
    }
    if (await this.isBufferPlanConfirmed(wbsId)) {
      return { success: false, error: IMPORT_REFUSED_AFTER_CONFIRMATION };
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

    const source = await this.buildImportSource(wbsId, excelData);
    return {
      success: true,
      data: {
        mode,
        recordCount: excelData.length,
        validationErrors: source.validationErrors.map(({ rowNumber, taskNo, message }) => ({
          rowNumber: rowNumber ?? null,
          taskNo,
          message,
        })),
        // 取り込めない行を除いて差分を求めると、その行のタスクが削除に見えてしまう
        changes: source.validationErrors.length > 0
          ? null
          : await this.buildPreviewChanges(wbsId, mode, source),
      },
    };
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
      if (await this.isBufferPlanConfirmed(wbsId)) {
        result.errorDetails = { message: IMPORT_REFUSED_AFTER_CONFIRMATION };
        return result;
      }

      // Excelデータを取得
      const excelData = await this.fetchExcelData(wbs.name);

      // プロジェクトIDを設定
      result.projectId = excelData[0].PROJECT_ID;
      result.recordCount = excelData.length;

      // [事前検証フェーズ] 全Excel行をドメイン構築＆検証（DB無変更）。
      // 1行でもエラーがあればmutationせず中断し、部分置換を起こさない。
      const { tasks, validationErrors } = await this.buildImportSource(wbsId, excelData);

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
      if (await this.isBufferPlanConfirmed(wbsId)) {
        result.errorDetails = { message: IMPORT_REFUSED_AFTER_CONFIRMATION };
        return result;
      }

      // Excelデータを取得
      const excelData = await this.fetchExcelData(wbs.name);
      result.projectId = excelData[0].PROJECT_ID;
      result.recordCount = excelData.length;

      // [事前検証フェーズ] 全Excel行をドメイン構築＆検証（DB更新なし）
      const { tasks, validationErrors, assignees } = await this.buildImportSource(wbsId, excelData);
      const [activeTasks, state] = await Promise.all([
        this.taskRepository.findActiveByWbsId(wbsId),
        // 既存の状態（id/taskNo/isDeleted、論理削除込み）
        this.taskRepository.findSyncStateByWbsId(wbsId),
      ]);
      const diff = buildWbsImportDiff(tasks, activeTasks);
      const unconfirmedError = this.findUnconfirmedDeletionError(diff, options);

      if (validationErrors.length > 0) {
        // 1件でもエラーがあればDBを一切更新しない（原子性担保）
        result.errorDetails = { validationErrors };
      } else if (unconfirmedError) {
        result.errorDetails = unconfirmedError;
      } else {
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

      // 取り込まなかった場合のみ FAILED ログを記録（成功時は applySyncDiff 内で採番・記録済み）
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

  /** 全Excel行からタスクを組み立てる。組み立てられない行は検証エラーとして集める */
  private async buildImportSource(wbsId: number, excelData: ExcelWbs[]): Promise<ImportSource> {
    const [phases, assignees] = await Promise.all([
      this.phaseRepository.findByWbsId(wbsId),
      this.wbsAssigneeRepository.findByWbsId(wbsId),
    ]);
    const phaseNameToId = new Map<string, number>(); // <フェーズ名, フェーズID>
    for (const phase of phases) {
      if (phase.name && phase.id !== undefined) phaseNameToId.set(phase.name, phase.id);
    }

    const validationErrors = this.detectDuplicateTaskNos(excelData);
    const tasks: Task[] = [];
    for (const excelWbs of excelData) {
      try {
        tasks.push(this.buildTaskDomainFromExcel({ excelWbs, wbsId, phaseNameToId, assignees }));
      } catch (error) {
        const field = this.getErrorField(error);
        validationErrors.push({
          taskNo: excelWbs.WBS_ID,
          field,
          message: error instanceof Error ? error.message : String(error),
          value: this.getFieldValue(excelWbs, field),
          rowNumber: excelWbs.ROW_NO,
        });
      }
    }
    return { tasks, validationErrors, phases, assignees };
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

    const phaseNames = new Map(phases.map((phase) => [phase.id, phase.name]));
    const phaseNameOf = (task: Task) => phaseNames.get(task.phaseId) ?? null;
    const toTaskDto = (task: Task) => ({
      taskNo: task.taskNo.getValue(),
      name: task.name,
      phaseName: phaseNameOf(task),
      plannedManHours: task.getYoteiKosus() ?? 0,
    });
    const existingTaskNos = new Set(state.map((s) => s.taskNo));
    const dependentTaskIds = new Set(
      dependencies.flatMap((dependency) => [dependency.predecessorTaskId, dependency.successorTaskId])
    );
    const phaseCodes = phases.map((phase) => phase.code.value());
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
        ...toTaskDto(task),
        // 有効なタスクにないのに番号が残っているのは、論理削除されたタスク
        isRevived: existingTaskNos.has(task.taskNo.getValue()),
      })),
      changed: diff.changed.map(({ after, changedFields }) => ({ ...toTaskDto(after), changedFields })),
      deleted: diff.deleted.map((task) => ({
        ...toTaskDto(task),
        workRecordHours: task.getJissekiKosus() ?? 0,
        hasDependencies: task.id !== undefined && dependentTaskIds.has(task.id),
      })),
      renumberedTasks: findRenumberedTasks(diff).map(({ deleted, added }) => ({
        name: deleted.name,
        phaseName: phaseNameOf(deleted),
        deletedTaskNo: deleted.taskNo.getValue(),
        addedTaskNo: added.taskNo.getValue(),
      })),
      irregularTaskNos: tasks
        .map((task) => task.taskNo.getValue())
        .filter((taskNo) => !isStandardTaskNo(taskNo, phaseCodes)),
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

  /**
   * Excel内のタスクNo（WBS_ID）重複を検出する。
   * 重複を許すと、両方新規なら (taskNo, wbsId) ユニーク制約違反でトランザクション全体が
   * 不透明なエラーで失敗し、既存taskNoへの更新なら後勝ちの黙った上書き＋同一タスクの
   * スナップショット二重記録（EVM二重計上）が起きるため、事前検証で全件中断する。
   */
  private detectDuplicateTaskNos(rows: ExcelWbs[]): ValidationError[] {
    const rowNumbersByTaskNo = new Map<string, number[]>();
    for (const data of rows) {
      const rowNumber = data.ROW_NO;
      if (!data.WBS_ID) continue; // 空のタスクNoは行検証（必須チェック）側で報告される
      const list = rowNumbersByTaskNo.get(data.WBS_ID);
      if (list) list.push(rowNumber);
      else rowNumbersByTaskNo.set(data.WBS_ID, [rowNumber]);
    }

    const errors: ValidationError[] = [];
    for (const [taskNo, rowNumbers] of rowNumbersByTaskNo) {
      if (rowNumbers.length > 1) {
        errors.push({
          taskNo,
          field: 'taskNo',
          message: `タスクNo「${taskNo}」がExcel内で重複しています（行: ${rowNumbers.join(', ')}）`,
          value: taskNo,
          rowNumber: rowNumbers[0],
        });
      }
    }
    return errors;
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

  // ExcelWbsからTaskドメインを構築
  private buildTaskDomainFromExcel(args: {
    excelWbs: ExcelWbs,
    wbsId: number,
    phaseNameToId: Map<string, number>,
    assignees: WbsAssignee[],
  }): Task {
    const { excelWbs, wbsId, phaseNameToId, assignees } = args;
    const { task, periods } = WbsDataMapper.toAppWbs(excelWbs);

    // 必須フィールドチェック
    if (!task.taskNo) {
      throw new Error('タスクNoは必須です');
    }
    if (!task.name || (task.name as string).trim() === '') {
      // TODO: よくわからないデータがまぎれこんでいるので一時的に空のタスク名を許容する。 スキップするか必須とするか検討
      task.name = UNTITLED_TASK_NAME;
      // throw new Error('タスク名は必須です');
    }
    if (!excelWbs.PHASE) {
      throw new Error('フェーズは必須です');
    }

    // フェーズの存在チェック
    const phaseId = phaseNameToId.get(excelWbs.PHASE);
    if (!phaseId) {
      throw new Error(`フェーズ「${excelWbs.PHASE}」が見つかりません`);
    }

    // 担当者の存在チェック（担当者が指定されている場合のみ）
    let assigneeId: number | undefined = undefined;
    if (excelWbs.TANTO) {
      const foundAssigneeId = this.findAssigneeIdFromDomain(excelWbs.TANTO, assignees);
      if (!foundAssigneeId) {
        throw new Error(`担当者「${excelWbs.TANTO}」が見つかりません`);
      }
      assigneeId = foundAssigneeId;
    }

    // ドメイン制約に合わせて変換
    const taskNo = TaskNo.reconstruct(task.taskNo as string);
    const name = task.name as string;
    const status = new TaskStatus({ status: task.status as ReturnType<TaskStatus['getStatus']> });

    return Task.create({
      taskNo,
      wbsId,
      name,
      status,
      phaseId,
      assigneeId,
      periods,
      progressRate: task.progressRate as number | undefined,
    });
  }

  // 担当者名から担当者IDを取得
  private findAssigneeIdFromDomain(tantoName: string | null, assignees: WbsAssignee[]): number | null {
    if (!tantoName) return null;
    const found = assignees.find(a => a.userName === tantoName);
    return found && found.id !== undefined ? found.id : null;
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

  // エラーからフィールド名を推測
  private getErrorField(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('タスクNo')) return 'taskNo';
    if (message.includes('タスク名')) return 'name';
    if (message.includes('ステータス')) return 'status';
    if (message.includes('担当者')) return 'assignee';
    if (message.includes('フェーズ')) return 'phase';
    return 'unknown';
  }

  // フィールドの値を取得
  private getFieldValue(excelWbs: ExcelWbs, field: string): unknown {
    switch (field) {
      case 'taskNo': return excelWbs.WBS_ID;
      case 'name': return excelWbs.TASK;
      case 'status': return excelWbs.STATUS;
      case 'assignee': return excelWbs.TANTO;
      case 'phase': return excelWbs.PHASE;
      default: return undefined;
    }
  }
}