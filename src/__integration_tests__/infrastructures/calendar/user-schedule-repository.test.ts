import type { PrismaClient } from '@prisma/client';
import { UserScheduleRepository } from '@/infrastructures/calendar/user-schedule-repository';
// global.prisma は、このモジュールの読み込みで用意される
import prisma from '@/lib/prisma/prisma';

const USER_A = 'it-schedule-user-a';
const USER_B = 'it-schedule-user-b';
const USER_IDS = [USER_A, USER_B];

const day = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);

describe('UserScheduleRepository Integration Tests（範囲の置き換え）', () => {
  let repository: UserScheduleRepository;

  const seed = (userId: string, ymd: string, title: string) =>
    global.prisma.userSchedule.create({ data: { userId, date: day(ymd), startTime: '09:00', endTime: '10:00', title } });

  const titlesOf = async (userId: string): Promise<string[]> => {
    const rows = await global.prisma.userSchedule.findMany({ where: { userId }, orderBy: [{ date: 'asc' }, { id: 'asc' }] });
    return rows.map((row) => `${row.date.toISOString().slice(0, 10)} ${row.title}`);
  };

  beforeAll(async () => {
    repository = new UserScheduleRepository(prisma as unknown as PrismaClient);
    for (const id of USER_IDS) {
      await global.prisma.users.upsert({
        where: { id },
        update: {},
        create: { id, name: id, displayName: id, email: `${id}@example.com` },
      });
    }
  });

  beforeEach(async () => {
    await global.prisma.userSchedule.deleteMany({ where: { userId: { in: USER_IDS } } });
    await seed(USER_A, '2027-01-05', '期間の前');
    await seed(USER_A, '2027-01-06', '古い予定1');
    await seed(USER_A, '2027-01-08', '古い予定2');
    await seed(USER_A, '2027-01-09', '期間の後');
    await seed(USER_B, '2027-01-07', 'Bの予定');
  });

  afterAll(async () => {
    await global.prisma.userSchedule.deleteMany({ where: { userId: { in: USER_IDS } } });
    await global.prisma.users.deleteMany({ where: { id: { in: USER_IDS } } });
  });

  it('範囲の中の予定だけを置き換え、期間の外と他の利用者の予定には触れない', async () => {
    const result = await repository.replaceInScope({ from: day('2027-01-06'), to: day('2027-01-08'), userIds: [USER_A] }, [
      { userId: USER_A, date: day('2027-01-07'), startTime: '13:00', endTime: '14:00', title: '新しい予定', location: '', description: '' },
    ]);

    expect(result).toEqual({ deletedCount: 2, createdCount: 1 });
    expect(await titlesOf(USER_A)).toEqual(['2027-01-05 期間の前', '2027-01-07 新しい予定', '2027-01-09 期間の後']);
    expect(await titlesOf(USER_B)).toEqual(['2027-01-07 Bの予定']);
  });

  it('同じ内容でもう一度置き換えても、結果は同じ（増えない）', async () => {
    const scope = { from: day('2027-01-06'), to: day('2027-01-08'), userIds: [USER_A] };
    const schedules = [{ userId: USER_A, date: day('2027-01-07'), startTime: '13:00', endTime: '14:00', title: '新しい予定' }];

    await repository.replaceInScope(scope, schedules);
    const second = await repository.replaceInScope(scope, schedules);

    expect(second).toEqual({ deletedCount: 1, createdCount: 1 });
    expect(await titlesOf(USER_A)).toEqual(['2027-01-05 期間の前', '2027-01-07 新しい予定', '2027-01-09 期間の後']);
  });

  it('範囲の中の件数を数える', async () => {
    expect(await repository.countInScope({ from: day('2027-01-06'), to: day('2027-01-08'), userIds: [USER_A] })).toBe(2);
    expect(await repository.countInScope({ from: day('2027-01-06'), to: day('2027-01-08'), userIds: [USER_A, USER_B] })).toBe(3);
  });

  it('範囲の外の予定が混じっていたら、何も書き換えない', async () => {
    await expect(
      repository.replaceInScope({ from: day('2027-01-06'), to: day('2027-01-08'), userIds: [USER_A] }, [
        { userId: USER_A, date: day('2027-01-07'), startTime: '', endTime: '', title: '範囲の中' },
        { userId: USER_B, date: day('2027-01-07'), startTime: '', endTime: '', title: '範囲の外の利用者' },
      ])
    ).rejects.toThrow('範囲の外の予定は書き込めません');

    expect(await titlesOf(USER_A)).toEqual(['2027-01-05 期間の前', '2027-01-06 古い予定1', '2027-01-08 古い予定2', '2027-01-09 期間の後']);
  });
});
