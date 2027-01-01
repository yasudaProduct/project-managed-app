import type { ImportSource } from '@/domains/external-import/import-source';
import type { ImportTarget, MappingDefinition } from '@/types/external-import';

export interface IImportSourceRepository {
  findAll(): Promise<ImportSource[]>;
  findById(id: number): Promise<ImportSource | null>;
  /** その対象のマッピングを持つ送信元 */
  findByTarget(target: ImportTarget): Promise<ImportSource[]>;
  findMappingDefinition(sourceId: number, target: ImportTarget): Promise<MappingDefinition | null>;
}
