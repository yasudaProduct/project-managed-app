import { KeyResolver } from '@/applications/external-import/key-resolver';
import type { IExternalKeyMappingRepository } from '@/applications/external-import/iexternal-key-mapping-repository';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import type { IWbsRepository } from '@/applications/wbs/iwbs-repository';
import type { ITaskRepository } from '@/applications/task/itask-repository';
import type { Task } from '@/domains/task/task';
import { User } from '@/domains/user/user';
import type { Wbs } from '@/domains/wbs/wbs';
import { taskKeyOf } from '@/applications/external-import/key-resolver';

const task = (id: number, taskNo: string) => ({ id, taskNo: { getValue: () => taskNo } }) as unknown as Task;

describe('KeyResolver', () => {
  const userRepository = {
    findAll: jest.fn().mockResolvedValue([
      User.createFromDb({ id: 'A0012', name: '山田 太郎', email: 'yamada@example.com', displayName: '山田', costPerHour: 3000 }),
      User.createFromDb({ id: 'A0034', name: '佐藤 花子', email: 'sato@example.com', displayName: '佐藤', costPerHour: 3000 }),
    ]),
  } as unknown as jest.Mocked<IUserRepository>;
  let keyMappingRepository: jest.Mocked<Pick<IExternalKeyMappingRepository, 'findBySourceAndKind'>>;
  let wbsRepository: jest.Mocked<Pick<IWbsRepository, 'findAll'>>;
  let taskRepository: jest.Mocked<Pick<ITaskRepository, 'findByWbsId'>>;
  let resolver: KeyResolver;

  beforeEach(() => {
    keyMappingRepository = { findBySourceAndKind: jest.fn().mockResolvedValue([]) };
    wbsRepository = {
      findAll: jest.fn().mockResolvedValue([
        { id: 10, name: 'PROJ-A' },
        { id: 20, name: 'PROJ-B' },
      ] as unknown as Wbs[]),
    };
    taskRepository = {
      findByWbsId: jest.fn().mockImplementation(async (wbsId: number) =>
        wbsId === 10 ? [task(100, 'A1-0001'), task(101, 'A1-0002')] : [task(200, 'A1-0001')]
      ),
    };
    resolver = new KeyResolver(
      userRepository,
      keyMappingRepository as unknown as IExternalKeyMappingRepository,
      wbsRepository as unknown as IWbsRepository,
      taskRepository as unknown as ITaskRepository
    );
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

  describe('resolveProjects', () => {
    it('プロジェクトキーが WBS の名前と同じ WBS に対応づける', async () => {
      const resolved = await resolver.resolveProjects(7, ['PROJ-A', 'NO-SUCH-WBS']);

      expect(resolved.get('PROJ-A')).toEqual({ id: 10, name: 'PROJ-A' });
      expect(resolved.has('NO-SUCH-WBS')).toBe(false);
    });

    it('送信元のキーの対応表にあるキーは、対応表の WBS に対応づける（名前の一致より優先する）', async () => {
      keyMappingRepository.findBySourceAndKind.mockResolvedValue([
        { id: 1, sourceId: 7, kind: 'PROJECT', externalKey: 'P-001', internalId: '20', updatedBy: null, updatedAt: new Date() },
        { id: 2, sourceId: 7, kind: 'PROJECT', externalKey: 'PROJ-A', internalId: '20', updatedBy: null, updatedAt: new Date() },
      ]);

      const resolved = await resolver.resolveProjects(7, ['P-001', 'PROJ-A']);

      expect(keyMappingRepository.findBySourceAndKind).toHaveBeenCalledWith(7, 'PROJECT');
      expect(resolved.get('P-001')).toEqual({ id: 20, name: 'PROJ-B' });
      expect(resolved.get('PROJ-A')).toEqual({ id: 20, name: 'PROJ-B' });
    });

    it('対応表の先の WBS がなくなっていたら、対応づかないものとして扱う', async () => {
      keyMappingRepository.findBySourceAndKind.mockResolvedValue([
        { id: 1, sourceId: 7, kind: 'PROJECT', externalKey: 'P-001', internalId: '999', updatedBy: null, updatedAt: new Date() },
      ]);

      expect((await resolver.resolveProjects(7, ['P-001'])).has('P-001')).toBe(false);
    });

    it('送信元がなければ、対応表を使わない', async () => {
      const resolved = await resolver.resolveProjects(null, ['PROJ-B']);

      expect(keyMappingRepository.findBySourceAndKind).not.toHaveBeenCalled();
      expect(resolved.get('PROJ-B')).toEqual({ id: 20, name: 'PROJ-B' });
    });
  });

  describe('resolveTasks', () => {
    it('その WBS の中で、タスクNoが同じタスクに対応づける（別の WBS の同じタスクNoとは混ぜない）', async () => {
      const resolved = await resolver.resolveTasks([
        { wbsId: 10, taskKey: 'A1-0001' },
        { wbsId: 20, taskKey: 'A1-0001' },
        { wbsId: 20, taskKey: 'A1-0002' },
      ]);

      expect(resolved.get(taskKeyOf(10, 'A1-0001'))).toBe(100);
      expect(resolved.get(taskKeyOf(20, 'A1-0001'))).toBe(200);
      expect(resolved.has(taskKeyOf(20, 'A1-0002'))).toBe(false);
    });

    it('WBS ごとに1回だけタスクを取得する', async () => {
      await resolver.resolveTasks([{ wbsId: 10, taskKey: 'A1-0001' }, { wbsId: 10, taskKey: 'A1-0002' }]);

      expect(taskRepository.findByWbsId).toHaveBeenCalledTimes(1);
    });
  });
});
