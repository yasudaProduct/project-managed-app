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
