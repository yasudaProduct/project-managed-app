import type { TaskNo } from "../value-object/task-id";

export interface ITaskFactory {
    createTaskId(wbsId: number, phaseId: number): Promise<TaskNo>;
    /** 追加するタスクの工程を並べて渡すと、同じ順にタスクNoを返す。同じ工程には続きの番号を振る */
    createTaskIds(wbsId: number, phaseIds: ReadonlyArray<number>): Promise<TaskNo[]>;
}
