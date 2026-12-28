import { resolveBufferHourlyRate } from '@/domains/buffer/buffer-hourly-rate';

/** 換算単価の決め方（docs/specs/15-buffer.md 10章） */
describe('resolveBufferHourlyRate', () => {
  it('WBS平均単価は、担当者の単価の平均', () => {
    expect(resolveBufferHourlyRate('AVERAGE_RATE', [5000, 7000], 5000)).toBe(6000);
  });

  it('平均は円未満を四捨五入する（記録する単価と画面の表示を一致させる）', () => {
    expect(resolveBufferHourlyRate('AVERAGE_RATE', [5000, 5000, 6000], 5000)).toBe(5333);
  });

  it('担当者が未登録なら、デフォルト単価', () => {
    expect(resolveBufferHourlyRate('AVERAGE_RATE', [], 5000)).toBe(5000);
  });

  it('デフォルト単価を選んでいれば、担当者の単価は使わない', () => {
    expect(resolveBufferHourlyRate('DEFAULT_RATE', [7000, 8000], 5000)).toBe(5000);
  });
});
