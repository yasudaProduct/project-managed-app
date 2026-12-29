/**
 * @jest-environment node
 */
jest.mock('@/lib/inversify.config', () => ({ container: { get: jest.fn() } }));
jest.mock('@/lib/get-current-user-id', () => ({ getCurrentUserId: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));

import { revalidatePath } from 'next/cache';
import type {
  BufferAdditionInput,
  BufferDrawdownCancelInput,
  BufferDrawdownInput,
  BufferReleaseInput,
  BufferRiskReviewInput,
} from '@/applications/buffer/buffer-operation-dto';
import {
  addBuffer,
  cancelBufferDrawdown,
  drawDownBuffer,
  getBufferOperations,
  releaseBuffer,
  reviewBufferRisk,
} from '@/features/buffer/actions/buffer-operation-actions';
import { getCurrentUserId } from '@/lib/get-current-user-id';
import { container } from '@/lib/inversify.config';

/** 確定後のバッファの操作の Server Action（入力の検証・ログイン） */
describe('buffer-operation-actions', () => {
  const service = {
    getOperations: jest.fn(),
    addBuffer: jest.fn(),
    drawDown: jest.fn(),
    cancelDrawdown: jest.fn(),
    release: jest.fn(),
    reviewRisk: jest.fn(),
  };
  const ok = { success: true, data: undefined };
  const planVersion = 4;

  const addition: BufferAdditionInput = {
    planVersion,
    item: {
      type: 'SCOPE_CHANGE_RATIO',
      title: '追加した範囲のブレ',
      scopeChangeId: 31,
      ratioPct: 10,
      ratioReason: '当初と同じ',
      releaseCondition: null,
    },
    reason: '決裁の変更',
    approver: '部門長',
    approvedOn: '2026-10-16T00:00:00.000Z',
  };
  const drawdown: BufferDrawdownInput = {
    planVersion,
    hours: 40,
    cause: { type: 'RISK_OCCURRENCE', itemId: 2 },
    reason: '作り直しが必要になった',
    task: {
      name: '連携処理の作り直し',
      phaseId: 20,
      assigneeId: null,
      startDate: '2026-10-26T00:00:00.000Z',
      endDate: '2026-10-30T00:00:00.000Z',
    },
    acceptsShortage: false,
  };
  const cancel: BufferDrawdownCancelInput = {
    planVersion,
    drawdownEntryId: 51,
    reason: '範囲外の作業と分かった',
    task: { handling: 'RECLASSIFY', approval: { isPaid: true, approver: '部門長', approvedOn: '2026-10-19T00:00:00.000Z' } },
  };
  const release: BufferReleaseInput = { planVersion, itemId: 2, hours: 30, reason: '仕様が確定した' };
  const review: BufferRiskReviewInput = { planVersion, itemId: 2, status: 'CLOSED', probabilityLevel: 'HIGH' };

  beforeEach(() => {
    jest.resetAllMocks();
    (container.get as jest.Mock).mockReturnValue(service);
    (getCurrentUserId as jest.Mock).mockResolvedValue('pm-1');
    Object.values(service).forEach((mock) => mock.mockResolvedValue(ok));
  });

  it('操作が成功したら、WBSの画面を再検証する', async () => {
    await expect(addBuffer(3, addition)).resolves.toEqual(ok);
    await expect(drawDownBuffer(3, drawdown)).resolves.toEqual(ok);
    await expect(cancelBufferDrawdown(3, cancel)).resolves.toEqual(ok);
    await expect(releaseBuffer(3, release)).resolves.toEqual(ok);
    await expect(reviewBufferRisk(3, review)).resolves.toEqual(ok);

    expect(service.addBuffer).toHaveBeenCalledWith(3, 'pm-1', addition);
    expect(service.drawDown).toHaveBeenCalledWith(3, 'pm-1', drawdown);
    expect(service.cancelDrawdown).toHaveBeenCalledWith(3, 'pm-1', cancel);
    expect(service.release).toHaveBeenCalledWith(3, 'pm-1', release);
    expect(service.reviewRisk).toHaveBeenCalledWith(3, review);
    expect((revalidatePath as jest.Mock).mock.calls).toEqual(Array(5).fill(['/wbs/3', 'layout']));
  });

  it('操作できなかったときは、理由を返して再検証しない', async () => {
    service.release.mockResolvedValue({ success: false, error: '理由' });

    await expect(releaseBuffer(3, release)).resolves.toEqual({ success: false, error: '理由' });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('ログインしていなければ、どの操作もできない', async () => {
    (getCurrentUserId as jest.Mock).mockResolvedValue(undefined);
    const refused = { success: false, error: 'ログインが必要です' };

    await expect(addBuffer(3, addition)).resolves.toEqual(refused);
    await expect(drawDownBuffer(3, drawdown)).resolves.toEqual(refused);
    await expect(cancelBufferDrawdown(3, cancel)).resolves.toEqual(refused);
    await expect(releaseBuffer(3, release)).resolves.toEqual(refused);
    await expect(reviewBufferRisk(3, review)).resolves.toEqual(refused);
    Object.values(service).forEach((mock) => expect(mock).not.toHaveBeenCalled());
  });

  it.each<[string, () => Promise<unknown>, string]>([
    ['追加：承認者が空', () => addBuffer(3, { ...addition, approver: ' ' }), '承認者を入力してください'],
    [
      '追加：承認日に時刻が付いている（UTC 0時でない）',
      () => addBuffer(3, { ...addition, approvedOn: '2026-10-15T15:00:00.000Z' }),
      '承認日を正しく入力してください',
    ],
    [
      '追加：比率が範囲外',
      () => addBuffer(3, { ...addition, item: { ...addition.item, ratioPct: 101 } as BufferAdditionInput['item'] }),
      '比率は0より大きく100以下の数値で入力してください',
    ],
    ['取り崩し：工数が0', () => drawDownBuffer(3, { ...drawdown, hours: 0 }), '工数は0より大きい数値で入力してください'],
    [
      '取り崩し：発生したリスクを選んでいない',
      () =>
        drawDownBuffer(3, {
          ...drawdown,
          cause: { type: 'RISK_OCCURRENCE' } as unknown as BufferDrawdownInput['cause'],
        }),
      '発生したリスクを選択してください',
    ],
    [
      '取り崩し：タスク名が空',
      () => drawDownBuffer(3, { ...drawdown, task: { ...drawdown.task, name: '' } }),
      'タスク名を入力してください',
    ],
    ['取り消し：理由が空', () => cancelBufferDrawdown(3, { ...cancel, reason: '' }), '取り消しの理由を入力してください'],
    ['解放：工数が数値でない', () => releaseBuffer(3, { ...release, hours: NaN }), '工数は0より大きい数値で入力してください'],
    ['解放：理由が空', () => releaseBuffer(3, { ...release, reason: ' ' }), '解放の理由を入力してください'],
    [
      '見直し：状態が不正',
      () => reviewBufferRisk(3, { ...review, status: 'UNKNOWN' as BufferRiskReviewInput['status'] }),
      '状態を選択してください',
    ],
  ])('入力が不正なら、理由を返してサービスを呼ばない：%s', async (_name, run, error) => {
    await expect(run()).resolves.toEqual({ success: false, error });
    Object.values(service).forEach((mock) => expect(mock).not.toHaveBeenCalled());
  });

  it('操作の画面に必要な情報を取得する', async () => {
    service.getOperations.mockResolvedValue(null);

    await expect(getBufferOperations(3)).resolves.toBeNull();
    expect(service.getOperations).toHaveBeenCalledWith(3);
  });
});
