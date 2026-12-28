/** 確定後のインポートのルールに反していることを、利用者に伝える文言と一緒に知らせるエラー */
export class WbsImportRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WbsImportRuleError';
  }
}
