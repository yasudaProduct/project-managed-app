import { SYMBOL } from "@/types/symbol";
import { inject, injectable } from "inversify";
import type { ITaskRepository, ManualSnapshotContext } from "./itask-repository";
import { WbsTask, type TaskStatus } from "@/types/wbs";
import { Task } from "@/domains/task/task";
import { TaskStatus as TaskStatusVO } from "@/domains/task/value-object/task-status";
import { Period } from "@/domains/task/period";
import { PeriodType } from "@/domains/task/value-object/period-type";
import { ManHour } from "@/domains/task/man-hour";
import { ManHourType } from "@/domains/task/value-object/man-hour-type";
import type { ITaskFactory } from "@/domains/task/interfaces/task-factory";
import { TaskProgressCalculator } from "@/domains/task/task-progress-calculator";
import type { ProgressMeasurementMethod } from "@/types/progress-measurement";
import type { IWbsAssigneeRepository } from "@/applications/wbs/iwbs-assignee-repository";
import type { IBufferPlanRepository } from "@/applications/buffer/ibuffer-plan-repository";
import { describeDrawnTaskProtection } from "@/domains/buffer/buffer-ledger";
import { calendarDateInTimeZone } from "@/utils/date-util";
import { buildManualSnapshot, buildTombstoneSnapshot } from "./progress-snapshot-input-builder";

export interface CreateTaskCommand {
    name: string;
    wbsId: number;
    phaseId: number;
    yoteiStartDate: Date;
    yoteiEndDate: Date;
    yoteiKosu: number;
    /** 基準（KIJUN）。開始日・終了日・工数はすべて指定するか、すべて省略する */
    kijunStartDate?: Date;
    kijunEndDate?: Date;
    kijunKosu?: number;
    assigneeId?: number;
    status: TaskStatus;
}

const KIJUN_INCOMPLETE_ERROR = "基準は開始日・終了日・工数をすべて指定してください";

type KijunInput = { startDate: Date; endDate: Date; kosu: number };

/**
 * 基準の入力を「すべて省略（null）」「すべて指定（値）」「一部だけ指定（incomplete）」に分ける。
 * 一部だけの基準を受け付けると、欠けた値を推測で埋めることになるため、エラーにする。
 */
function resolveKijunInput(
    startDate: Date | undefined,
    endDate: Date | undefined,
    kosu: number | undefined
): KijunInput | null | "incomplete" {
    const givenCount = [startDate, endDate, kosu].filter((v) => v !== undefined && v !== null).length;
    if (givenCount === 0) return null;
    if (givenCount < 3) return "incomplete";
    return { startDate: startDate!, endDate: endDate!, kosu: kosu! };
}

/**
 * 今の基準から変わるか。編集画面は変更していない基準も送るため、確定後の制限で使う。
 * 画面が扱うのは日付だけなので、時刻の違いは変更とみなさない。
 */
function isKijunChanged(task: Task, kijun: KijunInput): boolean {
    const isSameDate = (current: Date | undefined, next: Date) =>
        current !== undefined &&
        calendarDateInTimeZone(current).getTime() === calendarDateInTimeZone(next).getTime();
    return (
        task.getKijunKosus() !== kijun.kosu ||
        !isSameDate(task.getKijunStart(), kijun.startDate) ||
        !isSameDate(task.getKijunEnd(), kijun.endDate)
    );
}

function planChangeRequired(refusal: string): string {
    return `バッファ計画を確定したWBSでは、${refusal}。計画変更として登録してください`;
}

export interface ITaskApplicationService {
    getTaskById(id: number): Promise<WbsTask | null>;
    getTaskAll(wbsId: number): Promise<WbsTask[]>;
    createTask(command: CreateTaskCommand): Promise<{ success: boolean; id?: number; error?: string }>;
    updateTask(args: { wbsId: number; updateTask: WbsTask }): Promise<{ success: boolean; error?: string; id?: string }>;
    deleteTask(id: number): Promise<{ success: boolean; error?: string }>;
    getTaskStatusCount(wbsId: number): Promise<{ todo: number; inProgress: number; completed: number }>;
    getTaskProgressByPhase(wbsId: number): Promise<Array<{ phase: string; total: number; todo: number; inProgress: number; completed: number }>>;
    getKosuSummary(wbsId: number): Promise<Record<string, { kijun: number; yotei: number; jisseki: number }>>;
    calculateEffectiveProgress(
        status: TaskStatus,
        progressRate: number | null,
        progressMethod: ProgressMeasurementMethod
    ): number;
}

@injectable()
export class TaskApplicationService implements ITaskApplicationService {

    constructor(
        @inject(SYMBOL.ITaskRepository) private readonly taskRepository: ITaskRepository,
        @inject(SYMBOL.ITaskFactory) private readonly taskFactory: ITaskFactory,
        @inject(SYMBOL.IWbsAssigneeRepository) private readonly wbsAssigneeRepository: IWbsAssigneeRepository,
        @inject(SYMBOL.IBufferPlanRepository) private readonly bufferPlanRepository: IBufferPlanRepository,
    ) {
    }

    public async getTaskById(id: number): Promise<WbsTask | null> {
        const task = await this.taskRepository.findById(id);
        if (!task) return null;
        return {
            id: task.id!,
            taskNo: task.taskNo!.getValue(),
            name: task.name,
            status: task.getStatus(),
            assigneeId: task.assigneeId ?? undefined,
            assignee: task.assignee ? {
                id: task.assignee.id!,
                name: task.assignee.name,
                displayName: task.assignee.displayName,
            } : undefined,
            phaseId: task.phaseId ?? undefined,
            phase: task.phase ? {
                id: task.phase.id!,
                name: task.phase.name,
                seq: task.phase.seq,
            } : undefined,
            kijunStart: task.getKijunStart(),
            kijunEnd: task.getKijunEnd(),
            kijunKosu: task.getKijunKosus(),
            yoteiStart: task.getYoteiStart(),
            yoteiEnd: task.getYoteiEnd(),
            yoteiKosu: task.getYoteiKosus(),
            // jissekiStart: task.getJissekiStart(),
            // jissekiEnd: task.getJissekiEnd(),
            // jissekiKosu: task.getJissekiKosus(),
            createdAt: task.createdAt,
            updatedAt: task.updatedAt,
        };
    }

    public async getTaskAll(wbsId: number): Promise<WbsTask[]> {
        const tasks = await this.taskRepository.findAll(wbsId);

        return tasks.map(task => ({
            id: task.id!,
            taskNo: task.taskNo!.getValue(),
            name: task.name,
            status: task.getStatus(),
            assigneeId: task.assigneeId ?? undefined,
            assignee: task.assignee ? {
                id: task.assignee.id!,
                name: task.assignee.name,
                displayName: task.assignee.displayName,
            } : undefined,
            phaseId: task.phaseId ?? undefined,
            phase: task.phase ? {
                id: task.phase.id!,
                name: task.phase.name,
                seq: task.phase.seq,
            } : undefined,
            kijunStart: task.getKijunStart(),
            kijunEnd: task.getKijunEnd(),
            kijunKosu: task.getKijunKosus(),
            yoteiStart: task.getYoteiStart(),
            yoteiEnd: task.getYoteiEnd(),
            yoteiKosu: task.getYoteiKosus(),
            jissekiStart: task.getJissekiStart(),
            jissekiEnd: task.getJissekiEnd(),
            jissekiKosu: task.getJissekiKosus(),
            progressRate: task.progressRate,
            createdAt: task.createdAt,
            updatedAt: task.updatedAt,
        }));
    }

    public async createTask(command: CreateTaskCommand): Promise<{ success: boolean; id?: number; error?: string }> {
        const { name, wbsId, phaseId, yoteiStartDate, yoteiEndDate, yoteiKosu, assigneeId, status } = command;

        const kijun = resolveKijunInput(command.kijunStartDate, command.kijunEndDate, command.kijunKosu);
        if (kijun === "incomplete") {
            return { success: false, error: KIJUN_INCOMPLETE_ERROR };
        }
        if (await this.isBufferPlanConfirmed(wbsId)) {
            return { success: false, error: planChangeRequired("タスクを直接追加できません") };
        }

        const periods = [
            Period.create({
                startDate: yoteiStartDate,
                endDate: yoteiEndDate,
                type: new PeriodType({ type: "YOTEI" }),
                manHours: [
                    ManHour.create({
                        kosu: yoteiKosu,
                        type: new ManHourType({ type: "NORMAL" }),
                    })
                ]
            }),
        ];
        if (kijun) {
            periods.push(
                Period.create({
                    startDate: kijun.startDate,
                    endDate: kijun.endDate,
                    type: new PeriodType({ type: "KIJUN" }),
                    manHours: [
                        ManHour.create({
                            kosu: kijun.kosu,
                            type: new ManHourType({ type: "NORMAL" }),
                        })
                    ]
                })
            );
        }

        const task = Task.create(
            {
                taskNo: await this.taskFactory.createTaskId(wbsId, phaseId),
                wbsId,
                name,
                phaseId,
                assigneeId,
                status: new TaskStatusVO({ status }),
                periods,
            }
        );

        const result = await this.taskRepository.create(task);
        return { success: true, id: result.id };
    }

    public async updateTask(args: { wbsId: number, updateTask: WbsTask }): Promise<{ success: boolean; error?: string; id?: string }> {
        const { wbsId, updateTask } = args;

        const task: Task | null = await this.taskRepository.findById(updateTask.id);
        if (!task) {
            return { success: false, error: "タスクが見つかりません" };
        }

        // 基準は、省略すれば今の値を維持する。一部だけの指定は、タスクを書き換える前に断る
        const kijun = resolveKijunInput(updateTask.kijunStart, updateTask.kijunEnd, updateTask.kijunKosu);
        if (kijun === "incomplete") {
            return { success: false, error: KIJUN_INCOMPLETE_ERROR };
        }
        if (kijun && isKijunChanged(task, kijun)) {
            const refusal = await this.refuseAfterConfirmation(task, "基準を直接変更できません");
            if (refusal) return { success: false, error: refusal };
        }

        // 重複確認 ドメインサービス
        // タスク名が重複しているか確認
        // const tasks = await this.taskRepository.findAll(task.wbsId);
        // if (tasks.some(t => t.name === updateTask.name)) {
        //     return { success: false, error: "タスク名が重複しています" };
        // }

        task.update({
            name: updateTask.name,
            assigneeId: updateTask.assigneeId,
            phaseId: updateTask.phaseId,
            status: new TaskStatusVO({ status: updateTask.status }),
        });
        if (kijun) task.updateKijun(kijun);
        if (updateTask.yoteiStart) task.updateYotei({ startDate: updateTask.yoteiStart, endDate: updateTask.yoteiEnd ?? updateTask.yoteiStart, kosu: updateTask.yoteiKosu ?? 0 });
        if (updateTask.progressRate !== undefined) task.updateProgressRate(updateTask.progressRate);

        // 手動編集も進捗履歴（スナップショット）として記録し、EVMの過去チャートへ反映できるようにする
        const snapshot = await this.buildManualSnapshot(task);
        const result = await this.taskRepository.update(wbsId, task, snapshot);

        return { success: true, id: result.taskNo!.getValue() };

    }

    private async buildManualSnapshot(task: Task): Promise<ManualSnapshotContext> {
        const assignees = await this.wbsAssigneeRepository.findByWbsId(task.wbsId);
        const actuals = task.id !== undefined
            ? await this.taskRepository.findLatestSnapshotActuals(task.id)
            : null;
        return buildManualSnapshot({ task, assignees, actuals, snapshotAt: new Date() });
    }

    /** 確定後は、BAC か基準が変わる変更を、計画変更の記録を通してだけ受け付ける（docs/specs/15-buffer.md 8章） */
    private async isBufferPlanConfirmed(wbsId: number): Promise<boolean> {
        const plan = await this.bufferPlanRepository.findByWbsId(wbsId);
        return plan?.status === "CONFIRMED";
    }

    /**
     * 確定後に、今あるタスクの BAC か基準が変わる変更を断る理由。確定していなければ null。
     * 取り崩しで作ったタスクは計画変更でも扱えないため、取り崩しの取り消しを案内する（同 7.4）
     */
    private async refuseAfterConfirmation(task: Task, refusal: string): Promise<string | null> {
        if (!(await this.isBufferPlanConfirmed(task.wbsId))) return null;
        const ledger = await this.bufferPlanRepository.findLedgerByWbsId(task.wbsId);
        return ledger.isDrawnTask(task.id)
            ? describeDrawnTaskProtection(task.taskNo.getValue())
            : planChangeRequired(refusal);
    }

    public async deleteTask(id: number): Promise<{ success: boolean; error?: string }> {
        try {
            const task = await this.taskRepository.findById(id);
            if (!task) {
                return { success: false, error: "タスクが存在しません" };
            }

            const refusal = await this.refuseAfterConfirmation(task, "タスクを直接削除できません");
            if (refusal) return { success: false, error: refusal };

            const tombstone = buildTombstoneSnapshot(task, new Date());
            await this.taskRepository.delete(id, tombstone);
            return { success: true };
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : "タスクの削除に失敗しました" };
        }
    }

    public async getTaskStatusCount(wbsId: number): Promise<{ todo: number; inProgress: number; completed: number }> {
        const tasks = await this.taskRepository.findByWbsId(wbsId);

        const statusCount = {
            todo: 0,
            inProgress: 0,
            completed: 0,
        };

        tasks.forEach(task => {
            const status = task.status.getStatus();
            switch (status) {
                case 'NOT_STARTED':
                    statusCount.todo++;
                    break;
                case 'IN_PROGRESS':
                    statusCount.inProgress++;
                    break;
                case 'COMPLETED':
                    statusCount.completed++;
                    break;
            }
        });

        return statusCount;
    }

    public async getTaskProgressByPhase(wbsId: number): Promise<Array<{ phase: string; total: number; todo: number; inProgress: number; completed: number }>> {
        // このメソッドの実装には PhaseRepository と Task の統合的な操作が必要
        // 簡略化版として実装（実際の実装では適切なリポジトリ連携が必要）
        const tasks = await this.taskRepository.findByWbsId(wbsId);

        // フェーズごとにタスクをグループ化
        const phaseGroups = new Map<number, Task[]>();
        tasks.forEach(task => {
            if (task.phaseId) {
                if (!phaseGroups.has(task.phaseId)) {
                    phaseGroups.set(task.phaseId, []);
                }
                phaseGroups.get(task.phaseId)!.push(task);
            }
        });

        const progressData: Array<{ phase: string; total: number; todo: number; inProgress: number; completed: number }> = [];

        for (const [phaseId, phaseTasks] of phaseGroups) {
            const statusCount = { todo: 0, inProgress: 0, completed: 0 };

            phaseTasks.forEach(task => {
                const status = task.status.getStatus();
                switch (status) {
                    case 'NOT_STARTED':
                        statusCount.todo++;
                        break;
                    case 'IN_PROGRESS':
                        statusCount.inProgress++;
                        break;
                    case 'COMPLETED':
                        statusCount.completed++;
                        break;
                }
            });

            progressData.push({
                phase: `Phase ${phaseId}`, // 実際はPhaseRepositoryからフェーズ名を取得
                total: phaseTasks.length,
                ...statusCount
            });
        }

        return progressData;
    }

    public async getKosuSummary(wbsId: number): Promise<Record<string, { kijun: number; yotei: number; jisseki: number }>> {
        const tasks = await this.taskRepository.findByWbsId(wbsId);

        const phaseSummary: Record<string, { kijun: number; yotei: number; jisseki: number }> = {};

        tasks.forEach(task => {
            const phaseName = `Phase ${task.phaseId || '未分類'}`;
            if (!phaseSummary[phaseName]) {
                phaseSummary[phaseName] = {
                    kijun: 0,
                    yotei: 0,
                    jisseki: 0,
                };
            }

            // ドメインオブジェクトから工数を取得
            const kijunKosu = task.getKijunKosus();
            const yoteiKosu = task.getYoteiKosus();
            const jissekiKosu = task.getJissekiKosus();

            if (kijunKosu) phaseSummary[phaseName].kijun += kijunKosu;
            if (yoteiKosu) phaseSummary[phaseName].yotei += yoteiKosu;
            if (jissekiKosu) phaseSummary[phaseName].jisseki += jissekiKosu;
        });

        return phaseSummary;
    }

    public calculateEffectiveProgress(
        status: TaskStatus,
        progressRate: number | null,
        progressMethod: ProgressMeasurementMethod
    ): number {
        return TaskProgressCalculator.calculateEffectiveProgress(
            status,
            progressRate,
            progressMethod
        );
    }
}
