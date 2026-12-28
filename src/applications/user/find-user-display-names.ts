import type { IUserRepository } from './iuser-repository';

/** ユーザーIDから表示名を引く。削除されたなどで見つからないユーザーは、IDをそのまま返す */
export async function findUserDisplayNames(
  userRepository: IUserRepository,
  userIds: ReadonlyArray<string>
): Promise<(userId: string) => string> {
  const uniqueIds = [...new Set(userIds)];
  const users = await Promise.all(uniqueIds.map((id) => userRepository.findById(id)));
  const displayNames = new Map(uniqueIds.map((id, index) => [id, users[index]?.displayName]));
  return (userId) => displayNames.get(userId) ?? userId;
}
