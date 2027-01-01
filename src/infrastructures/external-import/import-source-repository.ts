import { inject, injectable } from 'inversify';
import type { PrismaClient } from '@prisma/client';
import { SYMBOL } from '@/types/symbol';
import type { IImportSourceRepository } from '@/applications/external-import/iimport-source-repository';
import type { ImportSource } from '@/domains/external-import/import-source';
import type { ImportTarget, MappingDefinition } from '@/types/external-import';

const toDomain = (row: { id: number; name: string; description: string | null }): ImportSource => ({
  id: row.id,
  name: row.name,
  description: row.description,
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
