/**
 * バッファ計画の確定（確認・確定・取り消し）を使えるか。
 * 確定後のタスクの変更を記録する機能がそろうまで、本番で確定させないための一時的なフラグ。
 * 本番で有効にした後は、このファイルと分岐を削除する（docs/plans/buffer-implementation-roadmap.md 4章）。
 */
export function isBufferConfirmationEnabled(): boolean {
  return process.env.BUFFER_CONFIRMATION_ENABLED === 'true';
}
