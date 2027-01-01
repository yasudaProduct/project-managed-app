import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import type { ActionResult } from '@/types/action-result';
import { toActionResult } from '@/applications/shared/to-action-result';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import type { IWbsRepository } from '@/applications/wbs/iwbs-repository';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';
import type { ExternalKeyKind, ExternalKeyMappingDto, KeyTargetDto } from '@/types/external-import';
import type { IExternalKeyMappingRepository } from './iexternal-key-mapping-repository';
import type { IImportSourceRepository } from './iimport-source-repository';

const RULE_ERRORS = [ImportRuleError];

/** 外部のキーの長さの上限 */
const EXTERNAL_KEY_MAX_LENGTH = 200;

export interface SaveKeyMappingInput {
  sourceId: number;
  kind: ExternalKeyKind;
  externalKey: string;
  internalId: string;
  userId: string | null;
}

export interface IKeyMappingApplicationService {
  /** 送信元。なければ null */
  findSource(sourceId: number): Promise<{ id: number; name: string } | null>;
  /** 送信元のキーの対応の一覧 */
  list(sourceId: number): Promise<ExternalKeyMappingDto[]>;
  /** 対応づける先の候補 */
  listTargets(kind: ExternalKeyKind): Promise<KeyTargetDto[]>;
  /** 対応を登録する（同じキーの対応があれば上書き） */
  save(input: SaveKeyMappingInput): Promise<ActionResult<void>>;
  delete(sourceId: number, id: number): Promise<ActionResult<void>>;
}

/** キーの対応表の設定 */
@injectable()
export class KeyMappingApplicationService implements IKeyMappingApplicationService {
  constructor(
    @inject(SYMBOL.IExternalKeyMappingRepository) private readonly keyMappingRepository: IExternalKeyMappingRepository,
    @inject(SYMBOL.IImportSourceRepository) private readonly sourceRepository: IImportSourceRepository,
    @inject(SYMBOL.IUserRepository) private readonly userRepository: IUserRepository,
    @inject(SYMBOL.IWbsRepository) private readonly wbsRepository: IWbsRepository
  ) { }

  async findSource(sourceId: number): Promise<{ id: number; name: string } | null> {
    const source = await this.sourceRepository.findById(sourceId);
    return source ? { id: source.id, name: source.name } : null;
  }

  async list(sourceId: number): Promise<ExternalKeyMappingDto[]> {
    const [mappings, userNames, wbsNames] = await Promise.all([
      this.keyMappingRepository.findBySource(sourceId),
      this.userNameById(),
      this.wbsNameById(),
    ]);
    const targetNames: Record<ExternalKeyKind, Map<string, string>> = { USER: userNames, PROJECT: wbsNames };

    return mappings.map((mapping) => ({
      id: mapping.id,
      kind: mapping.kind,
      externalKey: mapping.externalKey,
      internalId: mapping.internalId,
      internalName: targetNames[mapping.kind].get(mapping.internalId) ?? null,
      updatedAt: mapping.updatedAt.toISOString(),
      updatedByName: mapping.updatedBy ? userNames.get(mapping.updatedBy) ?? null : null,
    }));
  }

  async listTargets(kind: ExternalKeyKind): Promise<KeyTargetDto[]> {
    const names = kind === 'USER' ? await this.userNameById() : await this.wbsNameById();
    return [...names].map(([id, name]) => ({ id, name }));
  }

  async save(input: SaveKeyMappingInput): Promise<ActionResult<void>> {
    return toActionResult(RULE_ERRORS, async () => {
      const externalKey = input.externalKey.trim();
      if (externalKey === '') throw new ImportRuleError('外部のキーを入力してください');
      if (externalKey.length > EXTERNAL_KEY_MAX_LENGTH) {
        throw new ImportRuleError(`外部のキーは ${EXTERNAL_KEY_MAX_LENGTH} 文字以内で入力してください`);
      }
      if (!(await this.sourceRepository.findById(input.sourceId))) throw new ImportRuleError('送信元が見つかりません');
      if (input.kind === 'USER' && !(await this.userNameById()).has(input.internalId)) {
        throw new ImportRuleError('対応づける先の利用者が見つかりません');
      }
      if (input.kind === 'PROJECT' && !(await this.wbsNameById()).has(input.internalId)) {
        throw new ImportRuleError('対応づける先の WBS が見つかりません');
      }

      await this.keyMappingRepository.save({
        sourceId: input.sourceId,
        kind: input.kind,
        externalKey,
        internalId: input.internalId,
        updatedBy: input.userId,
      });
    });
  }

  async delete(sourceId: number, id: number): Promise<ActionResult<void>> {
    return toActionResult(RULE_ERRORS, async () => {
      const mapping = await this.keyMappingRepository.findById(id);
      if (!mapping || mapping.sourceId !== sourceId) throw new ImportRuleError('キーの対応が見つかりません');
      await this.keyMappingRepository.delete(id);
    });
  }

  /** WBS のID（文字列）→ 名前 */
  private async wbsNameById(): Promise<Map<string, string>> {
    const wbsList = await this.wbsRepository.findAll();
    return new Map(wbsList.filter((wbs) => wbs.id !== undefined).map((wbs) => [String(wbs.id), wbs.name]));
  }

  private async userNameById(): Promise<Map<string, string>> {
    const users = await this.userRepository.findAll();
    return new Map(users.filter((user) => user.id !== undefined).map((user) => [user.id as string, user.name]));
  }
}
