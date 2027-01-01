import { inject, injectable } from "inversify";
import { SYMBOL } from "@/types/symbol";
import type { IUserScheduleRepository } from "@/applications/calendar/iuser-schedule-repository";
import type { IUserRepository } from "@/applications/user/iuser-repository";
import type { ScheduleEntry } from "@/types/schedule";

export interface IScheduleApplicationService {
    getSchedules(): Promise<ScheduleEntry[]>;
}

@injectable()
export class ScheduleApplicationService implements IScheduleApplicationService {
    constructor(
        @inject(SYMBOL.IUserScheduleRepository) private readonly userScheduleRepository: IUserScheduleRepository,
        @inject(SYMBOL.IUserRepository) private readonly userRepository: IUserRepository,
    ) { }

    public async getSchedules(): Promise<ScheduleEntry[]> {
        const [schedules, users] = await Promise.all([
            this.userScheduleRepository.findAll(),
            this.userRepository.findAll(),
        ]);

        const userNameById = new Map(users.map((user) => [user.id, user.name]));

        return schedules.map((schedule) => ({
            id: schedule.id,
            userId: schedule.userId,
            name: userNameById.get(schedule.userId) ?? "",
            date: schedule.date,
            startTime: schedule.startTime,
            endTime: schedule.endTime,
            title: schedule.title,
            location: schedule.location ?? "",
            description: schedule.description ?? "",
        }));
    }
}
