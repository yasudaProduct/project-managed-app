/**
 * 工数を 0.01h 単位に丸める。
 * 明細の合計と表示を一致させ、小数の計算誤差（例：249.74999…）を結果に残さない。
 */
export function roundHours(hours: number): number {
  return Math.round(Number((hours * 100).toPrecision(12))) / 100;
}

/** 金額を円単位に丸める */
export function roundAmount(amount: number): number {
  return Math.round(Number(amount.toPrecision(12)));
}
