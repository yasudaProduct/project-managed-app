import { inject, injectable } from 'inversify';
import type { Prisma, PrismaClient } from '@prisma/client';
import { SYMBOL } from '@/types/symbol';
import type { IImportSourceRepository, ImportSourceWithMappings } from '@/applications/external-import/iimport-source-repository';
import type { ImportSource } from '@/domains/external-import/import-source';
import type { ImportTarget, MappingDefinition } from '@/types/external-import';

const toDomain = (row: { id: number; name: string; description: string | null; builtinKey: string | null }): ImportSource => ({
  id: row.id,
  name: row.name,
  description: row.description,
  builtinKey: row.builtinKey,
});

@injectable()
export class ImportSourceRepository implements IImportSourceRepository {
  constructor(@inject(SYMBOL.PrismaClient) private readonly prisma: PrismaClient) { }

  async findAll(): Promise<ImportSource[]> {
    const rows = await this.prisma.importSource.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toDomain);
  }

  async findById(id: number): Promise<ImportSource | null> {
    const row = await this.prisma.importSource.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async findAllWithMappings(): Promise<ImportSourceWithMappings[]> {
    const rows = await this.prisma.importSource.findMany({
      orderBy: { id: 'asc' },
      include: { mappingProfiles: { select: { target: true, updatedAt: true, updatedBy: true }, orderBy: { target: 'asc' } } },
    });
    return rows.map((row) => ({
      ...toDomain(row),
      mappings: row.mappingProfiles,
      token: row.tokenHash && row.tokenIssuedAt ? { issuedAt: row.tokenIssuedAt, issuedBy: row.tokenIssuedBy } : null,
    }));
  }

  async findByName(name: string): Promise<ImportSource | null> {
    const row = await this.prisma.importSource.findUnique({ where: { name } });
    return row ? toDomain(row) : null;
  }

  async findByBuiltinKey(builtinKey: string): Promise<ImportSource | null> {
    const row = await this.prisma.importSource.findUnique({ where: { builtinKey } });
    return row ? toDomain(row) : null;
  }

  async findByTokenHash(tokenHash: string): Promise<ImportSource | null> {
    const row = await this.prisma.importSource.findUnique({ where: { tokenHash } });
    return row ? toDomain(row) : null;
  }

  async saveToken(id: number, token: { hash: string; issuedBy: string | null } | null): Promise<void> {
    await this.prisma.importSource.update({
      where: { id },
      data: token
        ? { tokenHash: token.hash, tokenIssuedAt: new Date(), tokenIssuedBy: token.issuedBy }
        : { tokenHash: null, tokenIssuedAt: null, tokenIssuedBy: null },
    });
  }

  async create(input: { name: string; description: string | null }): Promise<ImportSource> {
    return toDomain(await this.prisma.importSource.create({ data: input }));
  }

  async update(id: number, input: { name: string; description: string | null }): Promise<void> {
    await this.prisma.importSource.update({ where: { id }, data: input });
  }

  async delete(id: number): Promise<void> {
    await this.prisma.importSource.delete({ where: { id } });
  }

  async saveMappingDefinition(
    sourceId: number,
    target: ImportTarget,
    definition: MappingDefinition,
    updatedBy: string | null
  ): Promise<void> {
    const data = { definition: definition as unknown as Prisma.InputJsonValue, updatedBy };
    await this.prisma.importMappingProfile.upsert({
      where: { sourceId_target: { sourceId, target } },
      create: { sourceId, target, ...data },
      update: data,
    });
  }

  async findByTarget(target: ImportTarget): Promise<ImportSource[]> {
    const rows = await this.prisma.importSource.findMany({
      where: { mappingProfiles: { some: { target } } },
      orderBy: { id: 'asc' },
    });
    return rows.map(toDomain);
  }

  async findMappingDefinition(sourceId: number, target: ImportTarget): Promise<MappingDefinition | null> {
    const row = await this.prisma.importMappingProfile.findUnique({ where: { sourceId_target: { sourceId, target } } });
    return row ? (row.definition as unknown as MappingDefinition) : null;
  }
}
