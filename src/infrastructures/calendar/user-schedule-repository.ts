import { PrismaClient } from '@prisma/client';
import { inject, injectable } from 'inversify';
import type { IUserScheduleRepository, UserScheduleScope } from '@/applications/calendar/iuser-schedule-repository';
import { UserSchedule } from '@/domains/calendar/assignee-working-calendar';
import { SYMBOL } from '@/types/symbol';

@injectable()
export class UserScheduleRepository implements IUserScheduleRepository {
  constructor(
    @inject(SYMBOL.PrismaClient) private readonly prisma: PrismaClient
  ) { }

  async findAll(): Promise<UserSchedule[]> {
    const schedules = await this.prisma.userSchedule.findMany({
      orderBy: [{ date: 'asc' }, { userId: 'asc' }]
    });

    return schedules.map(this.toDomain);
  }

  async findByUserId(userId: string): Promise<UserSchedule[]> {
    const schedules = await this.prisma.userSchedule.findMany({
      where: { userId },
      orderBy: { date: 'asc' }
    });

    return schedules.map(this.toDomain);
  }

  async findByUserIdAndDateRange(
    userId: string,
    startDate: Date,
    endDate: Date
  ): Promise<UserSchedule[]> {
    const schedules = await this.prisma.userSchedule.findMany({
      where: {
        userId,
        date: {
          gte: startDate,
          lte: endDate
        }
      },
      orderBy: { date: 'asc' }
    });

    return schedules.map(this.toDomain);
  }

  async findByUsersAndDateRange(
    userIds: string[],
    startDate: Date,
    endDate: Date
  ): Promise<UserSchedule[]> {
    const schedules = await this.prisma.userSchedule.findMany({
      where: {
        userId: { in: userIds },
        date: {
          gte: startDate,
          lte: endDate
        }
      },
      orderBy: [{ date: 'asc' }, { userId: 'asc' }]
    });

    return schedules.map(this.toDomain);
  }

  async findByUserIdAndDate(userId: string, date: Date): Promise<UserSchedule[]> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    const schedules = await this.prisma.userSchedule.findMany({
      where: {
        userId,
        date: {
          gte: startOfDay,
          lte: endOfDay
        }
      },
      orderBy: { startTime: 'asc' }
    });

    return schedules.map(this.toDomain);
  }

  async save(schedule: UserSchedule): Promise<UserSchedule> {
    const created = await this.prisma.userSchedule.create({
      data: {
        userId: schedule.userId,
        date: schedule.date,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        title: schedule.title,
        location: schedule.location,
        description: schedule.description
      }
    });

    return this.toDomain(created);
  }

  async update(id: number, schedule: Partial<UserSchedule>): Promise<UserSchedule> {
    const updated = await this.prisma.userSchedule.update({
      where: { id },
      data: {
        ...(schedule.date && { date: schedule.date }),
        ...(schedule.startTime && { startTime: schedule.startTime }),
        ...(schedule.endTime && { endTime: schedule.endTime }),
        ...(schedule.title && { title: schedule.title }),
        ...(schedule.location !== undefined && { location: schedule.location }),
        ...(schedule.description !== undefined && { description: schedule.description })
      }
    });

    return this.toDomain(updated);
  }

  async delete(id: number): Promise<void> {
    await this.prisma.userSchedule.delete({
      where: { id }
    });
  }

  async countInScope(scope: UserScheduleScope): Promise<number> {
    return this.prisma.userSchedule.count({ where: this.scopeWhere(scope) });
  }

  async replaceInScope(
    scope: UserScheduleScope,
    schedules: Omit<UserSchedule, "id">[]
  ): Promise<{ deletedCount: number; createdCount: number }> {
    const userIds = scope.userIds ? new Set(scope.userIds) : null;
    const isInScope = (schedule: Omit<UserSchedule, "id">) =>
      schedule.date.getTime() >= scope.from.getTime() &&
      schedule.date.getTime() <= scope.to.getTime() &&
      (userIds === null || userIds.has(schedule.userId));
    if (!schedules.every(isInScope)) {
      throw new Error("範囲の外の予定は書き込めません");
    }

    return this.prisma.$transaction(async (tx) => {
      const deleted = await tx.userSchedule.deleteMany({ where: this.scopeWhere(scope) });
      if (schedules.length === 0) return { deletedCount: deleted.count, createdCount: 0 };

      const created = await tx.userSchedule.createMany({
        data: schedules.map((schedule) => ({
          userId: schedule.userId,
          date: schedule.date,
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          title: schedule.title,
          location: schedule.location,
          description: schedule.description,
        })),
      });
      return { deletedCount: deleted.count, createdCount: created.count };
    });
  }

  private scopeWhere(scope: UserScheduleScope) {
    return {
      date: { gte: scope.from, lte: scope.to },
      ...(scope.userIds ? { userId: { in: scope.userIds } } : {}),
    };
  }

  private toDomain(schedule: {
    id: number;
    userId: string;
    date: Date;
    startTime: string;
    endTime: string;
    title: string;
    location?: string | null;
    description?: string | null;
  }): UserSchedule {
    return {
      id: schedule.id,
      userId: schedule.userId,
      date: schedule.date,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      title: schedule.title,
      location: schedule.location || undefined,
      description: schedule.description || undefined
    };
  }
}