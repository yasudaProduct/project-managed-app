import type { PrismaClient } from '@prisma/client';
import { ImportSourceRepository } from '@/infrastructures/external-import/import-source-repository';
// global.prisma は、このモジュールの読み込みで用意される
import prisma from '@/lib/prisma/prisma';
import type { MappingDefinition } from '@/types/external-import';

const NAME_PREFIX = 'it-import-source-';

const definition: MappingDefinition = {
  readOptions: { delimiter: 'comma', encoding: 'utf8', headerRow: 1 },
  scopeUsers: 'IN_FILE',
  columns: { userKey: { kind: 'column', column: '社員番号' }, date: { kind: 'column', column: '日付', format: 'ymd_slash' } },
};

describe('ImportSourceRepository Integration Tests', () => {
  let repository: ImportSourceRepository;

  const cleanup = () => global.prisma.importSource.deleteMany({ where: { name: { startsWith: NAME_PREFIX } } });

  beforeAll(() => {
    repository = new ImportSourceRepository(prisma as unknown as PrismaClient);
  });
  beforeEach(cleanup);
  afterAll(cleanup);

  it('送信元を登録・変更・削除する', async () => {
    const created = await repository.create({ name: `${NAME_PREFIX}a`, description: '説明' });
    expect(await repository.findByName(`${NAME_PREFIX}a`)).toEqual(created);

    await repository.update(created.id, { name: `${NAME_PREFIX}b`, description: null });
    expect(await repository.findById(created.id)).toEqual({ id: created.id, name: `${NAME_PREFIX}b`, description: null, builtinKey: null });

    await repository.delete(created.id);
    expect(await repository.findById(created.id)).toBeNull();
  });

  it('マッピングを、送信元と対象ごとに1つ保存する（もう一度保存すると上書きする）', async () => {
    const source = await repository.create({ name: `${NAME_PREFIX}mapping`, description: null });

    await repository.saveMappingDefinition(source.id, 'SCHEDULE', definition, null);
    const changed: MappingDefinition = { ...definition, scopeUsers: 'ALL' };
    await repository.saveMappingDefinition(source.id, 'SCHEDULE', changed, null);

    expect(await repository.findMappingDefinition(source.id, 'SCHEDULE')).toEqual(changed);
    expect(await repository.findMappingDefinition(source.id, 'WORK_RECORD')).toBeNull();
    expect(await global.prisma.importMappingProfile.count({ where: { sourceId: source.id } })).toBe(1);
  });

  it('対象のマッピングを持つ送信元だけを返す', async () => {
    const withMapping = await repository.create({ name: `${NAME_PREFIX}with`, description: null });
    await repository.create({ name: `${NAME_PREFIX}without`, description: null });
    await repository.saveMappingDefinition(withMapping.id, 'WORK_RECORD', definition, null);

    const names = (await repository.findByTarget('WORK_RECORD')).map((source) => source.name);

    expect(names).toContain(`${NAME_PREFIX}with`);
    expect(names).not.toContain(`${NAME_PREFIX}without`);
  });

  it('送信元の一覧を、マッピングの対象と更新日時つきで返す', async () => {
    const source = await repository.create({ name: `${NAME_PREFIX}list`, description: null });
    await repository.saveMappingDefinition(source.id, 'SCHEDULE', definition, null);

    const listed = (await repository.findAllWithMappings()).find((item) => item.id === source.id);

    expect(listed?.mappings).toHaveLength(1);
    expect(listed?.mappings[0]).toMatchObject({ target: 'SCHEDULE', updatedBy: null });
    // Jest の実行環境では Date のコンストラクタが別物になり toBeInstanceOf で比べられないため、日時として読めることで確かめる
    expect(listed?.mappings[0].updatedAt.toISOString()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('月報のデータベースからの取り込みで使う送信元が、はじめから登録されている', async () => {
    const source = await repository.findByBuiltinKey('GEPPO_MYSQL');

    expect(source).toMatchObject({ builtinKey: 'GEPPO_MYSQL' });
    expect(await repository.findByBuiltinKey('NO_SUCH_KEY')).toBeNull();
  });

  it('送信元を削除すると、そのマッピングも消える', async () => {
    const source = await repository.create({ name: `${NAME_PREFIX}cascade`, description: null });
    await repository.saveMappingDefinition(source.id, 'SCHEDULE', definition, null);

    await repository.delete(source.id);

    expect(await global.prisma.importMappingProfile.count({ where: { sourceId: source.id } })).toBe(0);
  });

  describe('API トークン', () => {
    it('トークンのハッシュを保存し、ハッシュから送信元を引ける。一覧には発行した日時と人だけを返す', async () => {
      const source = await repository.create({ name: `${NAME_PREFIX}token`, description: null });
      expect(await repository.findByTokenHash('hash-1')).toBeNull();

      await repository.saveToken(source.id, { hash: 'hash-1', issuedBy: null });

      expect(await repository.findByTokenHash('hash-1')).toEqual(source);
      const listed = (await repository.findAllWithMappings()).find((item) => item.id === source.id);
      expect(listed?.token?.issuedBy).toBeNull();
      // instanceof は使わない。テストを1プロセスで実行すると（CI）、Prisma が返す Date はテストのコードと別の実行コンテキストのものになる
      expect(Object.prototype.toString.call(listed?.token?.issuedAt)).toBe('[object Date]');
      expect(JSON.stringify(listed)).not.toContain('hash-1');
    });

    it('発行し直すと、前のハッシュでは引けなくなる。無効にすると、どのハッシュでも引けない', async () => {
      const source = await repository.create({ name: `${NAME_PREFIX}token2`, description: null });
      await repository.saveToken(source.id, { hash: 'hash-old', issuedBy: null });

      await repository.saveToken(source.id, { hash: 'hash-new', issuedBy: null });
      expect(await repository.findByTokenHash('hash-old')).toBeNull();
      expect((await repository.findByTokenHash('hash-new'))?.id).toBe(source.id);

      await repository.saveToken(source.id, null);
      expect(await repository.findByTokenHash('hash-new')).toBeNull();
      expect((await repository.findAllWithMappings()).find((item) => item.id === source.id)?.token).toBeNull();
    });
  });
});
