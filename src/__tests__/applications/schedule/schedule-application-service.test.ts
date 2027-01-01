import { ScheduleApplicationService } from "@/applications/schedule/schedule-application-service";
import type { IUserScheduleRepository } from "@/applications/calendar/iuser-schedule-repository";
import type { IUserRepository } from "@/applications/user/iuser-repository";
import { User } from "@/domains/user/user";

describe("ScheduleApplicationService", () => {
  let userScheduleRepository: jest.Mocked<IUserScheduleRepository>;
  let userRepository: jest.Mocked<IUserRepository>;
  let service: ScheduleApplicationService;

  beforeEach(() => {
    userScheduleRepository = {
      findAll: jest.fn(),
      findByUserId: jest.fn(),
      findByUserIdAndDateRange: jest.fn(),
      findByUsersAndDateRange: jest.fn(),
      findByUserIdAndDate: jest.fn(),
      save: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      countInScope: jest.fn(),
      replaceInScope: jest.fn(),
    };

    userRepository = {
      findAll: jest.fn(),
      findByWbsDisplayName: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    };

    service = new ScheduleApplicationService(userScheduleRepository, userRepository);
  });

  describe("getSchedules", () => {
    it("ユーザー名を結合したスケジュール一覧を返すこと", async () => {
      userScheduleRepository.findAll.mockResolvedValue([
        {
          id: 1,
          userId: "u1",
          date: new Date("2026-01-01"),
          startTime: "09:00",
          endTime: "10:00",
          title: "会議",
          location: "会議室",
          description: "定例",
        },
      ]);
      userRepository.findAll.mockResolvedValue([
        User.createFromDb({ id: "u1", name: "山田太郎", email: "yamada@example.com", displayName: "山田", costPerHour: 3000 }),
      ]);

      const result = await service.getSchedules();

      expect(result).toEqual([
        {
          id: 1,
          userId: "u1",
          name: "山田太郎",
          date: new Date("2026-01-01"),
          startTime: "09:00",
          endTime: "10:00",
          title: "会議",
          location: "会議室",
          description: "定例",
        },
      ]);
    });
  });
});
