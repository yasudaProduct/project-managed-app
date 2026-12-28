import { inject, injectable } from 'inversify';
import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import type { IPhaseRepository } from '@/applications/task/iphase-repository';
import type { ITaskRepository } from '@/applications/task/itask-repository';
import { buildManualSnapshot, buildTombstoneSnapshot } from '@/applications/task/progress-snapshot-input-builder';
import { findUserDisplayNames } from '@/applications/user/find-user-display-names';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import type { IWbsAssigneeRepository } from '@/applications/wbs/iwbs-assignee-repository';
import { roundHours } from '@/domains/buffer/buffer-rounding';
import type { BufferSourceTask } from '@/domains/buffer/buffer-baseline';
import { PlanChange } from '@/domains/plan-change/plan-change';
import {
  addTaskItem,
  changeBaselineItem,
  removeTaskItem,
  type PlanChangeItem,
  type PlannedTask,
  type TaskBaseline,
} from '@/domains/plan-change/plan-change-item';
import { PlanChangeRuleError } from '@/domains/plan-change/plan-change-rule-error';
import type { ITaskFactory } from '@/domains/task/interfaces/task-factory';
import { ManHour } from '@/domains/task/man-hour';
import { Period } from '@/domains/task/period';
import { Task } from '@/domains/task/task';
import { ManHourType } from '@/domains/task/value-object/man-hour-type';
import { PeriodType } from '@/domains/task/value-object/period-type';
import type { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import type { WbsAssignee } from '@/domains/wbs/wbs-assignee';
import type { ActionResult } from '@/types/action-result';
import { SYMBOL } from '@/types/symbol';
import { calendarDateInTimeZone } from '@/utils/date-util';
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

/** 変更の対象になる今のタスク。planned は記録に、task は書き込みに使う */
type TargetTask = Readonly<{ planned: PlannedTask; task: Task }>;

export interface IPlanChangeApplicationService {
  /** タスクの追加・削除・基準の変更を、計画変更として登録する必要があるか（バッファ計画の確定後か） */
  isPlanChangeRequired(wbsId: number): Promise<boolean>;
  /** 計画変更の画面に必要な情報（今のタスクの基準、登録の選択肢、これまでの記録） */
  getPlanChanges(wbsId: number): Promise<PlanChangeOverviewDto>;
  /** タスクの追加・削除・基準の変更を、理由と一緒に1件の記録として登録する */
  register(wbsId: number, userId: string, input: PlanChangeInput): Promise<ActionResult<void>>;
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
    const [ledger, targets, phases, assignees, changes] = await Promise.all([
      this.bufferPlanRepository.findLedgerByWbsId(wbsId),
      this.loadTargetTasks(wbsId),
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
      phases: phases.flatMap(({ id, name }) => (id === undefined ? [] : { id, name })),
      assignees: assignees.flatMap(({ id, userId, userName }) =>
        id === undefined ? [] : { id, name: userName ?? userId }
      ),
      changes: changes
        .map((change) => ({
          ...toChangeDto(change),
          registeredBy: displayNameOf(change.registeredBy),
          isEffective: change.confirmationEntryId === ledger.confirmationEntry?.id,
        }))
        .reverse(),
    };
  }

  async register(wbsId: number, userId: string, input: PlanChangeInput): Promise<ActionResult<void>> {
    return this.toResult(async () => {
      const plan = await this.bufferPlanRepository.findByWbsId(wbsId);
      if (plan?.status !== 'CONFIRMED') throw new PlanChangeRuleError(NOT_CONFIRMED);
      if (plan.version !== input.planVersion) throw new PlanChangeRuleError(PLAN_CHANGED);
      const [ledger, targets, assignees] = await Promise.all([
        this.bufferPlanRepository.findLedgerByWbsId(wbsId),
        this.loadTargetTasks(wbsId),
        this.wbsAssigneeRepository.findByWbsId(wbsId),
      ]);
      const confirmationEntryId = ledger.confirmationEntry?.id;
      // 計画を読んだ直後に、確定が取り消された
      if (confirmationEntryId === undefined) throw new PlanChangeRuleError(PLAN_CHANGED);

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
      if (!(await this.planChangeRepository.register(change, writes, plan.version))) {
        throw new PlanChangeRuleError(PLAN_CHANGED);
      }
    });
  }

  /**
   * 今のタスクを、工程順・タスクNo順に返す（キーはタスクID）。
   * 基準は、BAC の内訳がずれないように、EVM と同じ読み方の値（findSourceTasks）を使う
   */
  private async loadTargetTasks(wbsId: number): Promise<Map<number, TargetTask>> {
    const [sourceTasks, tasks] = await Promise.all([
      this.bufferPlanRepository.findSourceTasks(wbsId),
      this.taskRepository.findActiveByWbsId(wbsId),
    ]);
    const tasksById = new Map(tasks.map((task) => [task.id, task]));
    return new Map(
      sourceTasks.flatMap((source): [number, TargetTask][] => {
        const task = tasksById.get(source.taskId);
        const baseline = resolveBaseline(source);
        if (!task || !baseline) return [];
        const { taskId, taskNo, name } = source;
        return [[taskId, { planned: { taskId, taskNo, name, baseline, isStarted: task.isStarted() }, task }]];
      })
    );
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
      creates: items.filter(isAddItem).map((item) => buildNewTask(wbsId, item, requireTaskNo(taskNos, item))),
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

  /** ルール違反（PlanChangeRuleError）だけを失敗の Result に変える。それ以外の障害はそのまま伝える */
  private async toResult<T>(run: () => Promise<T>): Promise<ActionResult<T>> {
    try {
      return { success: true, data: await run() };
    } catch (error) {
      if (error instanceof PlanChangeRuleError) return { success: false, error: error.message };
      throw error;
    }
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

/** 追加するタスク。予定は基準と同じ値で始め、以後は通常の運用で変える */
function buildNewTask(wbsId: number, item: AddItemInput, taskNo: TaskNo): Task {
  const { startDate, endDate, manHours } = toBaseline(item.baseline);
  return Task.create({
    taskNo,
    wbsId,
    name: item.name.trim(),
    phaseId: item.phaseId,
    assigneeId: item.assigneeId ?? undefined,
    status: new TaskStatus({ status: 'NOT_STARTED' }),
    periods: (['YOTEI', 'KIJUN'] as const).map((type) =>
      Period.create({
        type: new PeriodType({ type }),
        startDate,
        endDate,
        manHours: [ManHour.create({ kosu: manHours, type: new ManHourType({ type: 'NORMAL' }) })],
      })
    ),
  });
}

/** 基準。未設定なら予定で代用する（確定の直前に作られたタスクなど、補われなかった場合に限る） */
function resolveBaseline({ baseline, plan }: BufferSourceTask): TaskBaseline | null {
  const schedule = baseline ?? plan;
  if (schedule === null) return null;
  return { ...schedule, manHours: baseline?.manHours ?? plan?.manHours ?? 0 };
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
