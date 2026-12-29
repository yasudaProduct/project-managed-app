/**
 * @jest-environment node
 */
jest.mock('@/lib/inversify.config', () => ({ container: { get: jest.fn() } }));
jest.mock('@/lib/get-current-user-id', () => ({ getCurrentUserId: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));

import { revalidatePath } from 'next/cache';
import {
  addBufferItem,
  cancelBufferConfirmation,
  confirmBufferPlan,
  deleteBufferItem,
  previewBufferConfirmation,
  updateBufferItem,
} from '@/features/buffer/actions/buffer-actions';
import { getCurrentUserId } from '@/lib/get-current-user-id';
import { container } from '@/lib/inversify.config';

/** バッファ計画の Server Action（入力の検証・ログイン・機能フラグ） */
describe('buffer-actions', () => {
  const service = {
    getBufferPlan: jest.fn(),
    addItem: jest.fn(),
    updateItem: jest.fn(),
    deleteItem: jest.fn(),
    previewConfirmation: jest.fn(),
    confirm: jest.fn(),
    cancelConfirmation: jest.fn(),
  };
  const ok = { success: true, data: undefined };
  const ratio = {
    type: 'RATIO' as const,
    title: '見積もりのブレ',
    phaseId: null,
    ratioPct: 10,
    ratioReason: '過去の実績',
    releaseCondition: null,
  };
  const summary = {
    version: 1,
    securedHours: 100,
    securedAmount: 500000,
    initialBacHours: 1000,
    initialBacAmount: 5000000,
    hourlyRate: 5000,
  };
  const originalFlag = process.env.BUFFER_CONFIRMATION_ENABLED;

  beforeEach(() => {
    jest.resetAllMocks();
    (container.get as jest.Mock).mockReturnValue(service);
    (getCurrentUserId as jest.Mock).mockResolvedValue('pm-1');
    Object.values(service).forEach((mock) => mock.mockResolvedValue(ok));
    process.env.BUFFER_CONFIRMATION_ENABLED = 'true';
  });
  afterAll(() => {
    if (originalFlag === undefined) delete process.env.BUFFER_CONFIRMATION_ENABLED;
    else process.env.BUFFER_CONFIRMATION_ENABLED = originalFlag;
  });

  describe('明細', () => {
    it('登録・更新・削除が成功したら、WBSの画面を再検証する', async () => {
      await expect(addBufferItem(3, ratio)).resolves.toEqual(ok);
      await expect(updateBufferItem(3, 8, ratio)).resolves.toEqual(ok);
      await expect(deleteBufferItem(3, 8)).resolves.toEqual(ok);

      expect(service.addItem).toHaveBeenCalledWith(3, ratio);
      expect(service.updateItem).toHaveBeenCalledWith(3, 8, ratio);
      expect(service.deleteItem).toHaveBeenCalledWith(3, 8);
      expect(revalidatePath).toHaveBeenCalledTimes(3);
    });

    it('入力が不正なら、最初の理由を返してサービスを呼ばない', async () => {
      await expect(addBufferItem(3, { ...ratio, ratioPct: 0 })).resolves.toEqual({
        success: false,
        error: '比率は0より大きく100以下の数値で入力してください',
      });
      await expect(addBufferItem(3, { ...ratio, title: ' ' })).resolves.toEqual({
        success: false,
        error: '内容を入力してください',
      });
      expect(service.addItem).not.toHaveBeenCalled();
    });

    it('明細の登録は、機能フラグが無効でも使える（隠すのは確定の操作だけ）', async () => {
      delete process.env.BUFFER_CONFIRMATION_ENABLED;

      await expect(addBufferItem(3, ratio)).resolves.toEqual(ok);
    });
  });

  describe('確定と取り消し', () => {
    it('ログイン中のユーザーを確定者・取り消した人として渡す', async () => {
      await expect(confirmBufferPlan(3, summary)).resolves.toEqual(ok);
      await expect(cancelBufferConfirmation(3, '入力の誤り')).resolves.toEqual(ok);

      expect(service.confirm).toHaveBeenCalledWith(3, 'pm-1', summary);
      expect(service.cancelConfirmation).toHaveBeenCalledWith(3, 'pm-1', '入力の誤り');
    });

    it('ログインしていなければ受け付けない', async () => {
      (getCurrentUserId as jest.Mock).mockResolvedValue(null);

      await expect(confirmBufferPlan(3, summary)).resolves.toEqual({ success: false, error: 'ログインが必要です' });
      await expect(cancelBufferConfirmation(3, '誤り')).resolves.toEqual({ success: false, error: 'ログインが必要です' });
      expect(service.confirm).not.toHaveBeenCalled();
      expect(service.cancelConfirmation).not.toHaveBeenCalled();
    });

    it.each([undefined, '', 'false', '1'])('機能フラグが %p なら、確認・確定・取り消しを受け付けない', async (flag) => {
      if (flag === undefined) delete process.env.BUFFER_CONFIRMATION_ENABLED;
      else process.env.BUFFER_CONFIRMATION_ENABLED = flag;
      const refused = { success: false, error: 'バッファ計画の確定は、まだ利用できません' };

      await expect(previewBufferConfirmation(3)).resolves.toEqual(refused);
      await expect(confirmBufferPlan(3, summary)).resolves.toEqual(refused);
      await expect(cancelBufferConfirmation(3, '誤り')).resolves.toEqual(refused);
      expect(service.previewConfirmation).not.toHaveBeenCalled();
      expect(service.confirm).not.toHaveBeenCalled();
      expect(service.cancelConfirmation).not.toHaveBeenCalled();
    });
  });
});
