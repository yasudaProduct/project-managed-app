import type { PlanChangeInput, PlanChangeItemInput } from "../src/applications/plan-change/plan-change-dto";
import { PlanChangeApplicationService } from "../src/applications/plan-change/plan-change-application-service";
import { TaskFactory } from "../src/applications/task/task-factory";
import { BufferPlanRepository } from "../src/infrastructures/buffer/buffer-plan-repository";
import { PhaseRepository } from "../src/infrastructures/phase/phase-repository";
import { PlanChangeRepository } from "../src/infrastructures/plan-change/plan-change-repository";
import { TaskRepository } from "../src/infrastructures/task/task-repository";
import { UserRepository } from "../src/infrastructures/user/user-repository";
import { WbsAssigneeRepository } from "../src/infrastructures/wbs/wbs-assignee-repository";

/** バッファ計画を確定済みの WBS（EVM予測検証WBS） */
const CONFIRMED_WBS_ID = 7;

/**
 * 計画変更の記録の開発用データを入れる（docs/specs/15-buffer.md 8章）。
 * 3つの区分を1件ずつ登録し、BAC を当初の 300h から 342h に変える。すでに記録がある WBS は変更しない。
 * seed.ts が入れるタスクは、再実行したときに元の値へ戻るため、削除と基準の変更はここで追加したタスクだけに行う。
 */
export async function seedPlanChanges(): Promise<void> {
    const taskRepository = new TaskRepository();
    const phaseRepository = new PhaseRepository();
    const service = new PlanChangeApplicationService(
        new PlanChangeRepository(),
        new BufferPlanRepository(),
        taskRepository,
        new TaskFactory(taskRepository, phaseRepository),
        phaseRepository,
        new WbsAssigneeRepository(),
        new UserRepository()
    );
    const { planVersion, changes, phases, assignees } = await service.getPlanChanges(CONFIRMED_WBS_ID);
    if (planVersion === null || changes.length > 0) return;

    const phaseId = (name: string) => requireFound(phases.find((phase) => phase.name === name), name).id;
    const register = async (createInput: () => Promise<Omit<PlanChangeInput, "planVersion">>) => {
        const { planVersion } = await service.getPlanChanges(CONFIRMED_WBS_ID);
        const result = await service.register(CONFIRMED_WBS_ID, "dummy01", {
            planVersion: requireFound(planVersion, "計画の版"),
            ...(await createInput()),
        });
        if (!result.success) throw new Error(`計画変更を登録できませんでした：${result.error}`);
    };
    const taskIdOf = async (name: string) => {
        const { tasks } = await service.getPlanChanges(CONFIRMED_WBS_ID);
        return requireFound(tasks.find((task) => task.name === name), name).taskId;
    };
    const addTask = (name: string, phase: string, baseline: PlannedBaseline): PlanChangeItemInput => ({
        type: "ADD",
        name,
        phaseId: phaseId(phase),
        assigneeId: assignees[0]?.id ?? null,
        baseline,
    });

    await register(async () => ({
        category: "SCOPE_CHANGE",
        approval: { isPaid: false, approver: "部門長", approvedOn: "2026-05-15T00:00:00.000Z" },
        description: "監査対応の帳票を追加する",
        items: [
            addTask("帳票の実装", "製造", baselineOf("2026-06-01", "2026-06-12", 30)),
            addTask("帳票のテスト", "テスト", baselineOf("2026-06-15", "2026-06-19", 10)),
        ],
    }));
    await register(async () => ({
        category: "REPLAN",
        approval: null,
        description: "帳票の実装を、集計処理と画面に分ける",
        items: [
            { type: "REMOVE", taskId: await taskIdOf("帳票の実装") },
            addTask("帳票の集計処理", "製造", baselineOf("2026-06-01", "2026-06-05", 18)),
            addTask("帳票の画面", "製造", baselineOf("2026-06-08", "2026-06-12", 12)),
        ],
    }));
    await register(async () => ({
        category: "CORRECTION",
        approval: null,
        description: "帳票のテストの工数の入力誤りを直す（試験データの準備の2hが抜けていた）",
        items: [
            {
                type: "BASELINE_CHANGE",
                taskId: await taskIdOf("帳票のテスト"),
                baseline: baselineOf("2026-06-15", "2026-06-19", 12),
            },
        ],
    }));
}

type PlannedBaseline = Extract<PlanChangeItemInput, { type: "ADD" }>["baseline"];

function baselineOf(start: string, end: string, manHours: number): PlannedBaseline {
    return { startDate: `${start}T00:00:00.000Z`, endDate: `${end}T00:00:00.000Z`, manHours };
}

function requireFound<T>(value: T | null | undefined, name: string): T {
    if (value === null || value === undefined) throw new Error(`計画変更の開発用データに必要な「${name}」が見つかりません`);
    return value;
}
