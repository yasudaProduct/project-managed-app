/** バッファの工数の表示。登録・計算の単位（0.01h）まで示し、余分な0は付けない */
export function formatBufferHours(hours: number): string {
  return `${hours.toLocaleString('ja-JP', { maximumFractionDigits: 2 })}h`;
}

/** 工数の増減の表示（例：+30h、-4.5h、0h）。表示の単位（0.01h）に満たない増減は 0h とする */
export function formatSignedHours(hours: number): string {
  const rounded = Math.round(hours * 100) / 100;
  if (rounded === 0) return '0h';
  return `${rounded > 0 ? '+' : ''}${formatBufferHours(rounded)}`;
}

/** 工数と金額を並べた表示（例：96h（¥576,000）） */
export function formatBufferAmount(hours: number, amount: number): string {
  return `${formatBufferHours(hours)}（${formatYen(amount)}）`;
}

export function formatYen(amount: number): string {
  return `¥${Math.round(amount).toLocaleString('ja-JP')}`;
}
