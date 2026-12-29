import { ITaskFactory } from "@/domains/task/interfaces/task-factory";
import { TaskNo } from "@/domains/task/value-object/task-id";
import { inject, injectable } from "inversify";
import type { ITaskRepository } from "./itask-repository";
import { SYMBOL } from "@/types/symbol";
import type { IPhaseRepository } from "../phase/iphase-repository";


@injectable()
export class TaskFactory implements ITaskFactory {
    constructor(
        @inject(SYMBOL.ITaskRepository) private readonly taskRepository: ITaskRepository,
        @inject(SYMBOL.IPhaseRepository) private readonly phaseRepository: IPhaseRepository) {
    }

    async createTaskId(wbsId: number, phaseId: number): Promise<TaskNo> {
        const [taskNo] = await this.createTaskIds(wbsId, [phaseId]);
        return taskNo;
    }

    async createTaskIds(wbsId: number, phaseIds: ReadonlyArray<number>): Promise<TaskNo[]> {
        if (phaseIds.length === 0) return [];
        const phaseCodes = await this.findPhaseCodes(phaseIds);

        // taskNo の一意制約は (taskNo, wbsId) で工程は関係しない。
        // 工程変更で他工程へ移ったタスクや論理削除済みタスクも番号を使っているため、
        // 工程では絞らず WBS 内（論理削除込み）の同じ工程コードの番号を対象にする。
        // 月報（Geppo）の実績はプロジェクトID＋タスクNoで紐付くため、番号は再利用しない。
        const allTasks = await this.taskRepository.findIncludingDeletedByWbsId(wbsId);
        const usedTaskNos = allTasks.flatMap((task) => task.taskNo?.getValue() ?? []);

        const lastNumbers = new Map<string, number>();
        return phaseIds.map((phaseId) => {
            const phaseCode = phaseCodes.get(phaseId)!;
            const number = (lastNumbers.get(phaseCode) ?? findLastNumber(usedTaskNos, phaseCode)) + 1;
            lastNumbers.set(phaseCode, number);
            return TaskNo.create(phaseCode, number);
        });
    }

    private async findPhaseCodes(phaseIds: ReadonlyArray<number>): Promise<Map<number, string>> {
        const codes = new Map<number, string>();
        for (const phaseId of new Set(phaseIds)) {
            const phase = await this.phaseRepository.findById(phaseId);
            if (!phase) {
                throw new Error("Phase not found");
            }
            codes.set(phaseId, phase.code.value());
        }
        return codes;
    }
}

/** 同じ工程コードで使われている最大の番号。区切りの "-" まで含めて判定し、D1 と D10 を区別する */
function findLastNumber(taskNos: ReadonlyArray<string>, phaseCode: string): number {
    const prefix = `${phaseCode}-`;
    const numbers = taskNos
        .filter((taskNo) => taskNo.startsWith(prefix))
        .map((taskNo) => parseInt(taskNo.slice(prefix.length), 10))
        .filter((number) => !Number.isNaN(number));
    return Math.max(0, ...numbers);
}
