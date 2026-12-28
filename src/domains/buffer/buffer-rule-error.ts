/**
 * バッファのルールに反する入力・操作。
 * message は画面にそのまま表示できる日本語にする（Application 層で Result に変換する）。
 */
export class BufferRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BufferRuleError';
  }
}

/** 前後の空白を除いた入力を返す。空なら BufferRuleError */
export function requireText(value: string, label: string): string {
  const text = value.trim();
  if (text === '') throw new BufferRuleError(`${label}を入力してください`);
  return text;
}
