import { KeyResolver } from '@/applications/external-import/key-resolver';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import { User } from '@/domains/user/user';

describe('KeyResolver', () => {
  const userRepository = {
    findAll: jest.fn().mockResolvedValue([
      User.createFromDb({ id: 'A0012', name: '山田 太郎', email: 'yamada@example.com', displayName: '山田', costPerHour: 3000 }),
      User.createFromDb({ id: 'A0034', name: '佐藤 花子', email: 'sato@example.com', displayName: '佐藤', costPerHour: 3000 }),
    ]),
  } as unknown as jest.Mocked<IUserRepository>;
  const resolver = new KeyResolver(userRepository);

  it('利用者キーがユーザーIDと同じ利用者に対応づける', async () => {
    const resolved = await resolver.resolveUsers(null, ['A0012', 'Z9999', 'A0034']);

    expect(resolved.get('A0012')).toEqual({ id: 'A0012', name: '山田 太郎' });
    expect(resolved.get('A0034')).toEqual({ id: 'A0034', name: '佐藤 花子' });
    expect(resolved.has('Z9999')).toBe(false);
  });

  it('メールアドレスでは対応づけない', async () => {
    const resolved = await resolver.resolveUsers(null, ['yamada']);

    expect(resolved.size).toBe(0);
  });
});
