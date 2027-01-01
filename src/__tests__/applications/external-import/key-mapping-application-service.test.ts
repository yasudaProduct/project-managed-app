import { KeyMappingApplicationService } from '@/applications/external-import/key-mapping-application-service';
import type { IExternalKeyMappingRepository } from '@/applications/external-import/iexternal-key-mapping-repository';
import type { IImportSourceRepository } from '@/applications/external-import/iimport-source-repository';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import type { IWbsRepository } from '@/applications/wbs/iwbs-repository';
import { User } from '@/domains/user/user';
import type { Wbs } from '@/domains/wbs/wbs';

describe('KeyMappingApplicationService', () => {
  let keyMappingRepository: jest.Mocked<IExternalKeyMappingRepository>;
  let sourceRepository: jest.Mocked<Pick<IImportSourceRepository, 'findById'>>;
  let service: KeyMappingApplicationService;

  beforeEach(() => {
    keyMappingRepository = {
      findBySourceAndKind: jest.fn(),
      findBySource: jest.fn().mockResolvedValue([
        { id: 1, sourceId: 7, kind: 'USER', externalKey: 'E-100', internalId: 'A0034', updatedBy: 'A0012', updatedAt: new Date('2027-01-01T03:00:00.000Z') },
        { id: 2, sourceId: 7, kind: 'USER', externalKey: 'E-200', internalId: 'RETIRED', updatedBy: null, updatedAt: new Date('2027-01-01T04:00:00.000Z') },
      ]),
      findById: jest.fn().mockResolvedValue({ id: 1, sourceId: 7, kind: 'USER', externalKey: 'E-100', internalId: 'A0034', updatedBy: null, updatedAt: new Date() }),
      save: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    sourceRepository = { findById: jest.fn().mockResolvedValue({ id: 7, name: 'グループウェア', description: null }) };
    const userRepository = {
      findAll: jest.fn().mockResolvedValue([
        User.createFromDb({ id: 'A0012', name: '山田 太郎', email: 'yamada@example.com', displayName: '山田', costPerHour: 3000 }),
        User.createFromDb({ id: 'A0034', name: '佐藤 花子', email: 'sato@example.com', displayName: '佐藤', costPerHour: 3000 }),
      ]),
    } as unknown as IUserRepository;
    const wbsRepository = {
      findAll: jest.fn().mockResolvedValue([
        { id: 10, name: 'PROJ-A' },
        { id: 20, name: 'PROJ-B' },
      ] as unknown as Wbs[]),
    } as unknown as IWbsRepository;
    service = new KeyMappingApplicationService(
      keyMappingRepository,
      sourceRepository as unknown as IImportSourceRepository,
      userRepository,
      wbsRepository
    );
  });

  describe('プロジェクトキー（WBS への対応）', () => {
    it('対応づける先の候補（WBS）を返す', async () => {
      expect(await service.listTargets('PROJECT')).toEqual([{ id: '10', name: 'PROJ-A' }, { id: '20', name: 'PROJ-B' }]);
    });

    it('プロジェクトキーを WBS に対応づける', async () => {
      const result = await service.save({ sourceId: 7, kind: 'PROJECT', externalKey: 'P-001', internalId: '20', userId: 'A0012' });

      expect(result).toEqual({ success: true, data: undefined });
      expect(keyMappingRepository.save).toHaveBeenCalledWith({ sourceId: 7, kind: 'PROJECT', externalKey: 'P-001', internalId: '20', updatedBy: 'A0012' });
    });

    it('ない WBS には対応づけない', async () => {
      expect(await service.save({ sourceId: 7, kind: 'PROJECT', externalKey: 'P-001', internalId: '999', userId: 'A0012' })).toEqual({
        success: false, error: '対応づける先の WBS が見つかりません',
      });
    });

    it('一覧では、対応づく先の WBS の名前を返す', async () => {
      keyMappingRepository.findBySource.mockResolvedValue([
        { id: 3, sourceId: 7, kind: 'PROJECT', externalKey: 'P-001', internalId: '20', updatedBy: null, updatedAt: new Date('2027-01-01T05:00:00.000Z') },
      ]);

      expect(await service.list(7)).toEqual([
        { id: 3, kind: 'PROJECT', externalKey: 'P-001', internalId: '20', internalName: 'PROJ-B', updatedAt: '2027-01-01T05:00:00.000Z', updatedByName: null },
      ]);
    });
  });

  it('送信元のキーの対応を、対応づく先と更新者の名前つきで返す（先がいなくなっていれば名前は null）', async () => {
    expect(await service.list(7)).toEqual([
      { id: 1, kind: 'USER', externalKey: 'E-100', internalId: 'A0034', internalName: '佐藤 花子', updatedAt: '2027-01-01T03:00:00.000Z', updatedByName: '山田 太郎' },
      { id: 2, kind: 'USER', externalKey: 'E-200', internalId: 'RETIRED', internalName: null, updatedAt: '2027-01-01T04:00:00.000Z', updatedByName: null },
    ]);
  });

  it('送信元を返す（なければ null）', async () => {
    expect(await service.findSource(7)).toEqual({ id: 7, name: 'グループウェア' });

    sourceRepository.findById.mockResolvedValue(null);
    expect(await service.findSource(99)).toBeNull();
  });

  it('対応づける先の候補（利用者）を返す', async () => {
    expect(await service.listTargets('USER')).toEqual([{ id: 'A0012', name: '山田 太郎' }, { id: 'A0034', name: '佐藤 花子' }]);
  });

  describe('save', () => {
    it('外部のキーの前後の空白を除いて登録する', async () => {
      const result = await service.save({ sourceId: 7, kind: 'USER', externalKey: ' E-300 ', internalId: 'A0012', userId: 'A0012' });

      expect(result).toEqual({ success: true, data: undefined });
      expect(keyMappingRepository.save).toHaveBeenCalledWith({ sourceId: 7, kind: 'USER', externalKey: 'E-300', internalId: 'A0012', updatedBy: 'A0012' });
    });

    it('いない利用者には対応づけない', async () => {
      expect(await service.save({ sourceId: 7, kind: 'USER', externalKey: 'E-300', internalId: 'NOBODY', userId: 'A0012' })).toEqual({
        success: false, error: '対応づける先の利用者が見つかりません',
      });
      expect(keyMappingRepository.save).not.toHaveBeenCalled();
    });

    it('外部のキーが空なら登録しない', async () => {
      expect(await service.save({ sourceId: 7, kind: 'USER', externalKey: '  ', internalId: 'A0012', userId: 'A0012' })).toEqual({
        success: false, error: '外部のキーを入力してください',
      });
    });

    it('ない送信元には登録しない', async () => {
      sourceRepository.findById.mockResolvedValue(null);

      expect(await service.save({ sourceId: 99, kind: 'USER', externalKey: 'E-300', internalId: 'A0012', userId: 'A0012' })).toEqual({
        success: false, error: '送信元が見つかりません',
      });
    });
  });

  describe('delete', () => {
    it('その送信元の対応を削除する', async () => {
      expect(await service.delete(7, 1)).toEqual({ success: true, data: undefined });
      expect(keyMappingRepository.delete).toHaveBeenCalledWith(1);
    });

    it('別の送信元の対応は削除しない', async () => {
      expect(await service.delete(8, 1)).toEqual({ success: false, error: 'キーの対応が見つかりません' });
      expect(keyMappingRepository.delete).not.toHaveBeenCalled();
    });
  });
});
