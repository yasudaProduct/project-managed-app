import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import type { IUserRepository } from '@/applications/user/iuser-repository';

export interface ResolvedUser {
  id: string;
  name: string;
}

/** 外部システムのキーを、社内のデータに対応づける */
export interface IKeyResolver {
  /**
   * 利用者キー → ユーザー。対応づいたものだけを返す。
   * @param sourceId 送信元（標準形式どおりのファイルは null）
   */
  resolveUsers(sourceId: number | null, keys: string[]): Promise<Map<string, ResolvedUser>>;
}

@injectable()
export class KeyResolver implements IKeyResolver {
  constructor(@inject(SYMBOL.IUserRepository) private readonly userRepository: IUserRepository) { }

  // 既定の照合: 利用者キーがユーザーIDと同じ
  async resolveUsers(_sourceId: number | null, keys: string[]): Promise<Map<string, ResolvedUser>> {
    const users = await this.userRepository.findAll();
    const userById = new Map(users.filter((user) => user.id !== undefined).map((user) => [user.id as string, user]));

    const resolved = new Map<string, ResolvedUser>();
    for (const key of keys) {
      const user = userById.get(key);
      if (user) resolved.set(key, { id: key, name: user.name });
    }
    return resolved;
  }
}
