import { createHash, randomBytes } from 'crypto';
import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import type { ActionResult } from '@/types/action-result';
import { toActionResult } from '@/applications/shared/to-action-result';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';
import type { ImportSource } from '@/domains/external-import/import-source';
import type { IImportSourceRepository } from './iimport-source-repository';

/** トークンの接頭辞。当システムのトークンだと見分けられるようにする（漏れたときに探しやすい） */
const TOKEN_PREFIX = 'pmi_';
/** トークンの乱数部分の長さ（バイト） */
const TOKEN_BYTES = 32;

const RULE_ERRORS = [ImportRuleError];

export interface IImportSourceTokenService {
  /** 送信元の API トークンを発行する。すでにあれば置き換える。トークンは、この戻り値でしか分からない */
  issue(sourceId: number, userId: string | null): Promise<ActionResult<{ token: string }>>;
  /** 送信元の API トークンを無効にする */
  revoke(sourceId: number): Promise<ActionResult<void>>;
  /** Authorization ヘッダ（Bearer <トークン>）から、送信元を特定する。特定できなければ null */
  authenticate(authorizationHeader: string | null): Promise<ImportSource | null>;
}

/**
 * 送信元の API トークン。外部システムが API でファイルを送るときに、どの送信元かを示す。
 * トークンは発行したときに一度だけ返し、保存するのは SHA-256 のハッシュだけにする。
 * トークンは十分に長い乱数なので、ハッシュから元のトークンは求められない（パスワードのような引き延ばしは要らない）。
 */
@injectable()
export class ImportSourceTokenService implements IImportSourceTokenService {
  constructor(@inject(SYMBOL.IImportSourceRepository) private readonly sourceRepository: IImportSourceRepository) { }

  async issue(sourceId: number, userId: string | null): Promise<ActionResult<{ token: string }>> {
    return toActionResult(RULE_ERRORS, async () => {
      await this.findSourceOrThrow(sourceId);
      const token = `${TOKEN_PREFIX}${randomBytes(TOKEN_BYTES).toString('base64url')}`;
      await this.sourceRepository.saveToken(sourceId, { hash: hashOf(token), issuedBy: userId });
      return { token };
    });
  }

  async revoke(sourceId: number): Promise<ActionResult<void>> {
    return toActionResult(RULE_ERRORS, async () => {
      await this.findSourceOrThrow(sourceId);
      await this.sourceRepository.saveToken(sourceId, null);
    });
  }

  async authenticate(authorizationHeader: string | null): Promise<ImportSource | null> {
    const token = /^Bearer (\S+)$/.exec(authorizationHeader ?? '')?.[1];
    if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
    // ハッシュの一致で引く。トークンそのものを比べないので、比較にかかる時間から推測されることもない
    return this.sourceRepository.findByTokenHash(hashOf(token));
  }

  private async findSourceOrThrow(sourceId: number): Promise<void> {
    if (!(await this.sourceRepository.findById(sourceId))) throw new ImportRuleError('送信元が見つかりません');
  }
}

function hashOf(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
