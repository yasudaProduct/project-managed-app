import type { ExternalKeyKind } from '@/types/external-import';

/** キーの対応（外部システムのキーを、社内のIDに対応づける）。送信元ごとに持つ */
export interface ExternalKeyMapping {
  id: number;
  sourceId: number;
  kind: ExternalKeyKind;
  /** 外部システムでのキー */
  externalKey: string;
  /** 対応づく先（利用者はユーザーID） */
  internalId: string;
  updatedBy: string | null;
  updatedAt: Date;
}
