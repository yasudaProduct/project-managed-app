import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import type { IExternalKeyMappingRepository } from './iexternal-key-mapping-repository';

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
  constructor(
    @inject(SYMBOL.IUserRepository) private readonly userRepository: IUserRepository,
    @inject(SYMBOL.IExternalKeyMappingRepository) private readonly keyMappingRepository: IExternalKeyMappingRepository
  ) { }

  /**
   * 送信元のキーの対応表 → 既定の照合（利用者キーがユーザーIDと同じ）の順に探す。
   * 対応表にあるキーは、先の利用者がいなくなっていても、既定の照合には進まない
   * （意図して対応づけたキーが、たまたま同じIDの別人に対応づくのを防ぐ）。
   */
  async resolveUsers(sourceId: number | null, keys: string[]): Promise<Map<string, ResolvedUser>> {
    const users = await this.userRepository.findAll();
    const userById = new Map(users.filter((user) => user.id !== undefined).map((user) => [user.id as string, user]));
    const mappings = sourceId === null ? [] : await this.keyMappingRepository.findBySourceAndKind(sourceId, 'USER');
    const mappedUserId = new Map(mappings.map((mapping) => [mapping.externalKey, mapping.internalId]));

    const resolved = new Map<string, ResolvedUser>();
    for (const key of keys) {
      const userId = mappedUserId.get(key) ?? key;
      const user = userById.get(userId);
      if (user) resolved.set(key, { id: userId, name: user.name });
    }
    return resolved;
  }
}
