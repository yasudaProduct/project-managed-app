import { inject, injectable } from 'inversify';
import type { IProjectSettingsRepository } from '@/applications/project-settings/iproject-settings-repository';
import { toActionResult } from '@/applications/shared/to-action-result';
import type { ISystemSettingsRepository } from '@/applications/system-settings/isystem-settings-repository';
import type { IPhaseRepository } from '@/applications/phase/iphase-repository';
import { findUserDisplayNames } from '@/applications/user/find-user-display-names';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import type { IWbsAssigneeRepository } from '@/applications/wbs/iwbs-assignee-repository';
import type { IWbsRepository } from '@/applications/wbs/iwbs-repository';
import { resolveBaselines, type BaselineFill } from '@/domains/buffer/buffer-baseline';
import { resolveBufferHourlyRate } from '@/domains/buffer/buffer-hourly-rate';
import type { BufferItem, BufferTargetTask } from '@/domains/buffer/buffer-item';
import type { BufferLedger } from '@/domains/buffer/buffer-ledger';
import { BufferPlan, type ConfirmedBufferPlan } from '@/domains/buffer/buffer-plan';
import { roundHours } from '@/domains/buffer/buffer-rounding';
import { BufferRuleError } from '@/domains/buffer/buffer-rule-error';
import { DEFAULT_COST_PER_HOUR } from '@/domains/evm/evm-constants';
import type { ActionResult } from '@/types/action-result';
import { withProjectSettingsDefaults } from '@/types/project-settings';
import { SYMBOL } from '@/types/symbol';
import { calendarDateInTimeZone } from '@/utils/date-util';
import type {
  BufferConfirmationPreview,
  BufferConfirmationSummary,
  BufferItemDto,
  BufferItemInput,
  BufferLedgerEntryDto,
  BufferPlanDto,
} from './buffer-plan-dto';
import { buildBufferItem } from './build-buffer-item';
import type { IBufferPlanRepository } from './ibuffer-plan-repository';

const PLAN_CHANGED = 'バッファ計画が確定されているか、変更されています。画面を読み込み直してください';
const REVIEW_AGAIN = '確認した後に、明細・タスク・単価のいずれかが変わりました。もう一度内容を確認してください';

export interface IBufferPlanApplicationService {
  /** バッファ計画の明細・確定時の値・台帳。計画がまだなければ、明細のない計画中として返す */
  getBufferPlan(wbsId: number): Promise<BufferPlanDto>;
  addItem(wbsId: number, input: BufferItemInput): Promise<ActionResult<void>>;
  updateItem(wbsId: number, itemId: number, input: BufferItemInput): Promise<ActionResult<void>>;
  deleteItem(wbsId: number, itemId: number): Promise<ActionResult<void>>;
  /** 確定すると固定される値と、基準を補うタスクの一覧（何も書き込まない） */
  previewConfirmation(wbsId: number): Promise<ActionResult<BufferConfirmationPreview>>;
  /**
   * バッファ計画を確定する。
   * @param reviewed previewConfirmation で確認した内容。今の内容と違えば確定しない
   */
  confirm(wbsId: number, userId: string, reviewed: BufferConfirmationSummary): Promise<ActionResult<void>>;
  cancelConfirmation(wbsId: number, userId: string, reason: string): Promise<ActionResult<void>>;
}

/** バッファ計画のユースケース（docs/specs/15-buffer.md 5章・6章） */
@injectable()
export class BufferPlanApplicationService implements IBufferPlanApplicationService {
  constructor(
    @inject(SYMBOL.IBufferPlanRepository) private readonly bufferPlanRepository: IBufferPlanRepository,
    @inject(SYMBOL.IWbsRepository) private readonly wbsRepository: IWbsRepository,
    @inject(SYMBOL.IWbsAssigneeRepository) private readonly wbsAssigneeRepository: IWbsAssigneeRepository,
    @inject(SYMBOL.IPhaseRepository) private readonly phaseRepository: IPhaseRepository,
    @inject(SYMBOL.IProjectSettingsRepository) private readonly projectSettingsRepository: IProjectSettingsRepository,
    @inject(SYMBOL.ISystemSettingsRepository) private readonly systemSettingsRepository: ISystemSettingsRepository,
    @inject(SYMBOL.IUserRepository) private readonly userRepository: IUserRepository
  ) {}

  async getBufferPlan(wbsId: number): Promise<BufferPlanDto> {
    const plan = await this.loadPlan(wbsId);
    const [ledger, sourceTasks, phases, systemSettings] = await Promise.all([
      this.bufferPlanRepository.findLedgerByWbsId(wbsId),
      this.bufferPlanRepository.findSourceTasks(wbsId),
      this.phaseRepository.findByWbsId(wbsId),
      this.systemSettingsRepository.get(),
    ]);
    const { baselineTasks } = resolveBaselines(sourceTasks);
    const phaseNames = new Map(phases.map((phase) => [phase.id, phase.name]));

    return {
      status: plan.status,
      items: plan.items.map((item) => toItemDto(item, baselineTasks, phaseNames)),
      securedHours: plan.calculateSecuredHours(baselineTasks),
      bacHours: roundHours(baselineTasks.reduce((sum, task) => sum + task.baseManHours, 0)),
      confirmation: plan.confirmation,
      canCancelConfirmation: plan.status === 'CONFIRMED' && !ledger.hasOperations,
      history: await this.toHistory(ledger, plan.items),
      probabilityPcts: systemSettings.bufferProbabilityPcts,
    };
  }

  async addItem(wbsId: number, input: BufferItemInput): Promise<ActionResult<void>> {
    return toActionResult([BufferRuleError], async () => {
      if (!(await this.wbsRepository.findById(wbsId))) throw new BufferRuleError('WBSが見つかりません');
      const item = await this.buildItem(wbsId, input);
      if (!(await this.bufferPlanRepository.addItem(wbsId, item))) throw new BufferRuleError(PLAN_CHANGED);
    });
  }

  async updateItem(wbsId: number, itemId: number, input: BufferItemInput): Promise<ActionResult<void>> {
    return toActionResult([BufferRuleError], async () => {
      const plan = await this.loadPlan(wbsId);
      const current = plan.items.find((item) => item.id === itemId);
      if (!current) throw new BufferRuleError('明細が見つかりません');
      plan.assertItemsEditable();
      const item = await this.buildItem(wbsId, input, current);
      if (!(await this.bufferPlanRepository.updateItem(wbsId, item))) throw new BufferRuleError(PLAN_CHANGED);
    });
  }

  async deleteItem(wbsId: number, itemId: number): Promise<ActionResult<void>> {
    return toActionResult([BufferRuleError], async () => {
      if (!(await this.bufferPlanRepository.deleteItem(wbsId, itemId))) throw new BufferRuleError(PLAN_CHANGED);
    });
  }

  async previewConfirmation(wbsId: number): Promise<ActionResult<BufferConfirmationPreview>> {
    return toActionResult([BufferRuleError], async () => {
      // 確定者は確認の内容に影響しないため、空で組み立てる（保存はしない）
      const { confirmed, fills } = await this.prepareConfirmation(wbsId, '');
      return {
        summary: toSummary(confirmed),
        rateMethod: confirmed.confirmation.rateMethod,
        baselineFills: fills.map((fill) => ({
          ...fill,
          startDate: fill.startDate.toISOString(),
          endDate: fill.endDate.toISOString(),
        })),
      };
    });
  }

  async confirm(wbsId: number, userId: string, reviewed: BufferConfirmationSummary): Promise<ActionResult<void>> {
    return toActionResult([BufferRuleError], async () => {
      const { confirmed, fills } = await this.prepareConfirmation(wbsId, userId);
      if (!isSameSummary(toSummary(confirmed), reviewed)) throw new BufferRuleError(REVIEW_AGAIN);
      if (!(await this.bufferPlanRepository.confirm(confirmed, fills))) throw new BufferRuleError(REVIEW_AGAIN);
    });
  }

  async cancelConfirmation(wbsId: number, userId: string, reason: string): Promise<ActionResult<void>> {
    return toActionResult([BufferRuleError], async () => {
      // 計画を先に読む。台帳を読むまでの間に操作が記録されても、保存時の版の照合で検出できる
      const plan = await this.loadPlan(wbsId);
      const ledger = await this.bufferPlanRepository.findLedgerByWbsId(wbsId);
      const canceled = plan.cancelConfirmation(ledger, {
        canceledOn: calendarDateInTimeZone(new Date()),
        canceledBy: userId,
        reason,
      });
      if (!(await this.bufferPlanRepository.cancelConfirmation(canceled))) throw new BufferRuleError(PLAN_CHANGED);
    });
  }

  private async loadPlan(wbsId: number): Promise<BufferPlan> {
    return (await this.bufferPlanRepository.findByWbsId(wbsId)) ?? BufferPlan.create(wbsId);
  }

  /** 今の明細・タスク・単価で確定した結果を組み立てる（保存はしない） */
  private async prepareConfirmation(
    wbsId: number,
    userId: string
  ): Promise<{ confirmed: ConfirmedBufferPlan; fills: ReadonlyArray<BaselineFill> }> {
    const wbs = await this.wbsRepository.findById(wbsId);
    if (!wbs) throw new BufferRuleError('WBSが見つかりません');
    const plan = await this.loadPlan(wbsId);
    const [sourceTasks, assignees, projectSettings] = await Promise.all([
      this.bufferPlanRepository.findSourceTasks(wbsId),
      this.wbsAssigneeRepository.findByWbsId(wbsId),
      this.projectSettingsRepository.findByProjectId(wbs.projectId),
    ]);

    const { baselineTasks, fills, unplannedTasks } = resolveBaselines(sourceTasks);
    if (unplannedTasks.length > 0) {
      const taskNos = unplannedTasks.map((task) => task.taskNo).join('、');
      throw new BufferRuleError(`基準も予定も入力されていないタスクがあるため、確定できません（${taskNos}）`);
    }
    const rateMethod = withProjectSettingsDefaults(wbs.projectId, projectSettings).evmBufferCostMethod;

    return {
      confirmed: plan.confirm({
        tasks: baselineTasks,
        hourlyRate: resolveBufferHourlyRate(
          rateMethod,
          assignees.map((assignee) => assignee.getCostPerHour()),
          DEFAULT_COST_PER_HOUR
        ),
        rateMethod,
        confirmedOn: calendarDateInTimeZone(new Date()),
        confirmedBy: userId,
      }),
      fills,
    };
  }

  /** 入力から明細を組み立てる。current は更新前の明細（新規登録では省略） */
  private async buildItem(wbsId: number, input: BufferItemInput, current?: BufferItem): Promise<BufferItem> {
    const [phases, systemSettings] = await Promise.all([
      this.phaseRepository.findByWbsId(wbsId),
      this.systemSettingsRepository.get(),
    ]);
    return buildBufferItem(input, { phases, probabilityPcts: systemSettings.bufferProbabilityPcts, current });
  }

  private async toHistory(
    { entries, activeDrawdowns }: BufferLedger,
    items: ReadonlyArray<BufferItem>
  ): Promise<BufferLedgerEntryDto[]> {
    const displayNameOf = await findUserDisplayNames(
      this.userRepository,
      entries.map((entry) => entry.decidedBy)
    );
    const titleOf = (itemId: number | null): string => items.find((item) => item.id === itemId)?.title ?? '';
    return entries.map((entry): BufferLedgerEntryDto => {
      const common = {
        id: entry.id ?? 0,
        entryDate: entry.entryDate.toISOString(),
        hours: entry.hours,
        amount: entry.amount,
        reason: entry.reason,
        decidedBy: displayNameOf(entry.decidedBy),
      };
      switch (entry.type) {
        case 'CONFIRM':
        case 'CONFIRM_CANCEL':
          return { ...common, type: entry.type };
        case 'ADDITION':
          return {
            ...common,
            type: entry.type,
            itemTitle: titleOf(entry.itemId),
            approver: entry.approver,
            approvedOn: entry.approvedOn.toISOString(),
          };
        case 'DRAWDOWN':
          return {
            ...common,
            type: entry.type,
            cause: entry.cause,
            itemTitle: entry.itemId === null ? null : titleOf(entry.itemId),
            taskNo: entry.task.taskNo,
            taskName: entry.task.name,
            isCanceled: !activeDrawdowns.includes(entry),
          };
        case 'DRAWDOWN_CANCEL':
          return {
            ...common,
            type: entry.type,
            canceledEntryId: entry.canceledEntryId,
            taskHandling: entry.taskHandling,
          };
        case 'RELEASE':
          return {
            ...common,
            type: entry.type,
            itemTitle: titleOf(entry.itemId),
            destination: entry.destination,
          };
      }
    });
  }
}

function toItemDto(
  item: BufferItem,
  tasks: ReadonlyArray<BufferTargetTask>,
  phaseNames: Map<number | undefined, string>
): BufferItemDto {
  const common = {
    id: item.id ?? 0,
    title: item.title,
    securedHours: item.calculateSecuredHours(tasks),
    releaseCondition: item.releaseCondition,
    origin: item.origin,
  };
  if (item.type === 'RISK') {
    return {
      ...common,
      type: 'RISK',
      riskDescription: item.riskDescription,
      impactHours: item.impactHours,
      impactBreakdown: item.impactBreakdown,
      probabilityLevel: item.probabilityLevel,
      probabilityPct: item.probabilityPct,
      probabilityReason: item.probabilityReason,
      status: item.status,
      currentProbabilityLevel: item.currentProbabilityLevel,
      currentProbabilityPct: item.currentProbabilityPct,
    };
  }
  return {
    ...common,
    type: 'RATIO',
    phaseId: item.phaseId,
    phaseName: item.phaseId === null ? null : (phaseNames.get(item.phaseId) ?? null),
    scopeChangeId: item.scopeChangeId,
    targetHours: item.calculateTargetHours(tasks),
    ratioPct: item.ratioPct,
    ratioReason: item.ratioReason,
  };
}

function toSummary({ plan, entry, confirmation }: ConfirmedBufferPlan): BufferConfirmationSummary {
  return {
    version: plan.version,
    securedHours: entry.hours,
    securedAmount: entry.amount,
    initialBacHours: confirmation.initialBacHours,
    initialBacAmount: confirmation.initialBacAmount,
    hourlyRate: confirmation.hourlyRate,
  };
}

function isSameSummary(current: BufferConfirmationSummary, reviewed: BufferConfirmationSummary): boolean {
  return (Object.keys(current) as (keyof BufferConfirmationSummary)[]).every((key) => current[key] === reviewed[key]);
}
