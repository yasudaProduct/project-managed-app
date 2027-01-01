import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import type { ITaskRepository } from '@/applications/task/itask-repository';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import type { IWbsRepository } from '@/applications/wbs/iwbs-repository';
import type { IExternalKeyMappingRepository } from './iexternal-key-mapping-repository';

export interface ResolvedUser {
  id: string;
  name: string;
}

/** プロジェクトキーが対応づいた WBS */
export interface ResolvedProject {
  id: number;
  name: string;
}

/** resolveTasks の結果を引くキー */
export function taskKeyOf(wbsId: number, taskKey: string): string {
  return `${wbsId}::${taskKey}`;
}

/** 外部システムのキーを、社内のデータに対応づける */
export interface IKeyResolver {
  /**
   * 利用者キー → ユーザー。対応づいたものだけを返す。
   * @param sourceId 送信元（標準形式どおりのファイルは null）
   */
  resolveUsers(sourceId: number | null, keys: string[]): Promise<Map<string, ResolvedUser>>;
  /**
   * プロジェクトキー → WBS。対応づいたものだけを返す。
   * @param sourceId 送信元（標準形式どおりのファイルは null）
   */
  resolveProjects(sourceId: number | null, keys: string[]): Promise<Map<string, ResolvedProject>>;
  /**
   * タスクキー → タスクのID。その WBS の中で、タスクNoが同じタスクに対応づける。
   * 対応づいたものだけを返す。結果は taskKeyOf(wbsId, taskKey) で引く
   */
  resolveTasks(entries: { wbsId: number; taskKey: string }[]): Promise<Map<string, number>>;
}

/**
 * 利用者とプロジェクトは、送信元のキーの対応表 → 既定の照合、の順に探す。
 * 対応表にあるキーは、先がなくなっていても、既定の照合には進まない
 * （意図して対応づけたキーが、たまたま同じ名前・IDの別のものに対応づくのを防ぐ）。
 * タスクは対応表を持たない（タスクNoを、外部システムとつなぐ共通のキーと決めているため）。
 */
@injectable()
export class KeyResolver implements IKeyResolver {
  constructor(
    @inject(SYMBOL.IUserRepository) private readonly userRepository: IUserRepository,
    @inject(SYMBOL.IExternalKeyMappingRepository) private readonly keyMappingRepository: IExternalKeyMappingRepository,
    @inject(SYMBOL.IWbsRepository) private readonly wbsRepository: IWbsRepository,
    @inject(SYMBOL.ITaskRepository) private readonly taskRepository: ITaskRepository
  ) { }

  // 既定の照合: 利用者キーがユーザーIDと同じ
  async resolveUsers(sourceId: number | null, keys: string[]): Promise<Map<string, ResolvedUser>> {
    const users = await this.userRepository.findAll();
    const userById = new Map(users.filter((user) => user.id !== undefined).map((user) => [user.id as string, user]));
    const mappedUserId = await this.mappedIds(sourceId, 'USER');

    const resolved = new Map<string, ResolvedUser>();
    for (const key of keys) {
      const userId = mappedUserId.get(key) ?? key;
      const user = userById.get(userId);
      if (user) resolved.set(key, { id: userId, name: user.name });
    }
    return resolved;
  }

  // 既定の照合: プロジェクトキーが WBS の名前と同じ
  async resolveProjects(sourceId: number | null, keys: string[]): Promise<Map<string, ResolvedProject>> {
    const wbsList = (await this.wbsRepository.findAll()).filter((wbs) => wbs.id !== undefined);
    const mappedWbsId = await this.mappedIds(sourceId, 'PROJECT');

    const resolved = new Map<string, ResolvedProject>();
    for (const key of keys) {
      const wbsId = mappedWbsId.get(key);
      const wbs = wbsId === undefined ? wbsList.find((item) => item.name === key) : wbsList.find((item) => String(item.id) === wbsId);
      if (wbs) resolved.set(key, { id: wbs.id as number, name: wbs.name });
    }
    return resolved;
  }

  async resolveTasks(entries: { wbsId: number; taskKey: string }[]): Promise<Map<string, number>> {
    const resolved = new Map<string, number>();
    for (const wbsId of new Set(entries.map((entry) => entry.wbsId))) {
      const tasks = await this.taskRepository.findByWbsId(wbsId);
      const taskIdByNo = new Map(tasks.filter((task) => task.id !== undefined).map((task) => [task.taskNo.getValue(), task.id as number]));
      for (const entry of entries) {
        const taskId = entry.wbsId === wbsId ? taskIdByNo.get(entry.taskKey) : undefined;
        if (taskId !== undefined) resolved.set(taskKeyOf(wbsId, entry.taskKey), taskId);
      }
    }
    return resolved;
  }

  /** 送信元のキーの対応表（外部のキー → 社内のID） */
  private async mappedIds(sourceId: number | null, kind: 'USER' | 'PROJECT'): Promise<Map<string, string>> {
    if (sourceId === null) return new Map();
    const mappings = await this.keyMappingRepository.findBySourceAndKind(sourceId, kind);
    return new Map(mappings.map((mapping) => [mapping.externalKey, mapping.internalId]));
  }
}
