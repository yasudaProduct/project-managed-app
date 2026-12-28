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
import { RatioBufferItem, RiskBufferItem, type BufferItem } from '@/domains/buffer/buffer-item';
import { BufferLedger, type BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';
import {
  BufferPlan,
  type BufferPlanConfirmation,
  type CanceledBufferPlan,
  type ConfirmedBufferPlan,
} from '@/domains/buffer/buffer-plan';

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

  async confirm({ plan, entry, baselineTasks }: ConfirmedBufferPlan): Promise<boolean> {
    const planId = requirePlanId(plan);
    return prisma.$transaction(async (tx) => {
      if (!(await this.changeStatus(tx, plan, 'PLANNING', 'CONFIRMED'))) return false;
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
