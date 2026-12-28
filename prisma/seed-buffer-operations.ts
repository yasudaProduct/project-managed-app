import type { IBufferOperationApplicationService } from "../src/applications/buffer/buffer-operation-application-service";
import type { BufferOperationsDto } from "../src/applications/buffer/buffer-operation-dto";
import type { IBufferPlanApplicationService } from "../src/applications/buffer/buffer-plan-application-service";
import { container } from "../src/lib/inversify.config";
import type { ActionResult } from "../src/types/action-result";
import { SYMBOL } from "../src/types/symbol";

/** バッファ計画を確定し、計画変更を記録済みの WBS（EVM予測検証WBS） */
const CONFIRMED_WBS_ID = 7;
const USER_ID = "dummy01";

/**
 * 確定後のバッファの操作の開発用データを入れる（docs/specs/15-buffer.md 7章）。
 * 追加・取り崩し・取り崩しの取り消し・解放を登録する。すでに操作の記録がある WBS は変更しない。
 * 対象のスコープ変更を使うため、seedPlanChanges の後に呼ぶ。
 */
export async function seedBufferOperations(): Promise<void> {
    const service = container.get<IBufferOperationApplicationService>(SYMBOL.IBufferOperationApplicationService);
    const planService = container.get<IBufferPlanApplicationService>(SYMBOL.IBufferPlanApplicationService);
    const loadHistory = async () => (await planService.getBufferPlan(CONFIRMED_WBS_ID)).history;
    if ((await service.getOperations(CONFIRMED_WBS_ID)) === null) return;
    if ((await loadHistory()).some(({ type }) => type !== "CONFIRM" && type !== "CONFIRM_CANCEL")) return;

    const itemIdOf = async (title: string) => {
        const { items } = await planService.getBufferPlan(CONFIRMED_WBS_ID);
        return requireFound(items.find((item) => item.title === title), title).id;
    };
    /** 最新の状態を読んでから、操作を登録する */
    const run = async (operate: (current: BufferOperationsDto) => Promise<ActionResult<void>>) => {
        const current = requireFound(await service.getOperations(CONFIRMED_WBS_ID), "確定したバッファ計画");
        const result = await operate(current);
        if (!result.success) throw new Error(`バッファの操作を登録できませんでした：${result.error}`);
    };
    const phaseId = ({ phases }: BufferOperationsDto, name: string) =>
        requireFound(phases.find((phase) => phase.name === name), name).id;

    // 追加：帳票のスコープ変更で増えた 40h に、当初と同じ 10% を掛ける
    await run(({ planVersion, scopeChanges }) =>
        service.addBuffer(CONFIRMED_WBS_ID, USER_ID, {
            planVersion,
            item: {
                type: "SCOPE_CHANGE_RATIO",
                title: "帳票の見積もりのブレ",
                scopeChangeId: requireFound(scopeChanges[0], "帳票のスコープ変更").id,
                ratioPct: 10,
                ratioReason: "当初の見積もりのブレと同じ比率",
                releaseCondition: "帳票のテストの完了",
            },
            reason: "帳票の追加に伴い、決裁を変更した",
            approver: "部門長",
            approvedOn: "2026-05-20T00:00:00.000Z",
        })
    );

    // 取り崩し：リスクが発生し、作り直しの作業が必要になった
    const riskItemId = await itemIdOf("外部API仕様の確定遅れ");
    await run((current) =>
        service.drawDown(CONFIRMED_WBS_ID, USER_ID, {
            planVersion: current.planVersion,
            hours: 24,
            cause: { type: "RISK_OCCURRENCE", itemId: riskItemId },
            reason: "外部APIの認証方式が変わり、連携処理の一部を作り直す",
            task: {
                name: "連携処理の作り直し",
                phaseId: phaseId(current, "製造"),
                assigneeId: current.assignees[0]?.id ?? null,
                startDate: "2026-06-15T00:00:00.000Z",
                endDate: "2026-06-19T00:00:00.000Z",
            },
            acceptsShortage: false,
        })
    );

    // 取り崩しの取り消し：計画漏れとして取り崩したが、作業が不要になった
    await run((current) =>
        service.drawDown(CONFIRMED_WBS_ID, USER_ID, {
            planVersion: current.planVersion,
            hours: 6,
            cause: { type: "OMISSION" },
            reason: "移行手順書の作成が計画から漏れていた",
            task: {
                name: "移行手順書の作成",
                phaseId: phaseId(current, "テスト"),
                assigneeId: null,
                startDate: "2026-06-22T00:00:00.000Z",
                endDate: "2026-06-23T00:00:00.000Z",
            },
            acceptsShortage: false,
        })
    );
    const omission = (await loadHistory()).find((entry) => entry.type === "DRAWDOWN" && entry.cause === "OMISSION");
    await run(({ planVersion }) =>
        service.cancelDrawdown(CONFIRMED_WBS_ID, USER_ID, {
            planVersion,
            drawdownEntryId: requireFound(omission, "計画漏れの取り崩し").id,
            reason: "移行手順書は先方が作成することになった",
            task: { handling: "DELETE" },
        })
    );

    // 解放：不要になった分を落とす
    const ratioItemId = await itemIdOf("見積もりのブレ");
    await run(({ planVersion }) =>
        service.release(CONFIRMED_WBS_ID, USER_ID, {
            planVersion,
            itemId: ratioItemId,
            hours: 5,
            reason: "設計が終わり、その分の見積もりのブレに備える必要がなくなった",
        })
    );
}

function requireFound<T>(value: T | null | undefined, name: string): T {
    if (value === null || value === undefined) throw new Error(`バッファの操作の開発用データに必要な「${name}」が見つかりません`);
    return value;
}
