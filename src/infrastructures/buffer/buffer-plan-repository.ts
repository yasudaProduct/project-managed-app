import { injectable } from 'inversify';
import prisma from '@/lib/prisma/prisma';
import type { BufferPlanStatus as PrismaBufferPlanStatus } from '@prisma/client';
import type { DrawdownCancelTaskWrite, IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import type { BaselineFill, BufferSourceTask, TaskSchedule } from '@/domains/buffer/buffer-baseline';
import type { BufferItem } from '@/domains/buffer/buffer-item';
import { BufferLedger } from '@/domains/buffer/buffer-ledger';
import {
  BufferPlan,
  type AddedBuffer,
  type CanceledBufferPlan,
  type CanceledDrawdown,
  type ConfirmedBufferPlan,
  type DrawnBuffer,
  type ReleasedBuffer,
  type ReviewedRisk,
} from '@/domains/buffer/buffer-plan';
import { DEFAULT_COST_PER_HOUR } from '@/domains/evm/evm-constants';
import type { Task } from '@/domains/task/task';
import { createPlanChangeTx } from '@/infrastructures/plan-change/plan-change-tx-writer';
import { createManualSnapshotTx, createTaskTx, type TxClient } from '@/infrastructures/task/task-tx-writer';
import { lockConfirmedPlanTx } from './buffer-plan-lock';
import {
  requireColumn,
  toConfirmation,
  toItem,
  toItemColumns,
  toLedgerColumns,
  toLedgerEntry,
  toMutableItemColumns,
  toNumberOrNull,
} from './buffer-plan-mapper';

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
      await this.saveMutableColumns(tx, plan.items);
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
      await this.saveMutableColumns(tx, plan.items);
      await tx.bufferLedgerEntry.create({ data: { planId, ...toLedgerColumns(entry) } });
      return true;
    });
  }

  async recordAddition({ plan, item, entry }: AddedBuffer): Promise<boolean> {
    return this.recordOperation(plan, async (tx, planId) => {
      const { id: itemId } = await tx.bufferItem.create({ data: { planId, ...toItemColumns(item) } });
      await tx.bufferLedgerEntry.create({ data: { planId, ...toLedgerColumns({ ...entry, itemId }) } });
    });
  }

  async recordDrawdown({ plan, entry, occurredRisk }: DrawnBuffer, task: Task): Promise<boolean> {
    return this.recordOperation(plan, async (tx, planId) => {
      const taskId = await createTaskTx(tx, task);
      if (occurredRisk) await this.saveMutableColumns(tx, [occurredRisk]);
      await tx.bufferLedgerEntry.create({
        data: { planId, ...toLedgerColumns({ ...entry, task: { ...entry.task, taskId } }) },
      });
    });
  }

  async recordDrawdownCancel(
    { plan, entry, drawdown }: CanceledDrawdown,
    write: DrawdownCancelTaskWrite
  ): Promise<boolean> {
    const { taskId } = drawdown.task;
    if (write.type !== entry.taskHandling || taskId === null) {
      throw new Error('取り崩しの取り消しの内容と、タスクの変更が一致していません');
    }
    return this.recordOperation(plan, async (tx, planId) => {
      if (write.type === 'DELETE') {
        await createManualSnapshotTx(tx, write.tombstone, taskId);
        await tx.wbsTask.delete({ where: { id: taskId, wbsId: plan.wbsId } });
      } else {
        await createPlanChangeTx(tx, write.change);
      }
      await tx.bufferLedgerEntry.create({ data: { planId, ...toLedgerColumns(entry) } });
    });
  }

  async recordRelease({ plan, entry }: ReleasedBuffer): Promise<boolean> {
    return this.recordOperation(plan, async (tx, planId) => {
      await tx.bufferLedgerEntry.create({ data: { planId, ...toLedgerColumns(entry) } });
    });
  }

  async recordRiskReview({ plan, item }: ReviewedRisk): Promise<boolean> {
    return this.recordOperation(plan, (tx) => this.saveMutableColumns(tx, [item]));
  }

  /** 確定後の操作を1つのトランザクションで反映する。読み込んだ後に計画が変わっていれば、何も書き込まず false */
  private async recordOperation(
    plan: BufferPlan,
    write: (tx: TxClient, planId: number) => Promise<void>
  ): Promise<boolean> {
    const planId = requirePlanId(plan);
    return prisma.$transaction(async (tx) => {
      if (!(await lockConfirmedPlanTx(tx, plan.wbsId, plan.version))) return false;
      await write(tx, planId);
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

  private async saveMutableColumns(tx: TxClient, items: ReadonlyArray<BufferItem>): Promise<void> {
    for (const item of items) {
      await tx.bufferItem.update({ where: { id: item.id }, data: toMutableItemColumns(item) });
    }
  }
}

function requirePlanId(plan: BufferPlan): number {
  if (plan.id === undefined) throw new Error('保存対象のバッファ計画にIDがありません');
  return plan.id;
}
