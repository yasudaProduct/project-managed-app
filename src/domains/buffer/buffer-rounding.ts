/**
 * 工数を 0.01h 単位に丸める。
 * 明細の合計と表示を一致させ、小数の計算誤差（例：249.74999…）を結果に残さない。
 */
export function roundHours(hours: number): number {
  const rounded = Math.round(Number((hours * 100).toPrecision(12))) / 100;
  return rounded === 0 ? 0 : rounded; // わずかな負の誤差が -0 になり、「-0h」と表示されるのを防ぐ
}

/**
 * 小数の計算誤差（例：40.4 − 40.1 = 0.29999…）だけを取り除く。
 * 後で合計する値を 0.01h に丸めると誤差が積み重なるため、途中の値にはこちらを使う。
 */
export function removeFloatError(hours: number): number {
  const cleaned = Math.round(hours * 1e6) / 1e6;
  return cleaned === 0 ? 0 : cleaned;
}

/** 金額を円単位に丸める */
export function roundAmount(amount: number): number {
  return Math.round(Number(amount.toPrecision(12)));
}
