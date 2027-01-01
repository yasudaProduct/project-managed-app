# リファクタリングバックログ（残っている課題）

`docs/03-coding-style.md`・`docs/04-architecture-principles.md`・`docs/08-implementation-guidelines.md` の規約に合っていない箇所のうち、**まだ残っているもの**と、**理由があって現状のままにしているもの**の一覧です。新規コードで同じパターンを踏襲しないでください。

- 対応したら、この一覧から行を削除する（経緯は git の履歴で追える）。
- 2026-07 に棚卸しした P1〜P4 の項目（レイヤー違反、共通部品の未整備、パターンの不統一、命名・デッドコード）は、下の一覧に残したものを除いて対応済み。`docs/plans/` などにある「P1-7」のような番号は当時の一覧を指す。当時の内容は `git show f9569436:docs/09-refactoring-backlog.md` で読める。

## 残っている課題（任意・低優先）

急ぐものはない。該当するファイルを変更するときに、あわせて直すか判断する。

| 項目 | 現状 | 判断 |
|---|---|---|
| 中身が同じ型の重複（docs/08 §7） | 下の「重複している型」の8組 | 意図して分けているものがないかを確認してから、1か所にまとめる |
| 画面での日付の整形（docs/08 §4） | `src/app` と `src/features` の11ファイルが `toLocaleDateString` を直接呼んでいる（ガント・EVM・担当者別ガントに多い） | `src/utils/date-util.ts` の `formatDate` に寄せる。月名や曜日だけを出す箇所は、対応する書式がないため追加が必要 |
| 素の `<button>` `<input>` `<select>`（docs/08 §8） | ガントチャート以外では8ファイル（`notifications/send/page.tsx`、`modern-calendar.tsx`、`progress-history-content.tsx`、`milestone-modal.tsx`、`scheduling-workbench.tsx`、`monthly-summary-table.tsx`、`project-info-card.tsx`、`wbs-tag-input.tsx`） | `src/components/ui/` の部品に置き換えられるかを、変更するときに判断する |
| `src/app/notifications/send/page.tsx` のフォーム（docs/08 §2） | `useState` で手書きしている | 項目が多く、JSON の入力とプレビューもあるため、react-hook-form へ移す効果に対してリスクが大きい |
| Application Service のエラーの返し方（docs/08 §5） | 明らかな違反は修正済み。全サービスの点検はしていない | 新規作成・変更のときに確認すれば足りる |
| Server Action の独自の戻り値の型（docs/03） | `NotificationActionResult`、`ProgressHistoryActionResult`、`EvmActionResult`、`loginAction` の戻り値が `ActionResult<T>` ではない | 失敗時のキーは `error` にそろっているため、統一する実利は小さい |

### 重複している型

| 型 | 定義している場所 |
|---|---|
| `DependencyType` | `src/types/task-dependency.ts`、`src/features/gantt/types.ts` |
| `EvmCalculationMode` | `src/types/evm.ts`、`src/domains/evm/task-evm-data.ts` |
| `PhaseCoefficient` | `src/domains/wbs/phase-coefficient-service.ts`、`src/app/wbs/analytics/_components/coefficient-table.tsx` |
| `PhaseProportion` | `src/domains/wbs/phase-proportion-service.ts`、`src/app/wbs/analytics/_components/proportion-table.tsx` |
| `PushSubscriptionData` | `src/applications/notification/inotification-repository.ts`、`src/lib/push-notification.ts` |
| `TaskAllocationUI`、`DailyWorkAllocationUI` | `src/features/assignee-gantt/components/` の `gantt-cell.tsx`、`gantt-row.tsx` |
| `AssigneeOption` | `src/features/gantt/components/inline-task-edit-panel.tsx`、`src/features/gantt/hooks/use-gantt-data.ts` |

## 現状のままにするもの

規約と違って見えるが、理由があるため変更しない。

| 対象 | 理由 |
|---|---|
| `src/app/api/cron/notifications/route.ts` が `api-response` のヘルパーを使っていない | 一部だけ失敗したときに `success: false` と 207 を返す。ヘルパーの成功レスポンスは `success: true` 固定のため、置き換えると監視側から見た結果が変わる |
| `src/app/api/notifications/` の `mark-read`・`sync`・`analytics` が API Route のまま | `public/service-worker.js` から呼ぶ。Service Worker は Server Action を呼べない。`analytics` は受信をログに出すだけで、DB への保存は機能追加として扱う |
| `src/app/api/notifications/subscribe/route.ts` が API Route のまま | `src/lib/push-notification.ts` が、購読の保存を API に統一している |
| `assignee-working-calendar.ts`・`company-calendar.ts` の日付の手組み | `YYYY-MM-DD` を日付の突き合わせのキーに使っている。表示用の `formatDate` とは用途が違う |
| `src/features/assignee-gantt/components/gantt-header.tsx` の日付の整形 | 月・日・曜日を分けて返すため、`formatDate` では置き換えられない |
| 境界の `console.error` / `console.warn`、cron と通知 API の `console.log` | エラーの記録と、定期実行・受信の記録（docs/08 §6）。デバッグ用の `console.log` は削除済み |

## 機械的に確認しているもの

- レイヤーの境界と機能同士の参照の向き: `npm run lint`（`eslint.config.mjs` の `no-restricted-imports`。docs/04 を参照）
- 型（テストも含む）: `npm run typecheck`

どちらも CI で実行している。
