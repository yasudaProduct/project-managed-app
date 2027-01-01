import { inject, injectable } from 'inversify';
import type { PrismaClient } from '@prisma/client';
import { SYMBOL } from '@/types/symbol';
import type {
  ExternalKeyMappingInput,
  IExternalKeyMappingRepository,
} from '@/applications/external-import/iexternal-key-mapping-repository';
import type { ExternalKeyMapping } from '@/domains/external-import/external-key-mapping';
import type { ExternalKeyKind } from '@/types/external-import';

type Row = {
  id: number;
  sourceId: number;
  kind: ExternalKeyKind;
  externalKey: string;
  internalId: string;
  updatedBy: string | null;
  updatedAt: Date;
};

const toDomain = (row: Row): ExternalKeyMapping => ({
  id: row.id,
  sourceId: row.sourceId,
  kind: row.kind,
  externalKey: row.externalKey,
  internalId: row.internalId,
  updatedBy: row.updatedBy,
  updatedAt: row.updatedAt,
});

@injectable()
export class ExternalKeyMappingRepository implements IExternalKeyMappingRepository {
  constructor(@inject(SYMBOL.PrismaClient) private readonly prisma: PrismaClient) { }

  async findBySourceAndKind(sourceId: number, kind: ExternalKeyKind): Promise<ExternalKeyMapping[]> {
    const rows = await this.prisma.externalKeyMapping.findMany({ where: { sourceId, kind }, orderBy: { externalKey: 'asc' } });
    return rows.map(toDomain);
  }

  async findBySource(sourceId: number): Promise<ExternalKeyMapping[]> {
    const rows = await this.prisma.externalKeyMapping.findMany({
      where: { sourceId },
      orderBy: [{ kind: 'asc' }, { externalKey: 'asc' }],
    });
    return rows.map(toDomain);
  }

  async findById(id: number): Promise<ExternalKeyMapping | null> {
    const row = await this.prisma.externalKeyMapping.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async save(input: ExternalKeyMappingInput): Promise<void> {
    const { sourceId, kind, externalKey, internalId, updatedBy } = input;
    await this.prisma.externalKeyMapping.upsert({
      where: { sourceId_kind_externalKey: { sourceId, kind, externalKey } },
      create: { sourceId, kind, externalKey, internalId, updatedBy },
      update: { internalId, updatedBy },
    });
  }

  async delete(id: number): Promise<void> {
    await this.prisma.externalKeyMapping.delete({ where: { id } });
  }
}
