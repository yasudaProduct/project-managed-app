import { inject, injectable } from 'inversify';
import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import type { IEvmService } from '@/applications/evm/evm-service';
import { toPlannedTasks, type TargetTask } from '@/applications/plan-change/find-planned-tasks';
import { toActionResult } from '@/applications/shared/to-action-result';
import type { ITaskDependencyRepository } from '@/applications/task-dependency/itask-dependency-repository';
import type { ITaskRepository } from '@/applications/task/itask-repository';
import { buildManualSnapshot, buildTombstoneSnapshot } from '@/applications/task/progress-snapshot-input-builder';
import { calculateBufferBalance, type BufferBalance } from '@/domains/buffer/buffer-consumption';
import { BufferLedger } from '@/domains/buffer/buffer-ledger';
import type { BufferPlan, DrawnBuffer } from '@/domains/buffer/buffer-plan';
import { roundHours } from '@/domains/buffer/buffer-rounding';
import { BufferRuleError } from '@/domains/buffer/buffer-rule-error';
import { DEFAULT_COST_PER_HOUR } from '@/domains/evm/evm-constants';
import { PlanChange } from '@/domains/plan-change/plan-change';
import {
  addTaskItem,
  removeTaskItem,
  type PlannedTask,
  type TaskBaseline,
} from '@/domains/plan-change/plan-change-item';
import { PlanChangeRuleError } from '@/domains/plan-change/plan-change-rule-error';
import { buildConfirmedWbsImportDiff, type ConfirmedWbsImportDiff } from '@/domains/wbs-sync/confirmed-wbs-import-diff';
import { WbsImportRuleError } from '@/domains/wbs-sync/wbs-import-rule-error';
import type { Task } from '@/domains/task/task';
import type { WbsAssignee } from '@/domains/wbs/wbs-assignee';
import type { ActionResult } from '@/types/action-result';
import { SYMBOL } from '@/types/symbol';
import type { ConfirmedImportChangesDto, WbsImportSummary } from '@/types/wbs-import';
import { calendarDateInTimeZone } from '@/utils/date-util';
import type { ImportSource } from './build-import-source';
import type { ConfirmedWbsImportWrites, IConfirmedWbsImportRepository } from './iconfirmed-wbs-import-repository';
import type { WbsImportAddition, WbsImportDecision } from './wbs-import-decision';
import { WbsImportPreviewMapper } from './wbs-import-preview-mapper';

const RETRY = 'もう一度プレビューを確認してから実行してください';
const PLAN_CHANGED = `計画が変わりました。${RETRY}`;
const RULE_ERRORS = [WbsImportRuleError, BufferRuleError, PlanChangeRuleError];

export interface ConfirmedWbsImportTarget {
  wbsId: number;
  /** 確定済みのバッファ計画 */
  plan: BufferPlan;
  /** Excelの行から作ったタスク（検証エラーがないこと） */
  source: ImportSource;
}

export interface ConfirmedWbsImportRequest {
  decision: WbsImportDecision;
  /** プレビューで選んだ、削除するタスクのタスクNo */
  deletedTaskNos: ReadonlyArray<string>;
  /** 計画変更と取り崩しの登録者になる、実行者のユーザーID */
  executedBy: string | undefined;
  /** インポートのログに残す、Excel側のプロジェクトIDと行数 */
  projectId: string;
  recordCount: number;
}

/** バッファ計画の確定後の、差分インポート（docs/plans/excel-wbs-import-as-input-aid.md 3章） */
export interface IConfirmedWbsImportService {
  /** インポートで何が変わるかを返す（DBは変更しない） */
  preview(target: ConfirmedWbsImportTarget): Promise<ActionResult<ConfirmedImportChangesDto>>;
  /** プレビューで決めた内容で取り込む。1つでもルールに反していれば、何も取り込まずに理由を返す */
  execute(target: ConfirmedWbsImportTarget, request: ConfirmedWbsImportRequest): Promise<ActionResult<WbsImportSummary>>;
}

/** プレビューと実行で共通の、今の計画とExcelとの差分 */
interface ImportAnalysis {
  diff: ConfirmedWbsImportDiff;
  ledger: BufferLedger;
  confirmationEntryId: number;
  balance: BufferBalance;
  activeTasks: Task[];
  plannedTasks: ReadonlyMap<number, TargetTask>;
  /** 削除できるタスク */
  deletable: TargetTask[];
  /** 論理削除されたタスクの「タスクNo → ID」 */
  deletedTaskIds: ReadonlyMap<string, number>;
}

/** 追加するタスクと、プレビューで決めた扱い */
interface DecidedAddition {
  task: Task;
  taskNo: string;
  decision: WbsImportAddition;
}

@injectable()
export class ConfirmedWbsImportService implements IConfirmedWbsImportService {
  constructor(
    @inject(SYMBOL.IBufferPlanRepository) private readonly bufferPlanRepository: IBufferPlanRepository,
    @inject(SYMBOL.ITaskRepository) private readonly taskRepository: ITaskRepository,
    @inject(SYMBOL.ITaskDependencyRepository) private readonly taskDependencyRepository: ITaskDependencyRepository,
    @inject(SYMBOL.IEvmService) private readonly evmService: IEvmService,
    @inject(SYMBOL.IConfirmedWbsImportRepository) private readonly importRepository: IConfirmedWbsImportRepository
  ) {}

  async preview(target: ConfirmedWbsImportTarget): Promise<ActionResult<ConfirmedImportChangesDto>> {
    return toActionResult(RULE_ERRORS, async () => {
      const { plan, source } = target;
      const [analysis, dependencies] = await Promise.all([
        this.analyze(target),
        this.taskDependencyRepository.findByWbsId(target.wbsId),
      ]);
      const { diff, balance, activeTasks, plannedTasks, deletable, deletedTaskIds } = analysis;
      const mapper = new WbsImportPreviewMapper(source.phases, dependencies);
      const plannedHours = sum(activeTasks, plannedHoursOf);
      const changedHours = sum(diff.changed, ({ before, after }) => plannedHoursOf(after) - plannedHoursOf(before));

      return {
        planVersion: plan.version,
        initialBacHours: plan.confirmation?.initialBacHours ?? 0,
        currentBacHours: roundHours(sum([...plannedTasks.values()], ({ planned }) => planned.baseline.manHours)),
        plannedManHours: { before: roundHours(plannedHours), after: roundHours(plannedHours + changedHours) },
        buffer: { unusedHours: balance.unused, remainingHours: balance.remaining },
        risks: plan.items.flatMap((item) =>
          item.type === 'RISK' && item.id !== undefined ? [{ id: item.id, title: item.title, status: item.status }] : []
        ),
        unchangedCount: diff.unchangedCount,
        changed: diff.changed.map(({ after, changedFields }) => ({ ...mapper.toTask(after), changedFields })),
        added: diff.added.map((task) => {
          const { startDate, endDate, manHours } = requireBaseline(task);
          return {
            ...mapper.toTask(task),
            baseline: { startDate: startDate.toISOString(), endDate: endDate.toISOString(), manHours },
            isRevived: deletedTaskIds.has(task.taskNo.getValue()),
          };
        }),
        unaddable: diff.unaddable.map((task) => mapper.toTask(task)),
        deletable: deletable.map(({ task, planned }) => ({
          ...mapper.toDeletedTask(task),
          baselineManHours: planned.baseline.manHours,
        })),
        protectedTasks: diff.protectedTasks.map(({ task, changedFields, isMissing }) => ({
          ...mapper.toTask(task),
          changedFields,
          isMissing,
        })),
        ignoredChanges: diff.ignored.map(({ task, ignoredFields }) => ({
          ...mapper.toTask(task),
          changedFields: ignoredFields,
        })),
        renumberedTasks: mapper.toRenumberedTasks({
          added: diff.added,
          deleted: deletable.map(({ task }) => task),
        }),
        irregularTaskNos: mapper.listIrregularTaskNos(source.tasks),
      };
    });
  }

  async execute(
    target: ConfirmedWbsImportTarget,
    request: ConfirmedWbsImportRequest
  ): Promise<ActionResult<WbsImportSummary>> {
    return toActionResult(RULE_ERRORS, async () => {
      const { wbsId, plan, source } = target;
      const { decision, executedBy } = request;
      if (executedBy === undefined) {
        throw new WbsImportRuleError('実行者が分からないため、取り込めません。ログインしてから実行してください');
      }
      if (plan.version !== decision.planVersion) throw new WbsImportRuleError(PLAN_CHANGED);
      const analysis = await this.analyze(target);
      const additions = decideAdditions(analysis.diff.added, decision.additions).filter(
        (addition) => addition.decision.handling !== 'SKIP'
      );
      const deletions = selectDeletions(analysis.deletable, request.deletedTaskNos);

      // 論理削除された同じ番号のタスクがあれば、作業実績とのつながりを保つため、そのタスクを復活させる
      for (const { task, taskNo } of additions) task.id = analysis.deletedTaskIds.get(taskNo);
      const planChange = buildPlanChange({
        wbsId,
        confirmationEntryId: analysis.confirmationEntryId,
        reason: decision.planChange,
        additions,
        removed: deletions.map(({ planned }) => planned),
        registeredBy: executedBy,
      });
      const drawdowns = drawDownForAdditions(plan, analysis, {
        additions,
        assignees: source.assignees,
        acceptsShortage: decision.acceptsShortage,
        drawnBy: executedBy,
      });

      const summary: WbsImportSummary = {
        addedCount: additions.length,
        changedCount: analysis.diff.changed.length,
        unchangedCount: analysis.diff.unchangedCount,
        deletedCount: deletions.length,
      };
      const now = new Date();
      const isSaved = await this.importRepository.apply(plan, {
        ...(await this.buildTaskWrites(
          { creates: additions.map(({ task }) => task), updates: analysis.diff.changed.map(({ after }) => after) },
          deletions,
          source.assignees,
          now
        )),
        planChange,
        drawdowns,
        syncLog: {
          projectId: request.projectId,
          syncStatus: 'SUCCESS',
          syncedAt: now,
          recordCount: request.recordCount,
          addedCount: summary.addedCount,
          updatedCount: summary.changedCount,
          deletedCount: summary.deletedCount,
        },
      });
      if (!isSaved) throw new WbsImportRuleError(PLAN_CHANGED);
      return summary;
    });
  }

  private async analyze({ wbsId, source }: ConfirmedWbsImportTarget): Promise<ImportAnalysis> {
    const ledger = await this.bufferPlanRepository.findLedgerByWbsId(wbsId);
    const { totals } = ledger;
    const confirmationEntryId = ledger.confirmationEntry?.id;
    // 計画を読んだ直後に、確定が取り消された
    if (totals === null || confirmationEntryId === undefined) throw new WbsImportRuleError(PLAN_CHANGED);
    const [sourceTasks, activeTasks, syncState, progress] = await Promise.all([
      this.bufferPlanRepository.findSourceTasks(wbsId),
      this.taskRepository.findActiveByWbsId(wbsId),
      this.taskRepository.findSyncStateByWbsId(wbsId),
      this.evmService.getCurrentProgressHours(wbsId),
    ]);
    const plannedTasks = toPlannedTasks(sourceTasks, activeTasks, ledger);
    const diff = buildConfirmedWbsImportDiff(source.tasks, activeTasks, (taskId) => ledger.isDrawnTask(taskId));
    return {
      diff,
      ledger,
      confirmationEntryId,
      balance: calculateBufferBalance(totals.hours, { ev: progress.earnedHours, ac: progress.actualHours }),
      activeTasks,
      plannedTasks,
      // 計画変更の画面と同じ並び（工程順・タスクNo順）で、同じく基準も予定もないタスクは対象にしない
      deletable: [...plannedTasks.values()].filter(({ task }) => diff.deletable.includes(task)),
      deletedTaskIds: new Map(syncState.filter((state) => state.isDeleted).map(({ taskNo, id }) => [taskNo, id])),
    };
  }

  /** 書き込むタスクと、反映した後の値の進捗スナップショットを組にする */
  private async buildTaskWrites(
    { creates, updates }: { creates: Task[]; updates: Task[] },
    deletions: ReadonlyArray<TargetTask>,
    assignees: ReadonlyArray<WbsAssignee>,
    snapshotAt: Date
  ): Promise<Pick<ConfirmedWbsImportWrites, 'creates' | 'updates' | 'removes'>> {
    return {
      creates: creates.map((task) => ({
        task,
        snapshot: buildManualSnapshot({ task, assignees, actuals: null, snapshotAt }),
      })),
      updates: await Promise.all(
        updates.map(async (task) => {
          const actuals = task.id === undefined ? null : await this.taskRepository.findLatestSnapshotActuals(task.id);
          return { task, snapshot: buildManualSnapshot({ task, assignees, actuals, snapshotAt }) };
        })
      ),
      removes: deletions.map(({ task, planned: { taskId } }) => ({
        taskId,
        tombstone: buildTombstoneSnapshot(task, snapshotAt),
      })),
    };
  }
}

/** 追加できるタスクのすべてに、プレビューで決めた扱いを対応させる。確認した内容と違えば、取り込まない */
function decideAdditions(tasks: ReadonlyArray<Task>, decisions: ReadonlyArray<WbsImportAddition>): DecidedAddition[] {
  const decisionOf = new Map(decisions.map((decision) => [decision.taskNo, decision]));
  const additions = tasks.map((task) => {
    const taskNo = task.taskNo.getValue();
    const decision = decisionOf.get(taskNo);
    if (decision?.manHours !== requireBaseline(task).manHours) throw differsFromPreview('追加', [taskNo]);
    return { task, taskNo, decision };
  });
  const taskNos = new Set(additions.map(({ taskNo }) => taskNo));
  const missing = [...decisionOf.keys()].filter((taskNo) => !taskNos.has(taskNo));
  if (missing.length > 0) throw differsFromPreview('追加', missing);
  return additions;
}

/** プレビューで選んだ削除の対象。今は削除できないタスクが含まれていれば、取り込まない */
function selectDeletions(deletable: ReadonlyArray<TargetTask>, taskNos: ReadonlyArray<string>): TargetTask[] {
  const selected = new Set(taskNos);
  const deletions = deletable.filter(({ planned }) => selected.has(planned.taskNo));
  const found = new Set(deletions.map(({ planned }) => planned.taskNo));
  const missing = [...selected].filter((taskNo) => !found.has(taskNo));
  if (missing.length > 0) throw differsFromPreview('削除', missing);
  return deletions;
}

function differsFromPreview(operation: '追加' | '削除', taskNos: ReadonlyArray<string>): WbsImportRuleError {
  return new WbsImportRuleError(
    `${operation}するタスクが、プレビューで確認した内容と違います（${taskNos.join('、')}）。${RETRY}`
  );
}

/** 計画変更として追加・削除するタスクを、まとめて1件の記録にする。どちらもなければ null */
function buildPlanChange(args: {
  wbsId: number;
  confirmationEntryId: number;
  reason: WbsImportDecision['planChange'];
  additions: ReadonlyArray<DecidedAddition>;
  removed: ReadonlyArray<PlannedTask>;
  registeredBy: string;
}): PlanChange | null {
  const { reason, additions, removed, ...common } = args;
  const items = [
    ...additions
      .filter(({ decision }) => decision.handling === 'PLAN_CHANGE')
      .map(({ task, taskNo }) => addTaskItem({ taskNo, taskName: task.name, baseline: requireBaseline(task) })),
    ...removed.map(removeTaskItem),
  ];
  if (items.length === 0) return null;
  if (reason === null) throw new WbsImportRuleError('タスクの追加と削除には、計画変更の理由が必要です');
  return PlanChange.create({
    ...common,
    changedOn: today(),
    category: reason.category,
    approval: reason.approval && { ...reason.approval, approvedOn: new Date(reason.approval.approvedOn) },
    description: reason.description,
    source: 'IMPORT',
    items,
  });
}

/** 取り崩しとして追加するタスクの分を、順に取り崩す。上限は、このインポートの合計で判定する */
function drawDownForAdditions(
  plan: BufferPlan,
  { ledger, balance }: Pick<ImportAnalysis, 'ledger' | 'balance'>,
  args: {
    additions: ReadonlyArray<DecidedAddition>;
    assignees: ReadonlyArray<WbsAssignee>;
    acceptsShortage: boolean;
    drawnBy: string;
  }
): DrawnBuffer[] {
  const drawdowns: DrawnBuffer[] = [];
  let current = { plan, ledger };
  for (const { task, taskNo, decision } of args.additions) {
    if (decision.handling !== 'DRAWDOWN') continue;
    const { startDate, endDate, manHours } = requireBaseline(task);
    const assignee = args.assignees.find(({ id }) => id !== undefined && id === task.assigneeId);
    const drawn = current.plan.drawDown(current.ledger, {
      hours: manHours,
      cause: decision.cause,
      reason: decision.reason,
      task: { taskNo, name: task.name, costPerHour: assignee?.getCostPerHour() ?? DEFAULT_COST_PER_HOUR },
      overrunHours: balance.overrun,
      acceptsShortage: args.acceptsShortage,
      drawnOn: today(),
      drawnBy: args.drawnBy,
    });
    // 取り崩しは 0.01h 単位なので、BAC の内訳とずれないように、タスクの基準工数も同じ値にする
    task.updateKijun({ startDate, endDate, kosu: drawn.entry.hours });
    drawdowns.push(drawn);
    current = { plan: drawn.plan, ledger: new BufferLedger([...current.ledger.entries, drawn.entry]) };
  }
  return drawdowns;
}

/** 追加するタスクの基準。差分を求めるときに、そろっているものだけを追加の対象にしている */
function requireBaseline(task: Task): TaskBaseline {
  const [startDate, endDate, manHours] = [task.getKijunStart(), task.getKijunEnd(), task.getKijunKosus()];
  if (startDate === undefined || endDate === undefined || manHours === undefined) {
    throw new Error(`追加するタスクに基準がありません（${task.taskNo.getValue()}）`);
  }
  return { startDate, endDate, manHours };
}

function plannedHoursOf(task: Task): number {
  return task.getYoteiKosus() ?? 0;
}

function sum<T>(items: ReadonlyArray<T>, valueOf: (item: T) => number): number {
  return items.reduce((total, item) => total + valueOf(item), 0);
}

function today(): Date {
  return calendarDateInTimeZone(new Date());
}
