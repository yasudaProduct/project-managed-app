import { injectable } from 'inversify';
import prisma from '@/lib/prisma/prisma';
import type {
  BufferItem as BufferItemDb,
  BufferLedgerEntry as BufferLedgerEntryDb,
  BufferPlan as BufferPlanDb,
  BufferPlanStatus as PrismaBufferPlanStatus,
  Prisma,
} from '@prisma/client';
import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import type { BaselineFill, BufferSourceTask, TaskSchedule } from '@/domains/buffer/buffer-baseline';
import { RatioBufferItem, RiskBufferItem, type BufferItem } from '@/domains/buffer/buffer-item';
import { BufferLedger, type BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';
import {
  BufferPlan,
  type BufferPlanConfirmation,
  type CanceledBufferPlan,
  type ConfirmedBufferPlan,
} from '@/domains/buffer/buffer-plan';
import { DEFAULT_COST_PER_HOUR } from '@/domains/evm/evm-constants';

// $transaction コールバックが受け取る tx クライアントの型（拡張込みで推論）
type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

@injectable()
export class BufferPlanRepository implements IBufferPlanRepository {
  async findByWbsId(wbsId: number): Promise<BufferPlan | null> {
    const row = await prisma.bufferPlan.findUnique({
      where: { wbsId },
      include: { items: { orderBy: { id: 'asc' } } },
    });
    if (!row) return null;
    return BufferPlan.createFromDb({
      id: row.id,
      wbsId: row.wbsId,
      items: row.items.map(toItem),
      confirmation: toConfirmation(row),
      version: row.version,
    });
  }

  async findLedgerByWbsId(wbsId: number): Promise<BufferLedger> {
    const rows = await prisma.bufferLedgerEntry.findMany({
      where: { plan: { wbsId } },
      orderBy: { id: 'asc' },
    });
    return new BufferLedger(rows.map(toLedgerEntry));
  }

  async findSourceTasks(wbsId: number): Promise<BufferSourceTask[]> {
    const rows = await prisma.wbsTask.findMany({
      where: { wbsId, isDeleted: false },
      select: {
        id: true,
        taskNo: true,
        name: true,
        phaseId: true,
        assignee: { select: { costPerHour: true } },
        // 同じ種類の期間・工数が複数あれば最新を使う（EVM の読み込みと同じ）
        periods: {
          where: { type: { in: ['KIJUN', 'YOTEI'] } },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: {
            type: true,
            startDate: true,
            endDate: true,
            kosus: {
              where: { type: 'NORMAL', wbsId },
              orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
              take: 1,
              select: { kosu: true },
            },
          },
        },
      },
      orderBy: [{ phase: { seq: 'asc' } }, { taskNo: 'asc' }],
    });
    return rows.map((row) => {
      const scheduleOf = (type: 'KIJUN' | 'YOTEI'): TaskSchedule | null => {
        const period = row.periods.find((candidate) => candidate.type === type);
        if (!period) return null;
        return {
          startDate: period.startDate,
          endDate: period.endDate,
          manHours: toNumberOrNull(period.kosus[0]?.kosu ?? null),
        };
      };
      return {
        taskId: row.id,
        taskNo: row.taskNo,
        name: row.name,
        phaseId: row.phaseId,
        costPerHour: row.assignee?.costPerHour ?? DEFAULT_COST_PER_HOUR,
        baseline: scheduleOf('KIJUN'),
        plan: scheduleOf('YOTEI'),
      };
    });
  }

  async addItem(wbsId: number, item: BufferItem): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      // 同時に最初の明細が登録されても、計画は1件だけ作る
      await tx.bufferPlan.createMany({ data: [{ wbsId }], skipDuplicates: true });
      if (!(await this.lockForItemChange(tx, wbsId))) return false;
      const { id: planId } = await tx.bufferPlan.findUniqueOrThrow({ where: { wbsId }, select: { id: true } });
      await tx.bufferItem.create({ data: { planId, ...toItemColumns(item) } });
      return true;
    });
  }

  async updateItem(wbsId: number, item: BufferItem): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      if (!(await this.lockForItemChange(tx, wbsId))) return false;
      const { count } = await tx.bufferItem.updateMany({
        where: { id: item.id ?? -1, plan: { wbsId } },
        data: toItemColumns(item),
      });
      return count === 1;
    });
  }

  async deleteItem(wbsId: number, itemId: number): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      if (!(await this.lockForItemChange(tx, wbsId))) return false;
      const { count } = await tx.bufferItem.deleteMany({ where: { id: itemId, plan: { wbsId } } });
      return count === 1;
    });
  }

  async confirm(
    { plan, entry, baselineTasks }: ConfirmedBufferPlan,
    fills: ReadonlyArray<BaselineFill>
  ): Promise<boolean> {
    const planId = requirePlanId(plan);
    return prisma.$transaction(async (tx) => {
      // 補うはずのタスクに、読み込んだ後で基準工数が入力されていたら上書きしない
      const baselinePeriods = await this.findBaselinePeriods(tx, plan.wbsId, fills);
      if ([...baselinePeriods.values()].some((period) => period.hasManHours)) return false;
      if (!(await this.changeStatus(tx, plan, 'PLANNING', 'CONFIRMED'))) return false;
      await this.fillBaselines(tx, plan.wbsId, fills, baselinePeriods);
      await this.saveFixedHours(tx, plan.items);
      const { id: ledgerEntryId } = await tx.bufferLedgerEntry.create({ data: { planId, ...toLedgerColumns(entry) } });
      await tx.bufferBaselineTask.createMany({
        data: baselineTasks.map((task) => ({
          ledgerEntryId,
          taskId: task.taskId,
          taskNo: task.taskNo,
          phaseId: task.phaseId,
          baseManHours: task.baseManHours,
          costPerHour: task.costPerHour,
        })),
      });
      return true;
    });
  }

  async cancelConfirmation({ plan, entry }: CanceledBufferPlan): Promise<boolean> {
    const planId = requirePlanId(plan);
    return prisma.$transaction(async (tx) => {
      if (!(await this.changeStatus(tx, plan, 'CONFIRMED', 'PLANNING'))) return false;
      await this.saveFixedHours(tx, plan.items);
      await tx.bufferLedgerEntry.create({ data: { planId, ...toLedgerColumns(entry) } });
      return true;
    });
  }

  /**
   * 明細を変える前に、計画中であることを確かめて版を進める。
   * 計画の行をロックするので、確定と明細の変更が同時に行われても、どちらかだけが反映される。
   */
  private async lockForItemChange(tx: TxClient, wbsId: number): Promise<boolean> {
    const { count } = await tx.bufferPlan.updateMany({
      where: { wbsId, status: 'PLANNING' },
      data: { version: { increment: 1 } },
    });
    return count === 1;
  }

  /** 読み込んだときから状態と版が変わっていなければ、状態と確定時の値を書き換える */
  private async changeStatus(
    tx: TxClient,
    plan: BufferPlan,
    from: PrismaBufferPlanStatus,
    to: PrismaBufferPlanStatus
  ): Promise<boolean> {
    const { count } = await tx.bufferPlan.updateMany({
      where: { id: requirePlanId(plan), status: from, version: plan.version },
      data: {
        status: to,
        version: { increment: 1 },
        initialBacHours: plan.confirmation?.initialBacHours ?? null,
        initialBacAmount: plan.confirmation?.initialBacAmount ?? null,
        hourlyRate: plan.confirmation?.hourlyRate ?? null,
        rateMethod: plan.confirmation?.rateMethod ?? null,
      },
    });
    return count === 1;
  }

  /** タスクごとの最新の基準の期間と、その工数の有無（findSourceTasks と同じ条件で見る） */
  private async findBaselinePeriods(
    tx: TxClient,
    wbsId: number,
    fills: ReadonlyArray<BaselineFill>
  ): Promise<Map<number, { id: number; hasManHours: boolean }>> {
    const periods = await tx.taskPeriod.findMany({
      where: { taskId: { in: fills.map((fill) => fill.taskId) }, type: 'KIJUN' },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      select: { id: true, taskId: true, kosus: { where: { type: 'NORMAL', wbsId }, take: 1, select: { id: true } } },
    });
    // 古い順に入れるので、同じタスクに複数あれば最新の期間が残る
    return new Map(periods.map(({ id, taskId, kosus }) => [taskId, { id, hasManHours: kosus.length > 0 }]));
  }

  /** 基準が未設定のタスクに基準を書き込む。基準の日程だけがあるタスクは、その期間に工数を足す */
  private async fillBaselines(
    tx: TxClient,
    wbsId: number,
    fills: ReadonlyArray<BaselineFill>,
    baselinePeriods: Map<number, { id: number }>
  ): Promise<void> {
    if (fills.length === 0) return;
    const created = await tx.taskPeriod.createManyAndReturn({
      data: fills
        .filter((fill) => !baselinePeriods.has(fill.taskId))
        .map((fill) => ({ taskId: fill.taskId, type: 'KIJUN' as const, startDate: fill.startDate, endDate: fill.endDate })),
      select: { id: true, taskId: true },
    });
    const periodIds = new Map([
      ...[...baselinePeriods].map(([taskId, { id }]) => [taskId, id] as const),
      ...created.map(({ taskId, id }) => [taskId, id] as const),
    ]);
    await tx.taskKosu.createMany({
      data: fills.map((fill) => ({
        wbsId,
        periodId: requireColumn(periodIds.get(fill.taskId) ?? null, 'periodId'),
        type: 'NORMAL' as const,
        kosu: fill.manHours,
      })),
    });
  }

  private async saveFixedHours(tx: TxClient, items: ReadonlyArray<BufferItem>): Promise<void> {
    for (const item of items) {
      await tx.bufferItem.update({
        where: { id: item.id },
        data: {
          securedHours: item.securedHours,
          targetHours: item.type === 'RATIO' ? item.targetHours : null,
        },
      });
    }
  }
}

function requirePlanId(plan: BufferPlan): number {
  if (plan.id === undefined) throw new Error('保存対象のバッファ計画にIDがありません');
  return plan.id;
}

function toConfirmation(row: BufferPlanDb): BufferPlanConfirmation | null {
  if (row.status !== 'CONFIRMED') return null;
  return {
    initialBacHours: Number(requireColumn(row.initialBacHours, 'initialBacHours')),
    initialBacAmount: Number(requireColumn(row.initialBacAmount, 'initialBacAmount')),
    hourlyRate: Number(requireColumn(row.hourlyRate, 'hourlyRate')),
    rateMethod: requireColumn(row.rateMethod, 'rateMethod'),
  };
}

function toItem(row: BufferItemDb): BufferItem {
  const common = {
    id: row.id,
    title: row.title,
    securedHours: toNumberOrNull(row.securedHours),
  };
  if (row.type === 'RISK') {
    return RiskBufferItem.create({
      ...common,
      riskDescription: requireColumn(row.riskDescription, 'riskDescription'),
      impactHours: Number(requireColumn(row.impactHours, 'impactHours')),
      impactBreakdown: requireColumn(row.impactBreakdown, 'impactBreakdown'),
      probabilityLevel: requireColumn(row.probabilityLevel, 'probabilityLevel'),
      probabilityPct: requireColumn(row.probabilityPct, 'probabilityPct'),
      probabilityReason: requireColumn(row.probabilityReason, 'probabilityReason'),
      releaseCondition: requireColumn(row.releaseCondition, 'releaseCondition'),
    });
  }
  return RatioBufferItem.create({
    ...common,
    phaseId: row.phaseId,
    ratioPct: Number(requireColumn(row.ratioPct, 'ratioPct')),
    ratioReason: requireColumn(row.ratioReason, 'ratioReason'),
    releaseCondition: row.releaseCondition,
    targetHours: toNumberOrNull(row.targetHours),
  });
}

/** 種別を変えたときに前の種別の値が残らないよう、使わない列には NULL を書く */
function toItemColumns(item: BufferItem) {
  const risk = item.type === 'RISK' ? item : null;
  const ratio = item.type === 'RATIO' ? item : null;
  return {
    type: item.type,
    title: item.title,
    releaseCondition: item.releaseCondition,
    securedHours: item.securedHours,
    riskDescription: risk?.riskDescription ?? null,
    impactHours: risk?.impactHours ?? null,
    impactBreakdown: risk?.impactBreakdown ?? null,
    probabilityLevel: risk?.probabilityLevel ?? null,
    probabilityPct: risk?.probabilityPct ?? null,
    probabilityReason: risk?.probabilityReason ?? null,
    phaseId: ratio?.phaseId ?? null,
    ratioPct: ratio?.ratioPct ?? null,
    ratioReason: ratio?.ratioReason ?? null,
    targetHours: ratio?.targetHours ?? null,
  } satisfies Omit<Prisma.BufferItemUncheckedCreateInput, 'planId'>;
}

function toLedgerEntry(row: BufferLedgerEntryDb): BufferLedgerEntry {
  return {
    id: row.id,
    type: row.type,
    entryDate: row.entryDate,
    hours: Number(row.hours),
    amount: Number(row.amount),
    reason: row.reason,
    decidedBy: row.decidedBy,
  };
}

function toLedgerColumns(entry: BufferLedgerEntry) {
  return {
    type: entry.type,
    entryDate: entry.entryDate,
    hours: entry.hours,
    amount: entry.amount,
    reason: entry.reason,
    decidedBy: entry.decidedBy,
  } satisfies Omit<Prisma.BufferLedgerEntryUncheckedCreateInput, 'planId'>;
}

function toNumberOrNull(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value);
}

/** 種別・状態に応じて必ず入っているはずの列が空なら、壊れたデータとして扱う */
function requireColumn<T>(value: T | null, column: string): T {
  if (value === null) throw new Error(`バッファのデータが不正です（${column} が空）`);
  return value;
}
