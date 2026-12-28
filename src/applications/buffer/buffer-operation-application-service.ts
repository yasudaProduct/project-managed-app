import { inject, injectable } from 'inversify';
import type { IEvmService } from '@/applications/evm/evm-service';
import { findPlannedTasks } from '@/applications/plan-change/find-planned-tasks';
import type { IPlanChangeRepository } from '@/applications/plan-change/iplan-change-repository';
import { toActionResult } from '@/applications/shared/to-action-result';
import type { ISystemSettingsRepository } from '@/applications/system-settings/isystem-settings-repository';
import { buildPlannedTask } from '@/applications/task/build-planned-task';
import type { IPhaseRepository } from '@/applications/task/iphase-repository';
import type { ITaskRepository } from '@/applications/task/itask-repository';
import { buildTombstoneSnapshot } from '@/applications/task/progress-snapshot-input-builder';
import { toTaskInputOptions } from '@/applications/task/task-input-options';
import type { IWbsAssigneeRepository } from '@/applications/wbs/iwbs-assignee-repository';
import { resolveBaselines } from '@/domains/buffer/buffer-baseline';
import { calculateBufferBalance } from '@/domains/buffer/buffer-consumption';
import { RatioBufferItem, type BufferItem } from '@/domains/buffer/buffer-item';
import type { BufferLedger } from '@/domains/buffer/buffer-ledger';
import type { BufferPlan, CanceledDrawdown } from '@/domains/buffer/buffer-plan';
import { roundHours } from '@/domains/buffer/buffer-rounding';
import { BufferRuleError } from '@/domains/buffer/buffer-rule-error';
import { analyzeReserve } from '@/domains/buffer/reserve-analysis';
import { DEFAULT_COST_PER_HOUR } from '@/domains/evm/evm-constants';
import { PlanChange } from '@/domains/plan-change/plan-change';
import { reclassifyTaskItem } from '@/domains/plan-change/plan-change-item';
import { PlanChangeRuleError } from '@/domains/plan-change/plan-change-rule-error';
import type { ITaskFactory } from '@/domains/task/interfaces/task-factory';
import type { ActionResult } from '@/types/action-result';
import { SYMBOL } from '@/types/symbol';
import { calendarDateInTimeZone } from '@/utils/date-util';
import type {
  BufferAdditionInput,
  BufferAdditionItemInput,
  BufferDrawdownCancelInput,
  BufferDrawdownInput,
  BufferOperationsDto,
  BufferReleaseInput,
  BufferRiskReviewInput,
} from './buffer-operation-dto';
import { buildBufferItem } from './build-buffer-item';
import type { DrawdownCancelTaskWrite, IBufferPlanRepository } from './ibuffer-plan-repository';

const NOT_CONFIRMED = 'バッファ計画が確定していないため、この操作はできません';
const PLAN_CHANGED = '画面を開いた後に計画が変わりました。画面を読み込み直してください';
const SCOPE_CHANGE_NOT_FOUND = '対象のスコープ変更が見つかりません。画面を読み込み直してください';
const DRAWN_TASK_NOT_FOUND = '取り崩しで作ったタスクが見つかりません。画面を読み込み直してください';

export interface IBufferOperationApplicationService {
  /** 操作の画面に必要な情報（バッファの量・リザーブ分析・入力の選択肢）。未確定なら null */
  getOperations(wbsId: number): Promise<BufferOperationsDto | null>;
  /** 追加：決裁変更を経て、確保量を増やす */
  addBuffer(wbsId: number, userId: string, input: BufferAdditionInput): Promise<ActionResult<void>>;
  /** 取り崩し：バッファから工数を移して、新しいタスクを作る */
  drawDown(wbsId: number, userId: string, input: BufferDrawdownInput): Promise<ActionResult<void>>;
  /** 取り崩しの取り消し：作ったタスクは、削除するか、スコープ変更の記録に付け替えて残す */
  cancelDrawdown(wbsId: number, userId: string, input: BufferDrawdownCancelInput): Promise<ActionResult<void>>;
  /** 解放：不要になった分を明細単位で落とす */
  release(wbsId: number, userId: string, input: BufferReleaseInput): Promise<ActionResult<void>>;
  /** 見直し：リスクの状態と現在の発生確率を更新する */
  reviewRisk(wbsId: number, input: BufferRiskReviewInput): Promise<ActionResult<void>>;
}

/** 確定後のバッファの操作のユースケース（docs/specs/15-buffer.md 7章） */
@injectable()
export class BufferOperationApplicationService implements IBufferOperationApplicationService {
  constructor(
    @inject(SYMBOL.IBufferPlanRepository) private readonly bufferPlanRepository: IBufferPlanRepository,
    @inject(SYMBOL.IPlanChangeRepository) private readonly planChangeRepository: IPlanChangeRepository,
    @inject(SYMBOL.ITaskRepository) private readonly taskRepository: ITaskRepository,
    @inject(SYMBOL.ITaskFactory) private readonly taskFactory: ITaskFactory,
    @inject(SYMBOL.IPhaseRepository) private readonly phaseRepository: IPhaseRepository,
    @inject(SYMBOL.IWbsAssigneeRepository) private readonly wbsAssigneeRepository: IWbsAssigneeRepository,
    @inject(SYMBOL.ISystemSettingsRepository) private readonly systemSettingsRepository: ISystemSettingsRepository,
    @inject(SYMBOL.IEvmService) private readonly evmService: IEvmService
  ) {}

  async getOperations(wbsId: number): Promise<BufferOperationsDto | null> {
    // 計画を先に読む。ほかを読むまでの間に計画が変わっても、操作を登録するときの版の照合で検出できる
    const plan = await this.bufferPlanRepository.findByWbsId(wbsId);
    if (plan?.status !== 'CONFIRMED') return null;
    const ledger = await this.bufferPlanRepository.findLedgerByWbsId(wbsId);
    const { totals } = ledger;
    if (totals === null) return null;
    const [progress, scopeChanges, phases, assignees] = await Promise.all([
      this.evmService.getCurrentProgressHours(wbsId),
      this.findScopeChanges(wbsId, ledger),
      this.phaseRepository.findByWbsId(wbsId),
      this.wbsAssigneeRepository.findByWbsId(wbsId),
    ]);

    const { unused, overrun, remaining } = calculateBufferBalance(totals.hours, {
      ev: progress.earnedHours,
      ac: progress.actualHours,
    });
    const scopeChangeIds = mapAddedTasks(scopeChanges);
    const reserve = analyzeReserve({
      items: plan.items,
      tasks: progress.tasks.map((task) => ({ ...task, scopeChangeId: scopeChangeIds.get(task.taskId) ?? null })),
      remainingHours: remaining,
    });

    return {
      planVersion: plan.version,
      balance: {
        securedHours: totals.hours.secured,
        drawnHours: totals.hours.drawn,
        releasedHours: totals.hours.released,
        unusedHours: unused,
        overrunHours: overrun,
        remainingHours: remaining,
      },
      reserve: { requiredHours: reserve.requiredHours, differenceHours: reserve.differenceHours },
      items: reserve.items.map((item) => ({
        ...item,
        releasedHours: ledger.releasedHoursOf(item.itemId),
        releasableHours: plan.releasableHoursOf(ledger, item.itemId),
      })),
      scopeChanges: scopeChanges
        .filter((change) => roundHours(change.deltaHours) > 0)
        .map((change) => ({
          id: change.id ?? 0,
          changedOn: change.changedOn.toISOString(),
          description: change.description,
          deltaHours: roundHours(change.deltaHours),
          hasBuffer: plan.items.some((item) => item.type === 'RATIO' && item.scopeChangeId === change.id),
        }))
        .reverse(),
      ...toTaskInputOptions(phases, assignees),
    };
  }

  async addBuffer(wbsId: number, userId: string, input: BufferAdditionInput): Promise<ActionResult<void>> {
    return toActionResult([BufferRuleError], async () => {
      const plan = await this.loadConfirmedPlan(wbsId, input.planVersion);
      const [item, sourceTasks] = await Promise.all([
        this.buildAdditionItem(wbsId, input.item),
        this.bufferPlanRepository.findSourceTasks(wbsId),
      ]);
      const added = plan.addBuffer({
        item,
        tasks: resolveBaselines(sourceTasks).baselineTasks,
        reason: input.reason,
        approver: input.approver,
        approvedOn: new Date(input.approvedOn),
        addedOn: today(),
        addedBy: userId,
      });
      assertSaved(await this.bufferPlanRepository.recordAddition(added));
    });
  }

  async drawDown(wbsId: number, userId: string, input: BufferDrawdownInput): Promise<ActionResult<void>> {
    return toActionResult([BufferRuleError], async () => {
      const plan = await this.loadConfirmedPlan(wbsId, input.planVersion);
      const { phaseId, assigneeId, ...task } = input.task;
      const { startDate, endDate } = toSchedule(task);
      const [ledger, progress, phases, assignees] = await Promise.all([
        this.bufferPlanRepository.findLedgerByWbsId(wbsId),
        this.evmService.getCurrentProgressHours(wbsId),
        this.phaseRepository.findByWbsId(wbsId),
        this.wbsAssigneeRepository.findByWbsId(wbsId),
      ]);
      if (ledger.totals === null) throw new BufferRuleError(PLAN_CHANGED);
      if (!phases.some((phase) => phase.id === phaseId)) {
        throw new BufferRuleError('作るタスクの工程が、このWBSにありません');
      }
      const assignee = assignees.find(({ id }) => id === assigneeId);
      if (assigneeId !== null && !assignee) throw new BufferRuleError('作るタスクの担当者が、このWBSにいません');

      const { overrun } = calculateBufferBalance(ledger.totals.hours, {
        ev: progress.earnedHours,
        ac: progress.actualHours,
      });
      const taskNo = await this.taskFactory.createTaskId(wbsId, phaseId);
      const drawn = plan.drawDown(ledger, {
        hours: input.hours,
        cause: input.cause,
        reason: input.reason,
        task: {
          taskNo: taskNo.getValue(),
          name: task.name,
          costPerHour: assignee?.getCostPerHour() ?? DEFAULT_COST_PER_HOUR,
        },
        overrunHours: overrun,
        acceptsShortage: input.acceptsShortage,
        drawnOn: today(),
        drawnBy: userId,
      });
      const newTask = buildPlannedTask({
        wbsId,
        taskNo,
        name: drawn.entry.task.name,
        phaseId,
        assigneeId,
        baseline: { startDate, endDate, manHours: drawn.entry.hours },
      });
      assertSaved(await this.bufferPlanRepository.recordDrawdown(drawn, newTask));
    });
  }

  async cancelDrawdown(
    wbsId: number,
    userId: string,
    input: BufferDrawdownCancelInput
  ): Promise<ActionResult<void>> {
    // タスクを残すときは、計画変更の記録のルールにも従う
    return toActionResult([BufferRuleError, PlanChangeRuleError], async () => {
      const plan = await this.loadConfirmedPlan(wbsId, input.planVersion);
      const ledger = await this.bufferPlanRepository.findLedgerByWbsId(wbsId);
      const canceled = plan.cancelDrawdown(ledger, {
        drawdownEntryId: input.drawdownEntryId,
        taskHandling: input.task.handling,
        reason: input.reason,
        canceledOn: today(),
        canceledBy: userId,
      });
      const write = await this.buildCancelTaskWrite(plan, ledger, canceled, input.task);
      assertSaved(await this.bufferPlanRepository.recordDrawdownCancel(canceled, write));
    });
  }

  async release(wbsId: number, userId: string, input: BufferReleaseInput): Promise<ActionResult<void>> {
    return toActionResult([BufferRuleError], async () => {
      const plan = await this.loadConfirmedPlan(wbsId, input.planVersion);
      const released = plan.release(await this.bufferPlanRepository.findLedgerByWbsId(wbsId), {
        itemId: input.itemId,
        hours: input.hours,
        reason: input.reason,
        releasedOn: today(),
        releasedBy: userId,
      });
      assertSaved(await this.bufferPlanRepository.recordRelease(released));
    });
  }

  async reviewRisk(wbsId: number, input: BufferRiskReviewInput): Promise<ActionResult<void>> {
    return toActionResult([BufferRuleError], async () => {
      const plan = await this.loadConfirmedPlan(wbsId, input.planVersion);
      const { probabilityLevel } = input;
      const current = plan.items.find((item) => item.id === input.itemId);
      // 段階を選び直したときだけ、今のシステム設定の値を記録する
      const isSameLevel = current?.type === 'RISK' && current.currentProbabilityLevel === probabilityLevel;
      const probabilityPct = isSameLevel
        ? current.currentProbabilityPct
        : (await this.systemSettingsRepository.get()).bufferProbabilityPcts[probabilityLevel];
      const reviewed = plan.reviewRisk(input.itemId, { status: input.status, probabilityLevel, probabilityPct });
      assertSaved(await this.bufferPlanRepository.recordRiskReview(reviewed));
    });
  }

  /** 確定済みで、画面を開いたときから変わっていない計画を読む */
  private async loadConfirmedPlan(wbsId: number, planVersion: number): Promise<BufferPlan> {
    const plan = await this.bufferPlanRepository.findByWbsId(wbsId);
    if (plan?.status !== 'CONFIRMED') throw new BufferRuleError(NOT_CONFIRMED);
    if (plan.version !== planVersion) throw new BufferRuleError(PLAN_CHANGED);
    return plan;
  }

  /** 有効な確定に対するスコープ変更（記録した順） */
  private async findScopeChanges(wbsId: number, ledger: BufferLedger): Promise<PlanChange[]> {
    const confirmationEntryId = ledger.confirmationEntry?.id;
    return (await this.planChangeRepository.findByWbsId(wbsId)).filter(
      (change) => change.category === 'SCOPE_CHANGE' && change.confirmationEntryId === confirmationEntryId
    );
  }

  private async buildAdditionItem(wbsId: number, input: BufferAdditionItemInput): Promise<BufferItem> {
    if (input.type === 'SCOPE_CHANGE_RATIO') {
      const scopeChanges = await this.findScopeChanges(
        wbsId,
        await this.bufferPlanRepository.findLedgerByWbsId(wbsId)
      );
      const change = scopeChanges.find(({ id }) => id === input.scopeChangeId);
      if (!change) throw new BufferRuleError(SCOPE_CHANGE_NOT_FOUND);
      const { title, ratioPct, ratioReason, releaseCondition, scopeChangeId } = input;
      return RatioBufferItem.createForScopeChange(
        { title, ratioPct, ratioReason, releaseCondition },
        { id: scopeChangeId, deltaHours: change.deltaHours }
      );
    }
    const [phases, systemSettings] = await Promise.all([
      this.phaseRepository.findByWbsId(wbsId),
      this.systemSettingsRepository.get(),
    ]);
    return buildBufferItem(input, { phases, probabilityPcts: systemSettings.bufferProbabilityPcts });
  }

  /** 取り消しと一緒に行う、作ったタスクの変更 */
  private async buildCancelTaskWrite(
    { wbsId }: BufferPlan,
    ledger: BufferLedger,
    { entry, drawdown }: CanceledDrawdown,
    handling: BufferDrawdownCancelInput['task']
  ): Promise<DrawdownCancelTaskWrite> {
    const targets = await findPlannedTasks(this.bufferPlanRepository, this.taskRepository, wbsId, ledger);
    const target = targets.get(drawdown.task.taskId ?? -1);
    const confirmationEntryId = ledger.confirmationEntry?.id;
    if (!target || confirmationEntryId === undefined) throw new BufferRuleError(DRAWN_TASK_NOT_FOUND);
    if (handling.handling === 'DELETE') {
      return { type: 'DELETE', tombstone: buildTombstoneSnapshot(target.task, new Date()) };
    }
    return {
      type: 'RECLASSIFY',
      change: PlanChange.create({
        wbsId,
        confirmationEntryId,
        changedOn: entry.entryDate,
        category: 'SCOPE_CHANGE',
        approval: { ...handling.approval, approvedOn: new Date(handling.approval.approvedOn) },
        description: entry.reason,
        source: 'SCREEN',
        registeredBy: entry.decidedBy,
        items: [reclassifyTaskItem(target.planned)],
      }),
    };
  }
}

/** スコープ変更で追加したタスクのIDと、その記録のID */
function mapAddedTasks(scopeChanges: ReadonlyArray<PlanChange>): Map<number, number> {
  return new Map(
    scopeChanges.flatMap(({ id, items }) =>
      items.flatMap(({ type, taskId }): [number, number][] =>
        id !== undefined && type === 'ADD' && taskId !== null ? [[taskId, id]] : []
      )
    )
  );
}

function toSchedule(input: { startDate: string; endDate: string }): { startDate: Date; endDate: Date } {
  const [startDate, endDate] = [new Date(input.startDate), new Date(input.endDate)];
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    throw new BufferRuleError('予定開始日と予定終了日を入力してください');
  }
  if (startDate.getTime() > endDate.getTime()) {
    throw new BufferRuleError('予定終了日は、予定開始日以降にしてください');
  }
  return { startDate, endDate };
}

/** 操作の日付。日付のみ（UTC 0時） */
function today(): Date {
  return calendarDateInTimeZone(new Date());
}

/** 読み込んでから保存するまでの間に計画が変わっていれば、反映されていない */
function assertSaved(isSaved: boolean): void {
  if (!isSaved) throw new BufferRuleError(PLAN_CHANGED);
}
