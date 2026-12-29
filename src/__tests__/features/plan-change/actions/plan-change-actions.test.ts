/**
 * @jest-environment node
 */
jest.mock('@/lib/inversify.config', () => ({ container: { get: jest.fn() } }));
jest.mock('@/lib/get-current-user-id', () => ({ getCurrentUserId: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));

import { revalidatePath } from 'next/cache';
import type { PlanChangeInput } from '@/applications/plan-change/plan-change-dto';
import { getPlanChanges, isPlanChangeRequired, registerPlanChange } from '@/features/plan-change/actions/plan-change-actions';
import { getCurrentUserId } from '@/lib/get-current-user-id';
import { container } from '@/lib/inversify.config';

/** 計画変更の Server Action（入力の検証・ログイン） */
describe('plan-change-actions', () => {
  const service = { getPlanChanges: jest.fn(), isPlanChangeRequired: jest.fn(), register: jest.fn() };
  const ok = { success: true, data: { id: 31 } };
  const baseline = { startDate: '2026-10-05T00:00:00.000Z', endDate: '2026-10-09T00:00:00.000Z', manHours: 30 };
  const input: PlanChangeInput = {
    planVersion: 4,
    category: 'SCOPE_CHANGE',
    approval: { isPaid: false, approver: '部門長', approvedOn: '2026-10-01T00:00:00.000Z' },
    description: '帳票の出力を追加する',
    items: [
      { type: 'ADD', name: '帳票の実装', phaseId: 20, assigneeId: null, baseline },
      { type: 'REMOVE', taskId: 2 },
      { type: 'BASELINE_CHANGE', taskId: 1, baseline },
    ],
  };

  beforeEach(() => {
    jest.resetAllMocks();
    (container.get as jest.Mock).mockReturnValue(service);
    (getCurrentUserId as jest.Mock).mockResolvedValue('pm-1');
    service.register.mockResolvedValue(ok);
  });

  it('登録が成功したら、WBSの画面を再検証する', async () => {
    await expect(registerPlanChange(3, input)).resolves.toEqual(ok);

    expect(service.register).toHaveBeenCalledWith(3, 'pm-1', input);
    expect(revalidatePath).toHaveBeenCalledWith('/wbs/3', 'layout');
  });

  it('登録できなかったときは、理由を返して再検証しない', async () => {
    service.register.mockResolvedValue({ success: false, error: '理由' });

    await expect(registerPlanChange(3, input)).resolves.toEqual({ success: false, error: '理由' });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<PlanChangeInput>, string]>([
    ['説明が空', { description: ' ' }, '説明を入力してください'],
    ['承認者が空', { approval: { ...input.approval!, approver: '' } }, '承認者を入力してください'],
    ['変更が0件', { items: [] }, '変更するタスクがありません'],
    ['追加するタスクの名前が空', { items: [{ ...input.items[0], name: ' ' } as PlanChangeInput['items'][number]] }, 'タスク名を入力してください'],
    [
      '基準工数がマイナス',
      { items: [{ type: 'BASELINE_CHANGE', taskId: 1, baseline: { ...baseline, manHours: -1 } }] },
      '基準工数は0以上の数値で入力してください',
    ],
    [
      '日付に時刻が付いている（UTC 0時でない）',
      { items: [{ type: 'BASELINE_CHANGE', taskId: 1, baseline: { ...baseline, startDate: '2026-10-05T15:00:00.000Z' } }] },
      '基準開始日を正しく入力してください',
    ],
  ])('入力が不正なら、理由を返してサービスを呼ばない：%s', async (_name, overrides, error) => {
    await expect(registerPlanChange(3, { ...input, ...overrides })).resolves.toEqual({ success: false, error });
    expect(service.register).not.toHaveBeenCalled();
  });

  it('ログインしていなければ登録できない', async () => {
    (getCurrentUserId as jest.Mock).mockResolvedValue(undefined);

    await expect(registerPlanChange(3, input)).resolves.toEqual({ success: false, error: 'ログインが必要です' });
    expect(service.register).not.toHaveBeenCalled();
  });

  it('計画変更としての登録が必要かを返す', async () => {
    service.isPlanChangeRequired.mockResolvedValue(true);

    await expect(isPlanChangeRequired(3)).resolves.toBe(true);
    expect(service.isPlanChangeRequired).toHaveBeenCalledWith(3);
  });

  it('一覧を取得する', async () => {
    service.getPlanChanges.mockResolvedValue({ planVersion: 4 });

    await expect(getPlanChanges(3)).resolves.toEqual({ planVersion: 4 });
    expect(service.getPlanChanges).toHaveBeenCalledWith(3);
  });
});
