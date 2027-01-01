import { inject, injectable } from 'inversify';
import type { ImportUpload as PrismaImportUpload, PrismaClient } from '@prisma/client';
import { SYMBOL } from '@/types/symbol';
import type { IImportUploadRepository } from '@/applications/external-import/iimport-upload-repository';
import type { ImportUpload } from '@/domains/external-import/import-upload';
import type { ImportTarget } from '@/types/external-import';

const toDomain = (row: PrismaImportUpload): ImportUpload => ({
  id: row.id,
  target: row.target,
  sourceId: row.sourceId,
  fileName: row.fileName,
  content: row.content ? new Uint8Array(row.content) : null,
  contentHash: row.contentHash,
  createdBy: row.createdBy,
  createdAt: row.createdAt,
  consumedAt: row.consumedAt,
});

@injectable()
export class ImportUploadRepository implements IImportUploadRepository {
  constructor(@inject(SYMBOL.PrismaClient) private readonly prisma: PrismaClient) { }

  async create(input: {
    target: ImportTarget;
    sourceId: number | null;
    fileName: string;
    content: Uint8Array;
    contentHash: string;
    createdBy: string | null;
  }): Promise<ImportUpload> {
    const row = await this.prisma.importUpload.create({
      data: {
        target: input.target,
        sourceId: input.sourceId,
        fileName: input.fileName,
        content: new Uint8Array(input.content),
        contentHash: input.contentHash,
        byteSize: input.content.byteLength,
        createdBy: input.createdBy,
      },
    });
    return toDomain(row);
  }

  async findById(id: string): Promise<ImportUpload | null> {
    const row = await this.prisma.importUpload.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async markConsumed(id: string): Promise<void> {
    await this.prisma.importUpload.update({ where: { id }, data: { content: null, consumedAt: new Date() } });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.importUpload.deleteMany({ where: { id } });
  }

  async deleteUnconsumedBefore(before: Date): Promise<number> {
    const { count } = await this.prisma.importUpload.deleteMany({ where: { consumedAt: null, createdAt: { lt: before } } });
    return count;
  }
}
