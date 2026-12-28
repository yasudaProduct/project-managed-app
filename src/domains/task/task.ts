import { Assignee } from "./assignee";
import { Phase } from "../phase/phase";
import { TaskStatus } from "./value-object/task-status";
import { Period } from "./period";
import { TaskStatus as TaskStatusType } from "@/types/wbs";
import { ManHour } from "./man-hour";
import { ManHourType } from "./value-object/man-hour-type";
import { PeriodType } from "./value-object/period-type";
import { TaskNo } from "./value-object/task-id";
import { WorkRecord } from "../work-record/work-record";

export class Task {
    public id?: number;
    public taskNo: TaskNo;
    public wbsId: number;
    public name: string;
    public status: TaskStatus;
    public phaseId?: number;
    public phase?: Phase;
    public assigneeId?: number;
    public assignee?: Assignee;
    public periods?: Period[];
    public workRecords?: WorkRecord[];
    public progressRate?: number;
    public readonly createdAt?: Date;
    public readonly updatedAt?: Date;

    private constructor(args: {
        id?: number;
        taskNo: TaskNo;
        wbsId: number;
        name: string;
        assigneeId?: number;
        status: TaskStatus;
        phaseId?: number;
        phase?: Phase;
        assignee?: Assignee;
        periods?: Period[];
        workRecords?: WorkRecord[];
        progressRate?: number;
        createdAt?: Date;
        updatedAt?: Date;
    }) {
        this.id = args.id;
        this.taskNo = args.taskNo;
        this.wbsId = args.wbsId;
        this.name = args.name;
        this.assigneeId = args.assigneeId;
        this.status = args.status;
        this.phaseId = args.phaseId;
        this.phase = args.phase;
        this.assignee = args.assignee;
        this.periods = args.periods;
        this.workRecords = args.workRecords;
        this.progressRate = args.progressRate;
        this.createdAt = args.createdAt;
        this.updatedAt = args.updatedAt;
    }

    public static create(args: {
        taskNo: TaskNo;
        wbsId: number;
        name: string;
        phaseId?: number;
        assigneeId?: number;
        status: TaskStatus;
        periods?: Period[];
        progressRate?: number;
    }): Task {
        return new Task(args);
    }

    public static createFromDb(args:
        {
            id: number;
            taskNo: TaskNo;
            wbsId: number;
            name: string;
            status: TaskStatus;
            assigneeId?: number;
            assignee?: Assignee;
            phaseId?: number;
            phase?: Phase;
            periods?: Period[];
            workRecords?: WorkRecord[];
            progressRate?: number;
            createdAt?: Date;
            updatedAt?: Date;
        }): Task {
        return new Task(args);
    }

    public update(args: { name: string; assigneeId?: number; status: TaskStatus; phaseId?: number; periods?: Period[]; }) {

        if (!args.name) {
            throw new Error("タスク名は必須です");
        }

        if (!args.status) {
            throw new Error("タスクステータスは必須です");
        }

        // 担当者・フェーズは未割当を許容する（DBは nullable、UIも「未割当」を正式サポート）。
        // 以前は必須検証で throw していたが、未割当タスクの日付編集が保存できない不具合の原因だった。

        this.name = args.name;
        this.assigneeId = args.assigneeId;
        this.status = args.status;
        this.phaseId = args.phaseId;
    }

    public updateProgressRate(progressRate: number) {
        if (!Number.isFinite(progressRate) || progressRate < 0 || progressRate > 100) {
            throw new Error("進捗率は0〜100の範囲で指定してください");
        }
        this.progressRate = progressRate;
    }

    public updateYotei(args: { startDate: Date; endDate: Date; kosu: number }) {
        this.upsertNormalPeriod('YOTEI', args);
    }

    /**
     * 基準（KIJUN）の日程と工数を設定する。基準がなければ追加し、あれば書き換える。
     * 既存の期間・工数を書き換えると Period / ManHour の検証が走らないため、書き換える前に検証する。
     */
    public updateKijun(args: { startDate: Date; endDate: Date; kosu: number }) {
        if (args.startDate > args.endDate) {
            throw new Error('期間が不正です');
        }
        if (args.kosu < 0) {
            throw new Error('工数は0以上である必要があります');
        }
        this.upsertNormalPeriod('KIJUN', args);
    }

    /** 指定した種類の最新の期間とその通常工数を書き換える。期間がなければ追加する */
    private upsertNormalPeriod(
        type: 'YOTEI' | 'KIJUN',
        args: { startDate: Date; endDate: Date; kosu: number }
    ) {
        const period = this.periods?.findLast(p => p.type.type === type);

        if (period) {
            period.startDate = args.startDate;
            period.endDate = args.endDate;

            const manHour = period.manHours.findLast(m => m.type.type === 'NORMAL');
            if (manHour) {
                manHour.kosu = args.kosu;
            } else {
                period.manHours.push(ManHour.create({ type: new ManHourType({ type: 'NORMAL' }), kosu: args.kosu }));
            }
        } else {
            const manHour = ManHour.create({ type: new ManHourType({ type: 'NORMAL' }), kosu: args.kosu });
            this.periods?.push(Period.create({ type: new PeriodType({ type }), startDate: args.startDate, endDate: args.endDate, manHours: [manHour] }));
        }
    }

    public getStatus(): TaskStatusType {
        return this.status.getStatus();
    }

    /**
     * 着手済みか（docs/specs/15-buffer.md 3章）。状態が未着手以外・作業実績がある・進捗率が0%より大きい、のいずれか。
     * 作業実績も見るため、workRecords を読み込んだタスクで使う（findById では読み込まれない）。
     */
    public isStarted(): boolean {
        return (
            this.getStatus() !== 'NOT_STARTED' ||
            (this.getJissekiKosus() ?? 0) > 0 ||
            (this.progressRate ?? 0) > 0
        );
    }

    public getKijunStart(): Date | undefined {
        // TODO: 同一typeが複数ある想定ある？バリデーションを設けておくべきかも
        return this.periods?.findLast(
            p => p.type.type === 'KIJUN'
        )?.startDate;
    }

    public getKijunEnd(): Date | undefined {
        return this.periods?.findLast(
            p => p.type.type === 'KIJUN'
        )?.endDate;
    }

    public getKijunKosus(): number | undefined {
        return this.periods?.findLast(
            p => p.type.type === 'KIJUN'
        )?.manHours.findLast(
            k => k.type.type === 'NORMAL'
        )?.kosu;
    }

    public getYoteiStart(): Date | undefined {
        return this.periods?.findLast(
            p => p.type.type === 'YOTEI'
        )?.startDate;
    }

    public getYoteiEnd(): Date | undefined {
        return this.periods?.findLast(
            p => p.type.type === 'YOTEI'
        )?.endDate;
    }

    public getYoteiKosus(): number | undefined {
        return this.periods?.findLast(
            p => p.type.type === 'YOTEI'
        )?.manHours.findLast(
            k => k.type.type === 'NORMAL'
        )?.kosu;
    }

    public getJissekiStart(): Date | undefined {
        // 最小のstartDateを取得
        return this.workRecords?.sort((a, b) => b.startDate!.getTime() - a.startDate!.getTime())
            .findLast(w => w.startDate)?.startDate;
    }

    public getJissekiEnd(): Date | undefined {
        return this.workRecords?.sort((a, b) => (a.endDate?.getTime() ?? 0) - (b.endDate?.getTime() ?? 0))
            .findLast(w => w.endDate)?.endDate;
    }

    public getJissekiKosus(): number | undefined {
        return this.workRecords?.reduce((acc, workRecord) => acc + (workRecord.manHours ?? 0), 0);
    }
}