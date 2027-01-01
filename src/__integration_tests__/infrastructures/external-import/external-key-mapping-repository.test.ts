import type { PrismaClient } from '@prisma/client';
import { ExternalKeyMappingRepository } from '@/infrastructures/external-import/external-key-mapping-repository';
// global.prisma は、このモジュールの読み込みで用意される
import prisma from '@/lib/prisma/prisma';

const SOURCE_NAMES = ['it-key-mapping-a', 'it-key-mapping-b'];

describe('ExternalKeyMappingRepository Integration Tests', () => {
  let repository: ExternalKeyMappingRepository;
  let sourceA: number;
  let sourceB: number;

  const cleanup = () => global.prisma.importSource.deleteMany({ where: { name: { in: SOURCE_NAMES } } });

  beforeAll(() => {
    repository = new ExternalKeyMappingRepository(prisma as unknown as PrismaClient);
  });
  beforeEach(async () => {
    await cleanup();
    sourceA = (await global.prisma.importSource.create({ data: { name: SOURCE_NAMES[0] } })).id;
    sourceB = (await global.prisma.importSource.create({ data: { name: SOURCE_NAMES[1] } })).id;
  });
  afterAll(cleanup);

  it('送信元・種類・外部のキーごとに1つ保存する（もう一度保存すると上書きする）', async () => {
    await repository.save({ sourceId: sourceA, kind: 'USER', externalKey: 'E-100', internalId: 'u1', updatedBy: null });
    await repository.save({ sourceId: sourceA, kind: 'USER', externalKey: 'E-100', internalId: 'u2', updatedBy: null });

    const mappings = await repository.findBySourceAndKind(sourceA, 'USER');

    expect(mappings).toHaveLength(1);
    expect(mappings[0]).toMatchObject({ sourceId: sourceA, kind: 'USER', externalKey: 'E-100', internalId: 'u2' });
  });

  it('同じキーでも、送信元や種類が違えば別の対応として持つ', async () => {
    await repository.save({ sourceId: sourceA, kind: 'USER', externalKey: 'K1', internalId: 'u1', updatedBy: null });
    await repository.save({ sourceId: sourceB, kind: 'USER', externalKey: 'K1', internalId: 'u2', updatedBy: null });
    await repository.save({ sourceId: sourceA, kind: 'PROJECT', externalKey: 'K1', internalId: '10', updatedBy: null });

    expect((await repository.findBySourceAndKind(sourceA, 'USER')).map((m) => m.internalId)).toEqual(['u1']);
    expect((await repository.findBySourceAndKind(sourceB, 'USER')).map((m) => m.internalId)).toEqual(['u2']);
    expect((await repository.findBySource(sourceA)).map((m) => `${m.kind}:${m.internalId}`).sort()).toEqual(['PROJECT:10', 'USER:u1']);
  });

  it('対応を削除する', async () => {
    await repository.save({ sourceId: sourceA, kind: 'USER', externalKey: 'E-100', internalId: 'u1', updatedBy: null });
    const [mapping] = await repository.findBySource(sourceA);

    expect(await repository.findById(mapping.id)).toMatchObject({ externalKey: 'E-100' });
    await repository.delete(mapping.id);

    expect(await repository.findById(mapping.id)).toBeNull();
  });

  it('送信元を削除すると、そのキーの対応も消える', async () => {
    await repository.save({ sourceId: sourceA, kind: 'USER', externalKey: 'E-100', internalId: 'u1', updatedBy: null });

    await global.prisma.importSource.delete({ where: { id: sourceA } });

    expect(await global.prisma.externalKeyMapping.count({ where: { sourceId: sourceA } })).toBe(0);
  });
});
