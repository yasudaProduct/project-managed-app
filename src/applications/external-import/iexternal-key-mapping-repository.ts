import type { ExternalKeyMapping } from '@/domains/external-import/external-key-mapping';
import type { ExternalKeyKind } from '@/types/external-import';

export interface ExternalKeyMappingInput {
  sourceId: number;
  kind: ExternalKeyKind;
  externalKey: string;
  internalId: string;
  updatedBy: string | null;
}

export interface IExternalKeyMappingRepository {
  findBySourceAndKind(sourceId: number, kind: ExternalKeyKind): Promise<ExternalKeyMapping[]>;
  findBySource(sourceId: number): Promise<ExternalKeyMapping[]>;
  findById(id: number): Promise<ExternalKeyMapping | null>;
  /** 送信元 × 種類 × 外部のキーの対応を保存する（あれば上書き） */
  save(input: ExternalKeyMappingInput): Promise<void>;
  delete(id: number): Promise<void>;
}
