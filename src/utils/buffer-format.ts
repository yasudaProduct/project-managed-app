/** バッファの工数の表示。登録・計算の単位（0.01h）まで示し、余分な0は付けない */
export function formatBufferHours(hours: number): string {
  return `${hours.toLocaleString('ja-JP', { maximumFractionDigits: 2 })}h`;
}

/** 工数と金額を並べた表示（例：96h（¥576,000）） */
export function formatBufferAmount(hours: number, amount: number): string {
  return `${formatBufferHours(hours)}（${formatYen(amount)}）`;
}

export function formatYen(amount: number): string {
  return `¥${Math.round(amount).toLocaleString('ja-JP')}`;
}
