/**
 * 取り込めない理由（ファイルが読めない、マッピングが合わない、期間が不正 など）を、
 * 利用者に伝える文言と一緒に知らせるエラー
 */
export class ImportRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportRuleError';
  }
}
