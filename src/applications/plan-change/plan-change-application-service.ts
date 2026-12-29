import { inject, injectable } from 'inversify';
import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import { toActionResult } from '@/applications/shared/to-action-result';
import { buildPlannedTask } from '@/applications/task/build-planned-task';
import type { IPhaseRepository } from '@/applications/phase/iphase-repository';
import type { ITaskRepository } from '@/applications/task/itask-repository';
import { buildManualSnapshot, buildTombstoneSnapshot } from '@/applications/task/progress-snapshot-input-builder';
import { toTaskInputOptions } from '@/applications/task/task-input-options';
import { findUserDisplayNames } from '@/applications/user/find-user-display-names';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import type { IWbsAssigneeRepository } from '@/applications/wbs/iwbs-assignee-repository';
import { roundHours } from '@/domains/buffer/buffer-rounding';
import { PlanChange } from '@/domains/plan-change/plan-change';
import {
  addTaskItem,
  changeBaselineItem,
  removeTaskItem,
  type PlanChangeItem,
  type TaskBaseline,
} from '@/domains/plan-change/plan-change-item';
import { PlanChangeRuleError } from '@/domains/plan-change/plan-change-rule-error';
import type { ITaskFactory } from '@/domains/task/interfaces/task-factory';
import type { TaskNo } from '@/domains/task/value-object/task-id';
import type { WbsAssignee } from '@/domains/wbs/wbs-assignee';
import type { ActionResult } from '@/types/action-result';
import { SYMBOL } from '@/types/symbol';
import { calendarDateInTimeZone } from '@/utils/date-util';
import { findPlannedTasks, type TargetTask } from './find-planned-tasks';
import type { IPlanChangeRepository, PlanChangeTaskWrites } from './iplan-change-repository';
import type {
  PlanChangeDto,
  PlanChangeInput,
  PlanChangeItemInput,
  PlanChangeOverviewDto,
  TaskBaselineDto,
} from './plan-change-dto';

const NOT_CONFIRMED = 'バッファ計画が確定していないため、計画変更は登録できません。タスクを直接変更してください';
const PLAN_CHANGED = '画面を開いた後に計画が変わりました。画面を読み込み直してください';
const TASK_NOT_FOUND = '変更するタスクが見つかりません。画面を読み込み直してください';

type AddItemInput = Extract<PlanChangeItemInput, { type: 'ADD' }>;

export interface IPlanChangeApplicationService {
  /** タスクの追加・削除・基準の変更を、計画変更として登録する必要があるか（バッファ計画の確定後か） */
  isPlanChangeRequired(wbsId: number): Promise<boolean>;
  /** 計画変更の画面に必要な情報（今のタスクの基準、登録の選択肢、これまでの記録） */
  getPlanChanges(wbsId: number): Promise<PlanChangeOverviewDto>;
  /** タスクの追加・削除・基準の変更を、理由と一緒に1件の記録として登録し、記録のIDを返す */
  register(wbsId: number, userId: string, input: PlanChangeInput): Promise<ActionResult<{ id: number }>>;
}

/** 計画変更の記録のユースケース（docs/specs/15-buffer.md 8章） */
@injectable()
export class PlanChangeApplicationService implements IPlanChangeApplicationService {
  constructor(
    @inject(SYMBOL.IPlanChangeRepository) private readonly planChangeRepository: IPlanChangeRepository,
    @inject(SYMBOL.IBufferPlanRepository) private readonly bufferPlanRepository: IBufferPlanRepository,
    @inject(SYMBOL.ITaskRepository) private readonly taskRepository: ITaskRepository,
    @inject(SYMBOL.ITaskFactory) private readonly taskFactory: ITaskFactory,
    @inject(SYMBOL.IPhaseRepository) private readonly phaseRepository: IPhaseRepository,
    @inject(SYMBOL.IWbsAssigneeRepository) private readonly wbsAssigneeRepository: IWbsAssigneeRepository,
    @inject(SYMBOL.IUserRepository) private readonly userRepository: IUserRepository
  ) {}

  async isPlanChangeRequired(wbsId: number): Promise<boolean> {
    const plan = await this.bufferPlanRepository.findByWbsId(wbsId);
    return plan?.status === 'CONFIRMED';
  }

  async getPlanChanges(wbsId: number): Promise<PlanChangeOverviewDto> {
    // 計画を先に読む。タスクを読むまでの間に計画が変わっても、登録するときの版の照合で検出できる
    const plan = await this.bufferPlanRepository.findByWbsId(wbsId);
    const ledger = await this.bufferPlanRepository.findLedgerByWbsId(wbsId);
    const [targets, phases, assignees, changes] = await Promise.all([
      findPlannedTasks(this.bufferPlanRepository, this.taskRepository, wbsId, ledger),
      this.phaseRepository.findByWbsId(wbsId),
      this.wbsAssigneeRepository.findByWbsId(wbsId),
      this.planChangeRepository.findByWbsId(wbsId),
    ]);
    const phaseNames = new Map(phases.map((phase) => [phase.id, phase.name]));
    const displayNameOf = await findUserDisplayNames(
      this.userRepository,
      changes.map((change) => change.registeredBy)
    );

    return {
      planVersion: plan?.status === 'CONFIRMED' ? plan.version : null,
      tasks: [...targets.values()].map(({ planned: { baseline, ...planned }, task }) => ({
        ...planned,
        phaseName: phaseNames.get(task.phaseId) ?? null,
        baseline: toBaselineDto(baseline),
      })),
      ...toTaskInputOptions(phases, assignees),
      changes: changes
        .map((change) => ({
          ...toChangeDto(change),
          registeredBy: displayNameOf(change.registeredBy),
          isEffective: change.confirmationEntryId === ledger.confirmationEntry?.id,
        }))
        .reverse(),
    };
  }

  async register(wbsId: number, userId: string, input: PlanChangeInput): Promise<ActionResult<{ id: number }>> {
    return toActionResult([PlanChangeRuleError], async () => {
      const plan = await this.bufferPlanRepository.findByWbsId(wbsId);
      if (plan?.status !== 'CONFIRMED') throw new PlanChangeRuleError(NOT_CONFIRMED);
      if (plan.version !== input.planVersion) throw new PlanChangeRuleError(PLAN_CHANGED);
      const ledger = await this.bufferPlanRepository.findLedgerByWbsId(wbsId);
      const confirmationEntryId = ledger.confirmationEntry?.id;
      // 計画を読んだ直後に、確定が取り消された
      if (confirmationEntryId === undefined) throw new PlanChangeRuleError(PLAN_CHANGED);
      const [targets, assignees] = await Promise.all([
        findPlannedTasks(this.bufferPlanRepository, this.taskRepository, wbsId, ledger),
        this.wbsAssigneeRepository.findByWbsId(wbsId),
      ]);

      const taskNos = await this.assignTaskNos(wbsId, input.items, assignees);
      const change = PlanChange.create({
        wbsId,
        confirmationEntryId,
        changedOn: calendarDateInTimeZone(new Date()),
        category: input.category,
        approval: input.approval && { ...input.approval, approvedOn: new Date(input.approval.approvedOn) },
        description: input.description,
        source: 'SCREEN',
        registeredBy: userId,
        items: input.items.map((item) => toItem(item, targets, taskNos)),
      });
      const writes = await this.buildTaskWrites(wbsId, input.items, targets, taskNos, assignees);
      const id = await this.planChangeRepository.register(change, writes, plan.version);
      if (id === null) throw new PlanChangeRuleError(PLAN_CHANGED);
      return { id };
    });
  }

  /** 追加するタスクの工程と担当者を確かめて、タスクNoを決める */
  private async assignTaskNos(
    wbsId: number,
    items: ReadonlyArray<PlanChangeItemInput>,
    assignees: ReadonlyArray<WbsAssignee>
  ): Promise<Map<PlanChangeItemInput, TaskNo>> {
    const addItems = items.filter(isAddItem);
    if (addItems.length === 0) return new Map();
    const phases = await this.phaseRepository.findByWbsId(wbsId);
    if (addItems.some((item) => !phases.some((phase) => phase.id === item.phaseId))) {
      throw new PlanChangeRuleError('追加するタスクの工程が、このWBSにありません');
    }
    if (addItems.some(({ assigneeId }) => assigneeId !== null && !assignees.some(({ id }) => id === assigneeId))) {
      throw new PlanChangeRuleError('追加するタスクの担当者が、このWBSにいません');
    }
    const taskNos = await this.taskFactory.createTaskIds(wbsId, addItems.map((item) => item.phaseId));
    return new Map(addItems.map((item, index) => [item, taskNos[index]]));
  }

  private async buildTaskWrites(
    wbsId: number,
    items: ReadonlyArray<PlanChangeItemInput>,
    targets: ReadonlyMap<number, TargetTask>,
    taskNos: ReadonlyMap<PlanChangeItemInput, TaskNo>,
    assignees: ReadonlyArray<WbsAssignee>
  ): Promise<PlanChangeTaskWrites> {
    const snapshotAt = new Date();
    const updates = items.flatMap((item) => (item.type === 'BASELINE_CHANGE' ? item : []));
    return {
      creates: items.filter(isAddItem).map((item) =>
        buildPlannedTask({
          wbsId,
          taskNo: requireTaskNo(taskNos, item),
          name: item.name.trim(),
          phaseId: item.phaseId,
          assigneeId: item.assigneeId,
          baseline: toBaseline(item.baseline),
        })
      ),
      updates: await Promise.all(
        updates.map(async ({ taskId, baseline }) => {
          const { task } = requireTarget(targets, taskId);
          const { startDate, endDate, manHours } = toBaseline(baseline);
          task.updateKijun({ startDate, endDate, kosu: manHours });
          const actuals = await this.taskRepository.findLatestSnapshotActuals(taskId);
          return { task, snapshot: buildManualSnapshot({ task, assignees, actuals, snapshotAt }) };
        })
      ),
      removes: items.flatMap((item) => {
        if (item.type !== 'REMOVE') return [];
        const { task } = requireTarget(targets, item.taskId);
        return { taskId: item.taskId, tombstone: buildTombstoneSnapshot(task, snapshotAt) };
      }),
    };
  }
}

function isAddItem(item: PlanChangeItemInput): item is AddItemInput {
  return item.type === 'ADD';
}

function toItem(
  item: PlanChangeItemInput,
  targets: ReadonlyMap<number, TargetTask>,
  taskNos: ReadonlyMap<PlanChangeItemInput, TaskNo>
): PlanChangeItem {
  switch (item.type) {
    case 'ADD':
      return addTaskItem({
        taskNo: requireTaskNo(taskNos, item).getValue(),
        taskName: item.name,
        baseline: toBaseline(item.baseline),
      });
    case 'REMOVE':
      return removeTaskItem(requireTarget(targets, item.taskId).planned);
    case 'BASELINE_CHANGE':
      return changeBaselineItem(requireTarget(targets, item.taskId).planned, toBaseline(item.baseline));
  }
}

function requireTarget(targets: ReadonlyMap<number, TargetTask>, taskId: number): TargetTask {
  const target = targets.get(taskId);
  if (!target) throw new PlanChangeRuleError(TASK_NOT_FOUND);
  return target;
}

function requireTaskNo(taskNos: ReadonlyMap<PlanChangeItemInput, TaskNo>, item: AddItemInput): TaskNo {
  const taskNo = taskNos.get(item);
  if (!taskNo) throw new Error(`タスクNoが採番されていません（${item.name}）`);
  return taskNo;
}

function toBaseline({ startDate, endDate, manHours }: TaskBaselineDto): TaskBaseline {
  return { startDate: new Date(startDate), endDate: new Date(endDate), manHours };
}

function toBaselineDto({ startDate, endDate, manHours }: TaskBaseline): TaskBaselineDto {
  return { startDate: startDate.toISOString(), endDate: endDate.toISOString(), manHours };
}

function toChangeDto(change: PlanChange): Omit<PlanChangeDto, 'isEffective'> {
  return {
    id: change.id ?? 0,
    changedOn: change.changedOn.toISOString(),
    category: change.category,
    approval: change.approval && { ...change.approval, approvedOn: change.approval.approvedOn.toISOString() },
    description: change.description,
    source: change.source,
    registeredBy: change.registeredBy,
    deltaHours: roundHours(change.deltaHours),
    items: change.items.map((item) => ({
      type: item.type,
      taskNo: item.taskNo,
      taskName: item.taskName,
      before: item.before && toBaselineDto(item.before),
      after: item.after && toBaselineDto(item.after),
      deltaHours: roundHours(item.deltaHours),
    })),
  };
}
