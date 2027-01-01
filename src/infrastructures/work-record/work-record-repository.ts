import prisma from "@/lib/prisma/prisma";
import { injectable} from 'inversify'
import type { Prisma } from '@prisma/client'
import type {
  IWorkRecordRepository,
  DailyWorkHours,
  ImportedWorkRecord,
  WorkRecordScope,
} from '@/applications/work-record/iwork-record-repository'
import type { WorkRecordDetail } from '@/types/work-record'

/**
 * 範囲（期間 × 人 × WBS）の条件。
 * WBS は、AC集計（wbs-evm-repository）と同じ「wbsId で直接紐づく OR タスク経由で紐づく」で特定する。
 * wbsId で直接紐づくものだけにすると、wbsId 列ができる前の実績（タスクにだけ紐づく）が
 * 置き換えで消えず、取り込み直したあとに AC へ二重に計上される。
 */
function scopeWhere(scope: WorkRecordScope): Prisma.WorkRecordWhereInput {
  return {
    ...(scope.userIds === null ? {} : { userId: { in: scope.userIds } }),
    date: { gte: scope.from, lte: scope.to },
    OR: [{ wbsId: { in: scope.wbsIds } }, { task: { wbsId: { in: scope.wbsIds } } }],
  }
}

@injectable()
export class WorkRecordRepository implements IWorkRecordRepository {
  constructor(
    // @inject(SYMBOL.PrismaClient) private prisma: PrismaClient
  ) { }

  async findAll(): Promise<WorkRecordDetail[]> {
    const workRecords = await prisma.workRecord.findMany({
      include: {
        user: {
          select: {
            id: true,
            name: true,
          },
        },
        task: {
          select: {
            id: true,
            name: true,
            taskNo: true,
          },
        },
      },
    })

    return workRecords.map((workRecord) => ({
      id: workRecord.id,
      userId: workRecord.userId,
      userName: workRecord.user.name,
      taskId: workRecord.task?.id ?? null,
      taskNo: workRecord.task?.taskNo ?? null,
      taskName: workRecord.task?.name ?? null,
      date: workRecord.date,
      hoursWorked: Number(workRecord.hours_worked),
    }))
  }

  async findDailyHoursByUsers(
    userIds: string[],
    startDate: Date,
    endDate: Date
  ): Promise<DailyWorkHours[]> {
    if (userIds.length === 0) return []
    const rows = await prisma.workRecord.groupBy({
      by: ['userId', 'date'],
      where: {
        userId: { in: userIds },
        date: { gte: startDate, lte: endDate },
      },
      _sum: { hours_worked: true },
    })
    return rows.map((row) => ({
      userId: row.userId,
      date: row.date,
      hours: Number(row._sum.hours_worked ?? 0),
    }))
  }

  async findLastRecordDateByUsers(
    userIds: string[],
    onOrBefore: Date
  ): Promise<Map<string, Date>> {
    if (userIds.length === 0) return new Map()
    const rows = await prisma.workRecord.groupBy({
      by: ['userId'],
      where: {
        userId: { in: userIds },
        date: { lte: onOrBefore },
        hours_worked: { gt: 0 },
      },
      _max: { date: true },
    })
    const lastDates = new Map<string, Date>()
    for (const row of rows) {
      if (row._max.date) lastDates.set(row.userId, row._max.date)
    }
    return lastDates
  }

  async countInScope(scope: WorkRecordScope): Promise<number> {
    return prisma.workRecord.count({ where: scopeWhere(scope) })
  }

  async replaceInScope(
    scope: WorkRecordScope,
    workRecords: ImportedWorkRecord[]
  ): Promise<{ deletedCount: number; createdCount: number }> {
    const isOutside = (workRecord: ImportedWorkRecord) =>
      workRecord.date.getTime() < scope.from.getTime() ||
      workRecord.date.getTime() > scope.to.getTime() ||
      !scope.wbsIds.includes(workRecord.wbsId) ||
      (scope.userIds !== null && !scope.userIds.includes(workRecord.userId))
    if (workRecords.some(isOutside)) {
      throw new Error('範囲の外の作業実績は書き込めません')
    }

    return prisma.$transaction(async (tx) => {
      const deleted = await tx.workRecord.deleteMany({ where: scopeWhere(scope) })
      const created = await tx.workRecord.createMany({
        data: workRecords.map((workRecord) => ({
          userId: workRecord.userId,
          wbsId: workRecord.wbsId,
          taskId: workRecord.taskId,
          date: workRecord.date,
          hours_worked: workRecord.hours,
        })),
      })
      return { deletedCount: deleted.count, createdCount: created.count }
    })
  }
}
