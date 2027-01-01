import { KeyResolver } from '@/applications/external-import/key-resolver';
import type { IExternalKeyMappingRepository } from '@/applications/external-import/iexternal-key-mapping-repository';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import { User } from '@/domains/user/user';

describe('KeyResolver', () => {
  const userRepository = {
    findAll: jest.fn().mockResolvedValue([
      User.createFromDb({ id: 'A0012', name: '山田 太郎', email: 'yamada@example.com', displayName: '山田', costPerHour: 3000 }),
      User.createFromDb({ id: 'A0034', name: '佐藤 花子', email: 'sato@example.com', displayName: '佐藤', costPerHour: 3000 }),
    ]),
  } as unknown as jest.Mocked<IUserRepository>;
  let keyMappingRepository: jest.Mocked<Pick<IExternalKeyMappingRepository, 'findBySourceAndKind'>>;
  let resolver: KeyResolver;

  beforeEach(() => {
    keyMappingRepository = { findBySourceAndKind: jest.fn().mockResolvedValue([]) };
    resolver = new KeyResolver(userRepository, keyMappingRepository as unknown as IExternalKeyMappingRepository);
  });

  it('利用者キーがユーザーIDと同じ利用者に対応づける', async () => {
    const resolved = await resolver.resolveUsers(7, ['A0012', 'Z9999', 'A0034']);

    expect(resolved.get('A0012')).toEqual({ id: 'A0012', name: '山田 太郎' });
    expect(resolved.get('A0034')).toEqual({ id: 'A0034', name: '佐藤 花子' });
    expect(resolved.has('Z9999')).toBe(false);
  });

  it('メールアドレスでは対応づけない', async () => {
    const resolved = await resolver.resolveUsers(7, ['yamada']);

    expect(resolved.size).toBe(0);
  });

  it('送信元のキーの対応表にあるキーは、対応表の利用者に対応づける', async () => {
    keyMappingRepository.findBySourceAndKind.mockResolvedValue([
      { id: 1, sourceId: 7, kind: 'USER', externalKey: 'E-100', internalId: 'A0034', updatedBy: null, updatedAt: new Date() },
    ]);

    const resolved = await resolver.resolveUsers(7, ['E-100']);

    expect(keyMappingRepository.findBySourceAndKind).toHaveBeenCalledWith(7, 'USER');
    expect(resolved.get('E-100')).toEqual({ id: 'A0034', name: '佐藤 花子' });
  });

  it('対応表は、ユーザーIDとの一致より優先する', async () => {
    keyMappingRepository.findBySourceAndKind.mockResolvedValue([
      { id: 1, sourceId: 7, kind: 'USER', externalKey: 'A0012', internalId: 'A0034', updatedBy: null, updatedAt: new Date() },
    ]);

    const resolved = await resolver.resolveUsers(7, ['A0012']);

    expect(resolved.get('A0012')).toEqual({ id: 'A0034', name: '佐藤 花子' });
  });

  it('対応表の先の利用者がいなくなっていたら、対応づかないものとして扱う', async () => {
    keyMappingRepository.findBySourceAndKind.mockResolvedValue([
      { id: 1, sourceId: 7, kind: 'USER', externalKey: 'E-100', internalId: 'RETIRED', updatedBy: null, updatedAt: new Date() },
    ]);

    const resolved = await resolver.resolveUsers(7, ['E-100']);

    expect(resolved.has('E-100')).toBe(false);
  });

  it('送信元のないファイル（標準形式どおり）は、対応表を使わない', async () => {
    const resolved = await resolver.resolveUsers(null, ['A0012']);

    expect(keyMappingRepository.findBySourceAndKind).not.toHaveBeenCalled();
    expect(resolved.get('A0012')).toEqual({ id: 'A0012', name: '山田 太郎' });
  });
});
