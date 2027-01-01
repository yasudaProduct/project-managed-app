import { createHash } from 'crypto';
import { ImportSourceTokenService } from '@/applications/external-import/import-source-token-service';
import type { IImportSourceRepository } from '@/applications/external-import/iimport-source-repository';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const source = { id: 7, name: '勤怠システム', description: null, builtinKey: null };

describe('ImportSourceTokenService（送信元の API トークン）', () => {
  let sourceRepository: jest.Mocked<Pick<IImportSourceRepository, 'findById' | 'findByTokenHash' | 'saveToken'>>;
  let service: ImportSourceTokenService;

  beforeEach(() => {
    sourceRepository = {
      findById: jest.fn().mockResolvedValue(source),
      findByTokenHash: jest.fn().mockResolvedValue(null),
      saveToken: jest.fn().mockResolvedValue(undefined),
    };
    service = new ImportSourceTokenService(sourceRepository as unknown as IImportSourceRepository);
  });

  describe('issue', () => {
    it('推測できないトークンを発行し、ハッシュだけを保存する（トークンそのものは保存しない）', async () => {
      const result = await service.issue(7, 'u1');

      if (!result.success) throw new Error('発行できるはず');
      const { token } = result.data;
      // 接頭辞 + 32バイトの乱数（base64url で43文字）
      expect(token).toMatch(/^pmi_[A-Za-z0-9_-]{43}$/);
      expect(sourceRepository.saveToken).toHaveBeenCalledWith(7, { hash: sha256(token), issuedBy: 'u1' });
      expect(JSON.stringify(sourceRepository.saveToken.mock.calls)).not.toContain(token);
    });

    it('発行するたびに、別のトークンになる（前のトークンは、ハッシュが置き換わって使えなくなる）', async () => {
      const first = await service.issue(7, 'u1');
      const second = await service.issue(7, 'u1');

      if (!first.success || !second.success) throw new Error('発行できるはず');
      expect(second.data.token).not.toBe(first.data.token);
    });

    it('送信元がなければ発行しない', async () => {
      sourceRepository.findById.mockResolvedValue(null);

      expect(await service.issue(99, 'u1')).toEqual({ success: false, error: '送信元が見つかりません' });
      expect(sourceRepository.saveToken).not.toHaveBeenCalled();
    });
  });

  it('revoke: トークンを無効にする', async () => {
    expect(await service.revoke(7)).toEqual({ success: true, data: undefined });

    expect(sourceRepository.saveToken).toHaveBeenCalledWith(7, null);
  });

  describe('authenticate', () => {
    it('Authorization ヘッダのトークンのハッシュで、送信元を特定する', async () => {
      sourceRepository.findByTokenHash.mockResolvedValue(source);

      expect(await service.authenticate('Bearer pmi_abc')).toEqual(source);
      expect(sourceRepository.findByTokenHash).toHaveBeenCalledWith(sha256('pmi_abc'));
    });

    it('どの送信元のトークンでもなければ null', async () => {
      expect(await service.authenticate('Bearer pmi_wrong')).toBeNull();
    });

    it.each([null, '', 'pmi_abc', 'Basic pmi_abc', 'Bearer ', 'Bearer other_abc'])(
      'Bearer の当システムのトークンの形でないヘッダ（%s）は、照合せずに null',
      async (header) => {
        expect(await service.authenticate(header)).toBeNull();
        expect(sourceRepository.findByTokenHash).not.toHaveBeenCalled();
      }
    );
  });
});
