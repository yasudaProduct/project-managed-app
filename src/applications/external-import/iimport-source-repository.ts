import type { ImportSource } from '@/domains/external-import/import-source';
import type { ImportTarget, MappingDefinition } from '@/types/external-import';

/** 送信元と、その送信元が持つマッピングの概要 */
export interface ImportSourceWithMappings extends ImportSource {
  mappings: { target: ImportTarget; updatedAt: Date; updatedBy: string | null }[];
}

export interface IImportSourceRepository {
  findAll(): Promise<ImportSource[]>;
  findAllWithMappings(): Promise<ImportSourceWithMappings[]>;
  findById(id: number): Promise<ImportSource | null>;
  findByName(name: string): Promise<ImportSource | null>;
  /** 当システムが使う送信元（GEPPO_MYSQL_SOURCE_KEY など） */
  findByBuiltinKey(builtinKey: string): Promise<ImportSource | null>;
  /** その対象のマッピングを持つ送信元 */
  findByTarget(target: ImportTarget): Promise<ImportSource[]>;
  create(input: { name: string; description: string | null }): Promise<ImportSource>;
  update(id: number, input: { name: string; description: string | null }): Promise<void>;
  /** 送信元と、そのマッピングを削除する */
  delete(id: number): Promise<void>;

  findMappingDefinition(sourceId: number, target: ImportTarget): Promise<MappingDefinition | null>;
  /** 送信元 × 対象のマッピングを保存する（あれば上書き） */
  saveMappingDefinition(sourceId: number, target: ImportTarget, definition: MappingDefinition, updatedBy: string | null): Promise<void>;
}
