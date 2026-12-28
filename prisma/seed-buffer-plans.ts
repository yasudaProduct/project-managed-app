import { resolveBaselines } from "../src/domains/buffer/buffer-baseline";
import { RatioBufferItem, RiskBufferItem, type BufferItem } from "../src/domains/buffer/buffer-item";
import { DEFAULT_COST_PER_HOUR } from "../src/domains/evm/evm-constants";
import { BufferPlanRepository } from "../src/infrastructures/buffer/buffer-plan-repository";
import prisma from "../src/lib/prisma/prisma";

const repository = new BufferPlanRepository();

/**
 * バッファ計画の開発用データを入れる（docs/specs/15-buffer.md）。
 * すでにバッファ計画がある WBS は変更しない。
 * タスクの期間を作るため、全プロジェクトのタスクを入れた後に呼ぶ（seed.ts はタスクと期間の ID をそろえているため）。
 */
export async function seedBufferPlans(): Promise<void> {
    // 確定済みの例：EVM予測検証WBS（300h）。確保量 62h に対し、超過 20h。
    // この後のシードで計画変更とバッファの操作を加えると、消化率が出来高率を大きく上回り「危険」になる
    await seedPlan({
        wbsId: 7,
        createItems: () => [
            RiskBufferItem.create({
                title: "外部API仕様の確定遅れ",
                riskDescription: "先方の仕様確定が遅れる → 仮の仕様で作り始める → 確定後に作り直しと再テストが発生する",
                impactHours: 80,
                impactBreakdown: "連携処理の作り直し 60h、再テスト 20h",
                probabilityLevel: "MEDIUM",
                probabilityPct: 40,
                probabilityReason: "前回の案件でも確定が2週間遅れた",
                releaseCondition: "外部API仕様の確定",
            }),
            RatioBufferItem.create({
                title: "見積もりのブレ",
                phaseId: null,
                ratioPct: 10,
                ratioReason: "類似案件の見積もり精度が±10%程度",
            }),
        ],
        confirmation: { confirmedOn: new Date("2026-04-01T00:00:00.000Z"), confirmedBy: "dummy01" },
    });

    // 計画中（未確定）の例：ガント検証WBS。比率の対象を工程（開発）にしている
    await seedPlan({
        wbsId: 8,
        createItems: (phaseIds) => [
            RatioBufferItem.create({
                title: "開発工程の見積もりのブレ",
                phaseId: phaseIds.get("D3") ?? null,
                ratioPct: 15,
                ratioReason: "新しいフレームワークを使うため、開発の見積もりの確度が低い",
            }),
            RiskBufferItem.create({
                title: "主要メンバーの離脱",
                riskDescription: "別案件の都合で主要メンバーが抜ける → 引き継ぎが必要になる → 開発が遅れる",
                impactHours: 60,
                impactBreakdown: "引き継ぎ 20h、後任の立ち上がり 40h",
                probabilityLevel: "LOW",
                probabilityPct: 10,
                probabilityReason: "今のところ異動の予定はない",
                releaseCondition: "結合テストの完了",
            }),
        ],
        confirmation: null,
    });
}

type SeedPlan = {
    wbsId: number;
    /** 工程コード → 工程ID を受け取り、明細を作る */
    createItems: (phaseIds: Map<string, number>) => BufferItem[];
    confirmation: { confirmedOn: Date; confirmedBy: string } | null;
};

async function seedPlan({ wbsId, createItems, confirmation }: SeedPlan): Promise<void> {
    if (await repository.findByWbsId(wbsId)) return;

    const phases = await prisma.wbsPhase.findMany({ where: { wbsId }, select: { id: true, code: true } });
    for (const item of createItems(new Map(phases.map((phase) => [phase.code, phase.id])))) {
        await repository.addItem(wbsId, item);
    }
    if (!confirmation) return;

    const plan = await repository.findByWbsId(wbsId);
    const { baselineTasks, fills } = resolveBaselines(await repository.findSourceTasks(wbsId));
    const confirmed = plan!.confirm({
        tasks: baselineTasks,
        hourlyRate: DEFAULT_COST_PER_HOUR,
        rateMethod: "AVERAGE_RATE",
        ...confirmation,
    });
    if (!(await repository.confirm(confirmed, fills))) {
        throw new Error(`バッファ計画を確定できませんでした（wbsId: ${wbsId}）`);
    }
}
