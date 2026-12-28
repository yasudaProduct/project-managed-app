import { roundHours } from '@/domains/buffer/buffer-rounding';

describe('roundHours', () => {
  it('0.01h 単位に丸め、小数の計算誤差を残さない', () => {
    expect(roundHours(0.1 + 0.2)).toBe(0.3);
    expect(roundHours(1.005)).toBe(1.01);
    expect(roundHours(-12.346)).toBe(-12.35);
  });

  it('わずかな負の誤差を -0 にしない（「-0h」と表示されるのを防ぐ）', () => {
    expect(roundHours(0.3 - (0.1 + 0.2))).toBe(0);
    expect(roundHours(-0)).toBe(0);
  });
});
