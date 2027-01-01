import { UserScheduleRepository } from "@/infrastructures/calendar/user-schedule-repository";
import type { PrismaClient } from "@prisma/client";

describe("UserScheduleRepository", () => {
  let prismaMock: {
    userSchedule: {
      findMany: jest.Mock;
      count: jest.Mock;
      deleteMany: jest.Mock;
      createMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let repository: UserScheduleRepository;

  const dbRow = {
    id: 1,
    userId: "u1",
    date: new Date("2026-01-01"),
    startTime: "09:00",
    endTime: "10:00",
    title: "会議",
    location: null,
    description: null,
  };

  beforeEach(() => {
    prismaMock = {
      userSchedule: {
        findMany: jest.fn(),
        count: jest.fn(),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prismaMock)),
    };
    repository = new UserScheduleRepository(prismaMock as unknown as PrismaClient);
  });

  describe("findAll", () => {
    it("すべてのユーザースケジュールを返すこと", async () => {
      prismaMock.userSchedule.findMany.mockResolvedValue([dbRow]);

      const result = await repository.findAll();

      expect(prismaMock.userSchedule.findMany).toHaveBeenCalledWith({
        orderBy: [{ date: "asc" }, { userId: "asc" }],
      });
      expect(result).toEqual([
        {
          id: 1,
          userId: "u1",
          date: new Date("2026-01-01"),
          startTime: "09:00",
          endTime: "10:00",
          title: "会議",
          location: undefined,
          description: undefined,
        },
      ]);
    });
  });

  describe("countInScope", () => {
    it("期間と利用者で絞って数えること", async () => {
      prismaMock.userSchedule.count.mockResolvedValue(3);

      const count = await repository.countInScope({
        from: new Date("2027-01-06T00:00:00.000Z"), to: new Date("2027-01-08T00:00:00.000Z"), userIds: ["u1"],
      });

      expect(count).toBe(3);
      expect(prismaMock.userSchedule.count).toHaveBeenCalledWith({
        where: { date: { gte: new Date("2027-01-06T00:00:00.000Z"), lte: new Date("2027-01-08T00:00:00.000Z") }, userId: { in: ["u1"] } },
      });
    });

    it("利用者が null なら、利用者で絞らないこと", async () => {
      prismaMock.userSchedule.count.mockResolvedValue(5);

      await repository.countInScope({ from: new Date("2027-01-06T00:00:00.000Z"), to: new Date("2027-01-08T00:00:00.000Z"), userIds: null });

      expect(prismaMock.userSchedule.count).toHaveBeenCalledWith({
        where: { date: { gte: new Date("2027-01-06T00:00:00.000Z"), lte: new Date("2027-01-08T00:00:00.000Z") } },
      });
    });
  });

  describe("replaceInScope", () => {
    const scope = { from: new Date("2027-01-06T00:00:00.000Z"), to: new Date("2027-01-08T00:00:00.000Z"), userIds: ["u1", "u2"] };

    it("範囲の中だけを削除してから作成し、件数を返すこと（1つのトランザクション）", async () => {
      prismaMock.userSchedule.deleteMany.mockResolvedValue({ count: 4 });
      prismaMock.userSchedule.createMany.mockResolvedValue({ count: 2 });

      const result = await repository.replaceInScope(scope, [
        { userId: "u1", date: new Date("2027-01-06T00:00:00.000Z"), startTime: "09:00", endTime: "10:00", title: "会議" },
        { userId: "u2", date: new Date("2027-01-07T00:00:00.000Z"), startTime: "13:00", endTime: "14:00", title: "休暇" },
      ]);

      expect(result).toEqual({ deletedCount: 4, createdCount: 2 });
      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaMock.userSchedule.deleteMany).toHaveBeenCalledWith({
        where: { date: { gte: scope.from, lte: scope.to }, userId: { in: ["u1", "u2"] } },
      });
      expect(prismaMock.userSchedule.createMany).toHaveBeenCalledWith({
        data: [
          { userId: "u1", date: new Date("2027-01-06T00:00:00.000Z"), startTime: "09:00", endTime: "10:00", title: "会議", location: undefined, description: undefined },
          { userId: "u2", date: new Date("2027-01-07T00:00:00.000Z"), startTime: "13:00", endTime: "14:00", title: "休暇", location: undefined, description: undefined },
        ],
      });
    });

    it("範囲の外の予定は受け付けないこと", async () => {
      await expect(
        repository.replaceInScope(scope, [
          { userId: "u3", date: new Date("2027-01-06T00:00:00.000Z"), startTime: "", endTime: "", title: "範囲外の利用者" },
        ])
      ).rejects.toThrow("範囲の外の予定は書き込めません");
      await expect(
        repository.replaceInScope(scope, [
          { userId: "u1", date: new Date("2027-01-09T00:00:00.000Z"), startTime: "", endTime: "", title: "範囲外の日" },
        ])
      ).rejects.toThrow("範囲の外の予定は書き込めません");
      expect(prismaMock.userSchedule.deleteMany).not.toHaveBeenCalled();
    });
  });
});
