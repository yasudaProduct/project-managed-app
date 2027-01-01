# MySQLインポート 仕様書

## 1. 概要

本システムは、外部の **Geppo月報システム（MySQL）** をデータソースとして、2種類のデータを本アプリケーション（PostgreSQL）へインポートする。

月報（作業実績）とスケジュールを、外部システムが出力した **ファイル** から取り込む仕組みは、[16: 外部からのインポート](./16-external-import.md) にまとめた。月報のデータベースからの取り込み（4章）は、その共通の取り込み本体を使う。

| インポート種別        | データソース（MySQL）                     | インポート先（PostgreSQL） | 実行サービス                    |
| --------------------- | ----------------------------------------- | -------------------------- | ------------------------------- |
| **GEPPO**（月報実績） | `geppo` テーブル（日別工数 DAY01〜DAY31） | `WorkRecord`（作業記録）   | `GeppoImportApplicationService` |
| **WBS**（ExcelのWBS） | `wbs` テーブル（Excel取り込み済みWBS）    | `WbsTask`（タスク）        | `WbsSyncApplicationService`     |

データの正は、種別によって違う。

| データ             | 正       | 取り込み方                                                                                     |
| ------------------ | -------- | ---------------------------------------------------------------------------------------------- |
| 月報（実績工数）   | 月報のシステム | 定期インポート、または画面・API から取り込む                                             |
| タスク（WBS）      | システム | 初回作成などの入力補助として、画面でプレビューを確認してから取り込む。定期・API では取り込まない |

WBSの扱いを決めた経緯は [計画書](../plans/excel-wbs-import-as-input-aid.md) を参照。バッファ計画の確定後のルールは 5.9 にまとめた。

いずれも非同期の **インポートジョブ（`ImportJob`）** として登録・実行され、進捗・結果が永続化される。インポート元の MySQL は本アプリの主データベース（PostgreSQL）とは独立した接続として扱われる。

### このインポートが解決すること

- 別システム（Geppo月報）で記録された日別の作業実績工数を、本システムのWBSタスクに紐づけて取り込む
- Excelから月報MySQLに取り込まれたWBS構造（タスク・期間・工数・担当者）を、本システムのタスクとして取り込み、入力の手間を省く
- 月報のキー（要員ID・プロジェクトID・WBS_NO）を、キーの対応表と既定の照合で、利用者・WBS・タスクに対応づける。対応づかない利用者がいれば、取り込まずに知らせる
- ジョブとして実行状況と実行の記録（実行者・モード・件数）を残し、完了/失敗を通知する

---

## 2. 用語定義

| 用語                              | 説明                                                                                                           |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **インポートジョブ（ImportJob）** | インポート処理の単位。`type`（GEPPO/WBS）・`status`・進捗・結果を持ち、PostgreSQLに永続化される                |
| **キーの対応づけ**                | MySQL側のキー（要員ID・プロジェクトID・WBS_NO）を、本システムのエンティティ（User・WBS・Task）へ対応づける処理（4.2） |
| **キーの対応表**                  | 送信元「月報（MySQL）」に登録する、月報のキーと利用者・WBS の対応（[16](./16-external-import.md) 4章）         |
| **事前検証**                      | 実際の書き込み前に、データの整合性を検証する処理。失敗時は書き込みを行わない                                   |
| **ドライラン（dryRun）**          | DBを変更せず、変換結果・件数のみを返す試験実行モード                                                           |
| **範囲の置き換え**                | GEPPOインポートの書き込み方式。範囲（期間 × 人 × WBS）の作業実績を消してから登録する                           |
| **WBSのインポートのモード（syncMode）** | WBSの書き込み方式。`diff`（差分）/ `replace`（洗い替え）                                                 |
| **プレビュー**                    | WBSを取り込む前に、何が変わるか・何が失われるかを示すこと。DBは変更しない                                      |
| **日次展開**                      | 月報の `DAY01`〜`DAY31` を、`GEPPO_YYYYMM` と組み合わせて日付つきの作業記録に分解する処理                      |

---

## 3. インポートジョブ（ImportJob）

### 3.1 ジョブの種別とステータス

定義: [`src/domains/import-job/import-job-enums.ts`](../../src/domains/import-job/import-job-enums.ts)

| 種別（`ImportJobType`） | 説明                 |
| ----------------------- | -------------------- |
| `GEPPO`                 | 月報実績のインポート（月報のデータベースから） |
| `WBS`                   | ExcelのWBSのインポート |
| `SCHEDULE`              | ファイルで受け取ったスケジュールの取り込み（[16](./16-external-import.md)） |
| `WORK_RECORD`           | ファイルで受け取った作業実績の取り込み（[16](./16-external-import.md)） |

| ステータス（`ImportJobStatus`） | 説明               |
| ------------------------------- | ------------------ |
| `PENDING`                       | 作成直後・実行待ち |
| `RUNNING`                       | 実行中             |
| `COMPLETED`                     | 正常完了           |
| `FAILED`                        | 失敗               |
| `CANCELLED`                     | キャンセル         |

### 3.2 APIエンドポイント

| メソッド・パス                       | 役割                                                                 |
| ------------------------------------ | -------------------------------------------------------------------- |
| `GET /api/import-jobs`               | ジョブ一覧取得（`userId` / `status` でフィルタ可能）                 |
| `POST /api/import-jobs`              | 月報のジョブ作成（`type` は `GEPPO` だけ。`WBS` は 400）。送信元「月報（MySQL）」の API トークンが要る |
| `POST /api/imports/[target]`         | ファイルを受け取って取り込む（[16](./16-external-import.md) 7章）。送信元の API トークンが要る |
| `POST /api/import-jobs/[id]/execute` | 実行待ちのジョブを今すぐ開始する（通常は不要。`PENDING` 以外は 409） |
| `GET /api/import-jobs/[id]/stream`   | SSEによる進捗のストリーミング配信                                    |

`POST /api/import-jobs` は実績を置き換える操作なので、送信元「月報（MySQL）」の API トークン（`Authorization: Bearer <トークン>`。インポート設定の一覧から発行する）を持つ呼び出し元だけが実行できる。トークンがなければ 401、ほかの送信元のトークンなら 403 を返す。

`POST /api/import-jobs` が WBS を受け付けないのは、プレビューを通らずにタスクを書き換えられてしまうためである。WBSのジョブは、画面のサーバーアクション（`createImportJob`）だけが作る。APIの詳細は [IMPORT_API_DOCS.md](../IMPORT_API_DOCS.md) を参照。

実装: [`src/app/api/import-jobs/route.ts`](../../src/app/api/import-jobs/route.ts)、[`src/app/api/import-jobs/[id]/execute/route.ts`](../../src/app/api/import-jobs/[id]/execute/route.ts)

### 3.3 ジョブ実行の全体フロー

```
createJob()                      … ジョブ作成（status=PENDING）
        │  dispatchPendingJobs()：実行中のジョブがなければ、作成順に1件だけ開始
        ▼
startJob() で status=RUNNING → executeImportInBackground(jobId)（完了は待たない）
        ├─ job.type === 'GEPPO' → executeGeppoImport()
        ├─ job.type === 'WBS'   → executeWbsImport()
        └─ job.type === 'SCHEDULE' / 'WORK_RECORD' → executeUploadImport()（16 仕様書）
        │
        ├─ 成功: completeJob() → status=COMPLETED → 通知送信
        └─ 失敗: failJob()     → status=FAILED    → 通知送信
        │
        └─ 次の実行待ちジョブを開始
```

ジョブ管理（状態遷移・進捗記録）は [`ImportJobApplicationService`](../../src/applications/import-job/import-job-application-service.ts)（`createJob` / `startJob` / `updateJobProgress` / `completeJob` / `failJob` / `cancelJob` / `addProgress`）が担う。

### 3.4 完了・失敗通知

ジョブの完了/失敗時に、ジョブ作成者（`createdBy`）へ通知を送信する。作成者が未設定の場合はWBSの担当者全員へ送信する。

- 通知チャネル: `IN_APP` + `PUSH`
- 通知種別: `IMPORT_JOB_COMPLETED` / `IMPORT_JOB_FAILED`
- 優先度: 成功=`MEDIUM`、失敗=`HIGH`
- 通知送信自体の失敗はログ出力のみで、ジョブ処理は継続する

画面から実行したジョブには、ログインしているユーザーを作成者として残す。このため、通知は実行した本人だけに届く。定期インポート・API・未ログインの場合は作成者がなく、WBSの担当者全員に届く。

### 3.5 実行の記録

インポートの記録は `ImportJob` に残り、「インポートジョブ管理」（`/import-jobs`）で確認できる。

| 記録         | 保存先                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| 実行日時     | `createdAt` / `startedAt` / `completedAt`                                                                     |
| 実行者       | `createdBy`（定期インポート・API・未ログインは空。画面では「—」）                                             |
| モード       | `options.syncMode`（WBSだけ）                                                                                 |
| 内容の要約   | `result`。WBSは `recordCount` と、追加・変更・変更なし・削除の件数（5.2 の数え方。プレビューと同じ）         |
| 確認した削除 | `options.confirmedDeletedTaskNos`（WBSだけ。プレビューで確認した、削除されるタスクのタスクNo）                |
| 決めた内容   | `options.decision`（バッファ計画の確定後のWBSだけ。追加するタスクの扱いと、計画変更・取り崩しの理由。5.9）    |

### 3.6 月報の定期インポート

WBSごとに、月報の定期実行を設定できる（WBS画面の「設定」タブ。`WbsImportSchedule`）。時刻が来ると、そのWBSの前月分・当月分の月報のジョブを作る。**WBS（タスク）は定期では取り込まない。**

以前の設定は、「実績も取り込む」が有効だったものを月報の定期インポートとして引き継ぎ、無効だったものは停止した（`prisma/migrations/20261227000000_actuals_only_import_schedule`）。

---

## 4. GEPPOインポート（月報実績 → WorkRecord）

実行サービス: [`GeppoImportApplicationService`](../../src/applications/geppo-import/geppo-import-application-service.ts)

月報のデータベースからの取り込みは、「取得 → 標準形式への変換 → 共通の取り込み本体」の3つだけを行う。利用者・WBS・タスクの対応づけ、検証、範囲の置き換えは、ファイルからの作業実績の取り込みと同じ本体（[`WorkRecordImportService`](../../src/applications/external-import/work-record-import-service.ts)）が行う。標準形式・キーの解決・取り込み範囲の仕様は [16: 外部からのインポート](./16-external-import.md) を参照。

```ts
executeImport(options: GeppoImportOptions): Promise<GeppoImportResult>
```

### 4.1 オプション（GeppoImportOptions）

定義: [`src/domains/geppo-import/geppo-import-result.ts`](../../src/domains/geppo-import/geppo-import-result.ts)

| オプション           | 型                    | 説明                                                    |
| -------------------- | --------------------- | ------------------------------------------------------- |
| `targetMonth`        | `string`（`YYYY-MM`） | 対象月。省略時は **全期間**                             |
| `targetProjectNames` | `string[]`            | 対象の WBS（名前で指定）。指定すると、その WBS に対応する行だけを取り込む |
| `dryRun`             | `boolean`             | DBを変更しない試験実行                                  |

書き込みは、範囲の置き換えだけである（以前あった `merge` モードは廃止した）。

### 4.2 キーの対応づけ

月報のキーは、送信元「月報（MySQL）」の **キーの対応表**（インポート設定 → 月報（MySQL）→ キーの対応表）と、既定の照合で対応づける。

| 対象     | 月報のキー               | 1. キーの対応表           | 2. 既定の照合                          |
| -------- | ------------------------ | ------------------------- | -------------------------------------- |
| 利用者   | `geppo.MEMBER_ID`        | 利用者キー → 利用者       | ユーザーID（`users.id`）と同じ         |
| WBS      | `geppo.PROJECT_ID`       | プロジェクトキー → WBS    | WBS の名前（`wbs.name`）と同じ         |
| タスク   | (`PROJECT_ID`, `WBS_NO`) | （対応表なし）            | 対応づいた WBS の中で、タスクNo と同じ |

- WBS の名前を `PROJECT_ID` に合わせなくても、対応表に登録すれば取り込める
- **メールアドレスの前方一致（`email` が `MEMBER_ID` で始まる）での対応づけは廃止した。** この規則でだけ対応づいていた `MEMBER_ID` は、移行のスクリプトでキーの対応表に登録する（4.6）

| 対応づかないもの             | 扱い                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| WBS（`PROJECT_ID`）          | その行を取り込まない（案件外の作業は取り込まない）。件数を結果の `skippedCount` に示す |
| 利用者（WBS に対応する行）   | **全体を取り込まない**（ジョブは `FAILED`。理由に `MEMBER_ID` を示す）                 |
| タスク                       | WBS にだけ紐づけて取り込む（`taskId` は空）                                            |

以前は、WBS に対応しない行も、WBS にもタスクにも紐づかない作業実績として取り込んでいた。この実績は置き換えの範囲に入らず、取り込み直すたびに増えていた。いまは取り込まない。

### 4.3 実行（executeImport）

```
1. 月報の行を取得する（targetMonth があればその月、なければ全期間）
   → 0件なら例外（「対象月 YYYY-MM のGeppoデータが見つかりません」）
2. 標準形式の行に変換する（4.4 日次展開）
3. 取り込みの計画を立てる（WorkRecordImportService.plan）
   - 期間: targetMonth があればその月の初日〜末日。なければ、取り込む行の月の初日〜末日
   - 人:   月報に載っていて、利用者に対応づいた人
   - WBS:  月報に載っていて、対応づいた WBS（targetProjectNames があれば、その中だけ）
   → 取り込めなければ例外（利用者が対応づかない／取り込む行がない）
4. dryRun なら、何も書き込まずに件数と変換結果を返す
5. 範囲（期間 × 人 × WBS）の作業実績を消し、月報の内容を登録する（1つのトランザクション）
```

- 置き換えは月単位である。月報で実績を消した日（0時間に訂正した日）の古い作業実績は、取り込み直すと消える
- 範囲の外（ほかの WBS・ほかの人・ほかの月）の作業実績には触れない
- 再実行しても結果は同じになる

### 4.4 日次展開（convertGeppoToStandardRecords）

実装: [`src/applications/geppo-import/geppo-standard-row-converter.ts`](../../src/applications/geppo-import/geppo-standard-row-converter.ts)

月報は「1人 × 1か月 × 1つの作業」が1行で、日ごとの作業時間を `DAY01`〜`DAY31` に持つ。これを、標準形式の「1人 × 1日 × 1つの作業」の行に展開する。

- 作業時間が0より大きい日だけを行にする
- 月の実日数を超える日（30日までの月の31日など）に作業時間が入っていたら、その日は行にせず、`errors[]`（`errorType='INVALID_DATA'`）に残して続ける。そのまま日付にすると翌月1日の実績になり、その月の置き換えの範囲から外れて、取り込み直すたびに増えるためである
- 行にできる日が1つもない月報の行は、その月の初日の0時間の行にする。0時間の行は登録されないが、その人と WBS が置き換えの範囲に残り、全日を0時間に訂正した月の古い実績が消える
- 日付は UTC 0時の暦日として作る（`createUtcDateFromYearMonthDay`）。ローカルタイムゾーンで作ると、JST の環境で前日にずれる

### 4.5 結果型（GeppoImportResult）

| フィールド          | 説明                                                                            |
| ------------------- | ------------------------------------------------------------------------------- |
| `totalGeppoRecords` | 取得した月報の行数                                                              |
| `totalWorkRecords`  | 登録する作業実績の件数                                                          |
| `successCount`      | 同上                                                                            |
| `errorCount`        | 行にできなかった日の件数（存在しない日）                                        |
| `skippedCount`      | WBS に対応しないため取り込まなかった行の件数（日ごとに展開したあとの行数）      |
| `createdCount`      | 登録した件数（dryRun では、登録する予定の件数）                                 |
| `deletedCount`      | 置き換えで消した件数（dryRun では 0）                                           |
| `updatedCount`      | 常に 0（置き換えのため）                                                        |
| `errors`            | `GeppoImportError[]`（`memberId`・`projectId`・`date`・`errorType`・`message`） |
| `importedRecords`   | dryRun のときだけ、登録する予定の作業実績                                       |

### 4.6 メールアドレスの前方一致からの移行

`MEMBER_ID` をメールアドレスの前方一致で対応づけていた利用者は、キーの対応表に登録しないと、取り込みが「利用者が対応づかない」で失敗する。移行のスクリプト（[`scripts/migrate-geppo-user-keys.ts`](../../scripts/migrate-geppo-user-keys.ts)）で登録する。

```bash
# 登録する内容を表示するだけ（何も書き込まない）
npm run geppo:migrate-user-keys

# キーの対応表に登録する
npm run geppo:migrate-user-keys -- --apply
```

- ユーザーID と同じ `MEMBER_ID` は、登録しなくても対応づく
- 前方一致で1人に決まる `MEMBER_ID` を登録する。複数の利用者に当たるものは登録せず、一覧に出す（画面で対応づける）
- すでにキーの対応表にある `MEMBER_ID` は変えない

### 4.7 Geppoデータの検索（リポジトリ）

[`GeppoRepository.searchWorkEntries`](../../src/infrastructures/geppo/geppo-repository.ts#L25) は `geppoPrisma.geppo` に対し以下を行う。

- `PROJECT_ID` / `MEMBER_ID` の等価フィルタ
- `dateFrom` / `dateTo`（Date）を `YYYYMM` 文字列へ変換し、`GEPPO_YYYYMM` の範囲（`gte`/`lte`）でフィルタ
- ソート（既定 `GEPPO_YYYYMM` 降順）、ページネーション（`skip`/`take`）
- インポート時の取得上限は **1ページあたり 10,000件**（`{ page: 1, limit: 10000 }`）

> `MEMBER_ID || ''` のように null安全化したうえで、`DAY01`〜`DAY31` を `day01`〜`day31`（小文字）にマッピングして返す。

---

## 5. WBSインポート（MySQL wbs → WbsTask）

実行サービス: [`WbsSyncApplicationService`](../../src/applications/wbs-sync/wbs-sync-application-service.ts)

MySQLの `wbs` テーブルを [`ExcelWbsRepository`](../../src/infrastructures/wbs-sync/excel-wbs-repository.ts)（`geppoPrisma.wbs` を参照）から取得し、本システムのWBSタスクへ取り込む。Excelデータは **WBS名（`wbs.name` = `PROJECT_ID`）** をキーに取得する。

画面の流れは、モードを選ぶ → プレビューを確認する → 実行する、の順。プレビューを通らずに取り込む経路はない。

バッファ計画を確定したWBSでは、ルールが変わる。5.1〜5.8 は確定前のルールで、確定後のルールは 5.9 に示す。検証（5.4）と結果型（5.8）は共通である。

### 5.1 モードと取り込む項目

| モード                | メソッド                     | 動作                                                                                         |
| --------------------- | ---------------------------- | -------------------------------------------------------------------------------------------- |
| `diff`（差分）        | `syncDiff(wbsId, options)`   | タスクNoで照合し、追加・更新・復活・論理削除を適用する。タスクのIDと作業実績の紐付けは残る   |
| `replace`（洗い替え） | `replaceAll(wbsId, options)` | 既存タスクを論理削除済みも含めてすべて物理削除し、Excelの全行から作り直す                     |

取り込む項目は、タスク名・工程・担当者・状態・進捗率・実績日・予定（日程・工数）・基準（日程・工数）。画面で編集した値も、Excelの値で上書きされる。

Excelのタスク単位のバッファ工数（`KIJUN_KOSU_BUFFER`）は取り込まない。バッファはタスクに持たせず、プロジェクトのバッファとして管理するためである（[15 バッファ管理](./15-buffer.md)）。

### 5.2 差分の求め方

プレビューと実行は、同じ関数（[`buildWbsImportDiff`](../../src/domains/wbs-sync/wbs-import-diff.ts)）で差分を求める。Excelの行と**有効なタスク**を、タスクNoで照合する。

| 区分     | 条件                                                                                                     |
| -------- | -------------------------------------------------------------------------------------------------------- |
| 追加     | Excelにあり、有効なタスクにない。論理削除済みの同じ番号のタスクがあれば、差分では復活になる（追加に数える） |
| 変更     | 両方にあり、タスク名・工程・担当者・状態・進捗率・基準・予定のどれかが違う                               |
| 変更なし | 両方にあり、上の項目がすべて同じ                                                                         |
| 削除     | 有効なタスクにあり、Excelにない                                                                          |

実績日は、差分インポートの進捗スナップショットにだけ残るため、違いがあっても「変更」には数えない。

### 5.3 プレビュー（previewImport）

サーバーアクション `previewWbsImport` → `previewImport(wbsId, mode)`。DBは変更せず、ログも残さない。

| 示すこと                                                | 内容                                                                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 件数と工数の増減                                        | 追加・変更・変更なし・削除の件数、予定工数と基準工数の合計の前後                                                             |
| 削除されるタスク                                        | 作業実績の時間と、依存関係の有無を添える                                                                                     |
| 変更されるタスク                                        | 変わる項目                                                                                                                   |
| 追加されるタスク                                        | 削除済みからの復活かどうかを添える                                                                                           |
| タスクNoの付け替えの疑い                                | 削除と追加のうち、名前と工程が同じもの。取り込むと作業実績や依存関係は引き継がれない                                         |
| 形式から外れるタスクNo                                  | 「工程コード-4桁の連番」でないもの。取り込みは止めない                                                                       |
| 洗い替えで失われるもの                                  | 作り直すタスクの件数、消える依存関係、紐付けが外れる作業実績、すべて削除される進捗スナップショット、タスクのIDが変わること |
| 取り込めない行                                          | 5.4 の検証エラー。1件でもあれば差分は示さず、実行もできない                                                                  |

削除があるとき、または洗い替えのときは、確認のチェックを入れるまで実行できない。

### 5.4 事前検証（原子性の担保）

両モードとも、**全Excel行をドメイン（`Task`）として構築・検証してから**書き込む。

- 1行でも検証エラーがあれば、DBを一切変更せず中断する（部分的な置換を起こさない）。
- 検証項目: タスクNo必須・重複なし、フェーズ必須かつ存在、担当者（指定時）の存在 など。
- 検証エラーは `ValidationError[]`（`taskNo`・`field`・`message`・`value`・`rowNumber`）として `result.errorDetails` に格納される。

> タスク名が空の行は、現状エラーにせず `'(無題のタスク)'` で代替する（実装上のTODOあり）。

### 5.5 確認していない削除の防止

実行側は、プレビューで確認した削除（`options.confirmedDeletedTaskNos`）を受け取り、実行時に求め直した差分と比べる。**確認していない削除が1件でもあれば、何も取り込まずに失敗にする**（両モード共通）。プレビューの後に、システムでタスクが追加されたり、Excelの行が減ったりした場合に、確認なしで削除しないためである。

`errorDetails` には、理由（`message`）と、対象のタスクNo（`unconfirmedDeletedTaskNos`）を残す。

> 追加・変更の内容がプレビューの後に変わっていても、中断はしない。実行時点のExcelの値で取り込む。

### 5.6 replaceAll（洗い替え）

```
1. WBS存在チェック、Excelデータ取得（WBS名）
2. [事前検証] 全行を Task ドメインへ構築（エラーがあれば中断）
3. 差分を求め、確認していない削除があれば中断
4. [適用：単一トランザクション]
     replaceAllTasks(wbsId, tasks)
       = 既存タスク全削除 ＋ スナップショット履歴クリア ＋ 新規タスク全作成
5. SyncLog を記録（SUCCESS / FAILED）
```

洗い替えで紐付けの外れた作業実績は、月報を取り込み直すと、タスクNoで紐付け直される（4.2）。

### 5.7 syncDiff（差分）

```
1〜3. replaceAll と同様
4. 既存の状態 findSyncStateByWbsId(wbsId)（id / taskNo / isDeleted）を取得
5. [差分バケット構築（純粋計算・DB操作なし）]
     - toCreate:      Excelにあり既存になし（新規）
     - toUpdate:      Excelにあり既存にあり（id保持で更新。論理削除済みは復活）
     - toSoftDelete:  3. の差分で「削除」になったタスク
6. スナップショット入力（時点データ）を構築
7. [適用：単一トランザクション]
     applySyncDiff(wbsId, {toCreate, toUpdate, toSoftDeleteIds}, now, {syncLogData, snapshotInputs, snapshotAt})
       = 差分適用 ＋ SyncLog採番・記録 ＋ 進捗スナップショット追記
```

- 差分適用・SyncLog採番・スナップショット追記を**単一トランザクション**で行い、整合性を担保する。
- 進捗スナップショットは EVM の過去メトリクス再構築（[02: EVM仕様書](./02-evm.md) 付録）の入力となる。消失タスクは `isRemoved=true` の tombstone スナップショットとして記録される。

### 5.8 結果型（SyncResult）

| フィールド                                     | 説明                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `success`                                      | インポートの成否                                                                           |
| `projectId`                                    | 対象プロジェクトID（Excel側の `PROJECT_ID`）                                               |
| `recordCount`                                  | Excel側レコード数                                                                          |
| `addedCount` / `updatedCount` / `deletedCount` | 書き込んだ件数（新規・更新・削除）。`updatedCount` は値が変わらなかったタスクと復活も含む  |
| `summary`                                      | 5.2 の数え方による件数（追加・変更・変更なし・削除）。成功時だけ。ジョブの結果に保存する    |
| `errorDetails`                                 | 検証エラー、確認していない削除などの詳細                                                   |

### 5.9 バッファ計画の確定後の差分インポート

実行サービス: [`ConfirmedWbsImportService`](../../src/applications/wbs-sync/confirmed-wbs-import-service.ts)（`WbsSyncApplicationService` が、計画が確定済みなら処理を渡す）

確定後は、承認された計画（基準と BAC）を記録なしで変えないように、次の制限を加える（[15: バッファ管理仕様書](./15-buffer.md) 6章）。

| 項目 | 確定後のルール |
| --- | --- |
| モード | 差分だけ。洗い替えは、プレビューも実行も受け付けない |
| 既存のタスク | タスク名・工程・担当者・予定だけを取り込む。基準・状態・進捗率・実績日は取り込まない |
| 追加するタスク | 上の項目と基準を取り込み、未着手・0% で作る。基準（日程・工数）のそろっていない行は追加できない |
| Excelにないタスク | プレビューで選んだものだけを論理削除する。既定は削除しない |
| 取り崩しで作ったタスク | 対象外。変更も削除もしない |

差分は [`buildConfirmedWbsImportDiff`](../../src/domains/wbs-sync/confirmed-wbs-import-diff.ts) で求め、プレビューと実行で共通に使う。

#### 追加と削除の扱い

追加するタスクは、1件ずつ扱いを選ぶ（既定は「計画変更として追加」）。

| 扱い | 登録するもの |
| --- | --- |
| 計画変更として追加 | 計画変更の記録（15: 8章）。選んだ削除とまとめて1件にし、出どころを「インポート」にする |
| バッファの取り崩しとして追加 | タスク1件につき、取り崩し1件（15: 7.4）。取り崩し量は基準工数とし、理由の区分と理由を入力する |
| 追加しない | 何も登録しない。Excelに残っているが、システムでは不要な行のために用意した。次のインポートでも、もう一度選ぶ |

- 計画変更の区分のルール（組み替えは増減 0h、訂正では追加できない、など）は、画面から登録するときと同じ
- 取り崩しの上限は、1回のインポートの合計で判定する。未使用の枠を超えれば受け付けず、バッファ残だけを超えるときは確認を求める
- 基準工数が 0h のタスクは、取り崩しにはできない
- 論理削除済みの同じ番号のタスクがあれば、そのタスクを復活させる。作業実績とのつながりを保つためである

#### プレビュー

5.3 の内容（洗い替えのものを除く）に加えて、次のものを示す。追加と削除の選び方に合わせて、件数と工数は表示し直す。

- 当初BACとの差への影響
- 基準がなく、追加できない行
- 対象外のタスク（取り崩しで作ったタスク）と、Excelとの違い
- 取り込まない項目に違いがあるタスク

#### 実行

- プレビューで決めた内容は、ジョブの `options.decision` に残す。実行者が計画変更と取り崩しの登録者になるため、ログインが必要
- 実行するときに差分を求め直し、次のどれかに当たれば、**何も取り込まずに失敗にする**
  - プレビューの後に、バッファ計画が変わった（版で照合する）
  - 追加できるタスクか、その基準工数が、プレビューと違う
  - 選んだ削除の対象が、削除できない状態になっている
  - 計画変更や取り崩しのルールに反する
- 変更の内容（予定など）がプレビューの後に変わっていても、中断はしない（5.5 と同じ）
- タスク・計画変更の記録・取り崩し・バッファ計画の版・SyncLog・進捗スナップショットを、1つのトランザクションで書き込む

---

## 6. エントリーポイント（画面）

| 画面名               | パス                                                                               | 役割                                                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| インポート設定       | [`src/app/settings/import-sources/page.tsx`](../../src/app/settings/import-sources/page.tsx) | 送信元「月報（MySQL）」のキーの対応表（`MEMBER_ID` → 利用者、`PROJECT_ID` → WBS）と、API トークンの発行 |
| Geppo月報インポート  | [`src/app/work-records/geppo/page.tsx`](../../src/app/work-records/geppo/page.tsx) | 接続確認・月報データの検索/プレビュー。Server Action（`checkGeppoConnection` / `getGeppoFilterOptions` / `searchGeppoWorkEntries`） |
| WBS詳細              | [`src/features/import-job/components/wbs-import-job-buttons.tsx`](../../src/features/import-job/components/wbs-import-job-buttons.tsx) | 「月報」「WBS」のボタン。WBSはプレビュー（`wbs-import-preview-dialog.tsx`）を確認してから取り込む |
| インポートジョブ管理 | [`src/app/import-jobs/page.tsx`](../../src/app/import-jobs/page.tsx)               | 実行の記録（実行者・モード・件数）の確認と、進捗監視（SSE）                                                                         |

---

## 7. エラーハンドリングと冪等性

| 観点                        | 挙動                                                                      |
| --------------------------- | ------------------------------------------------------------------------- |
| 取り込めない（GEPPO）       | 利用者が対応づかない・取り込む行がない → `executeImport` が例外をスロー → ジョブは `FAILED`、理由を保存。何も書き込まない |
| 存在しない日（GEPPO）       | 当該日を行にせず `errors[]` に蓄積、処理は継続                            |
| 検証エラー（WBS）           | DBを一切変更せず中断（部分置換なし）、`SyncLog` に FAILED を記録          |
| 確認していない削除（WBS）   | 同上（5.5）                                                               |
| 確定後のルール違反（WBS）   | 同上（5.9）。理由をジョブに残す                                           |
| トランザクションエラー      | ロールバック。`SyncError(TRANSACTION_ERROR)` に包んで再スロー             |
| 冪等性（GEPPO）             | 範囲（期間 × 人 × WBS）を削除してから登録（1つのトランザクション）。再実行で同一結果に収束 |
| 冪等性（WBS `diff`）        | taskNo をキーに upsert/revive/soft-delete。再実行で同一結果に収束         |
| ジョブ通知の失敗            | ログ出力のみ。ジョブ処理は継続                                            |

---

## 8. エッジケース一覧

| ケース                                     | 挙動                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| 対象月/期間にGeppoデータが0件              | 例外（ジョブは `FAILED`）。何も書き込まない                                          |
| `targetProjectNames` に対応するデータが0件 | 取り込む行がないため、例外（ジョブは `FAILED`）                                      |
| 利用者が対応づかない（WBS に対応する行）   | 全体を取り込まない（ジョブは `FAILED`）。キーの対応表に登録してから、取り込み直す    |
| WBS に対応しない `PROJECT_ID`              | その行を取り込まない（`skippedCount`）。ほかの行は取り込む                           |
| タスクが見つからない `WBS_NO`              | WBS にだけ紐づけて取り込む（`taskId` は空）                                          |
| `DAY01`〜`DAY31` がすべて0                 | 登録しないが、その人と WBS の、その月の古い実績は消える（4.4）                       |
| 月の実日数を超える日に作業時間がある       | その日は取り込まず `errors[]` に残す。ほかの日は取り込む                             |
| `targetMonth` 未指定（全期間）             | 置き換える期間は、取り込む行の月の初日〜末日                                         |
| Geppoレコードが10,000件超                  | 取得上限10,000件で打ち切られる（1ページ取得のため）                                  |
| バッファ計画を確定したWBSへの洗い替え       | プレビューも実行も受け付けず、理由を返す（Excelにはアクセスしない）                  |
| プレビューの後に、確定・確定の取り消しをした | 何も取り込まずに失敗にする。もう一度プレビューを確認する                             |
| プレビューの後に、バッファ計画が変わった    | 同上（5.9）                                                                          |
| WBSのインポートでExcel側データなし         | プレビューはエラーを表示して閉じる。実行は `SyncError(VALIDATION_ERROR/CONNECTION_ERROR)` |
| WBSのインポートで1行でも検証エラー         | プレビューに行番号と理由を示し、実行できない。実行側でもDBを変更せず中断する         |
| プレビューの後に、削除されるタスクが増えた | 何も取り込まずに失敗にする。もう一度プレビューを確認する（5.5）                      |
| ジョブが `PENDING` 以外で execute 呼び出し | 409 エラー                                                                           |
| APIで `type` が `GEPPO` 以外               | 400 エラー（`WBS` も受け付けない）                                                   |
| APIでトークンがない・誤っている            | 401 エラー。送信元「月報（MySQL）」以外のトークンは 403 エラー                       |

---

## 9. 処理フロー全体図

```
                         ┌──────────────────────────────────────┐
                         │  MySQL（Geppo月報システム）              │
                         │  - geppo（DAY01〜DAY31）                │
                         │  - wbs（ExcelのWBS）                     │
                         └───────────────┬──────────────────────┘
                                         │ geppoPrisma（GEPPO_DATABASE_URL）
                ┌────────────────────────┼────────────────────────┐
                │                        │                          │
        GeppoRepository           ExcelWbsRepository                │
                │                        │                          │
                ▼                        ▼                          │
   GeppoImportApplicationService   WbsSyncApplicationService        │
   - executeImport                 - previewImport                  │
       │ 日次展開（標準形式へ）          - replaceAll / syncDiff          │
       ▼                                │ 事前検証→トランザクション適用     │
   WorkRecordImportService              │ SyncLog・スナップショット         │
       │ キーの解決・範囲の置き換え      │                                  │
       ▼                                ▼                          │
   WorkRecord（作業記録）           WbsTask（タスク）                  │
                │                        │                          │
                └────────────┬───────────┘                          │
                             ▼                                      │
                   PostgreSQL（本システム）  ◀────────────────────────┘
                             ▲
                   ImportJob（PENDING→RUNNING→COMPLETED/FAILED）
                   ＋ 完了/失敗通知（IN_APP / PUSH）
```

---

## 付録: 関連クラス一覧

| クラス / 関数                   | ファイル                                                            | 責務                                      |
| ------------------------------- | ------------------------------------------------------------------- | ----------------------------------------- |
| `GeppoImportApplicationService` | `src/applications/geppo-import/geppo-import-application-service.ts` | 月報インポート（取得 → 変換 → 共通の本体） |
| `convertGeppoToStandardRecords` | `src/applications/geppo-import/geppo-standard-row-converter.ts`     | 月報の行の日次展開（標準形式の行へ）      |
| `WorkRecordImportService`       | `src/applications/external-import/work-record-import-service.ts`    | 作業実績の取り込みの計画と、範囲の置き換え |
| `KeyResolver`                   | `src/applications/external-import/key-resolver.ts`                  | 利用者・WBS・タスクのキーの解決           |
| `planUserKeyMigration`          | `src/applications/geppo-import/user-key-migration.ts`               | メールアドレスの前方一致からの移行の計画  |
| `WbsSyncApplicationService`     | `src/applications/wbs-sync/wbs-sync-application-service.ts`         | WBSのインポート（プレビュー・差分・洗い替え） |
| `buildWbsImportDiff`            | `src/domains/wbs-sync/wbs-import-diff.ts`                               | プレビューと実行で共通の差分計算          |
| `ConfirmedWbsImportService`     | `src/applications/wbs-sync/confirmed-wbs-import-service.ts`         | バッファ計画の確定後の差分インポート      |
| `buildConfirmedWbsImportDiff`   | `src/domains/wbs-sync/confirmed-wbs-import-diff.ts`                     | 確定後の差分計算                          |
| `ConfirmedWbsImportRepository`  | `src/infrastructures/wbs-sync/confirmed-wbs-import-repository.ts`       | 確定後の取り込みを1つのトランザクションで書き込む |
| `ImportJobApplicationService`   | `src/applications/import-job/import-job-application-service.ts`     | インポートジョブの状態遷移・進捗管理      |
| `WorkRecordRepository`          | `src/infrastructures/work-record/work-record-repository.ts`         | 作業実績の範囲の置き換え（`replaceInScope`） |
| `GeppoRepository`               | `src/infrastructures/geppo/geppo-repository.ts`                     | MySQL `geppo` の検索・接続確認            |
| `ExcelWbsRepository`            | `src/infrastructures/wbs-sync/excel-wbs-repository.ts`                  | MySQL `wbs` の取得                        |
| `geppoPrisma`                   | `src/lib/prisma/geppo.ts`                                           | Geppo月報用 Prisma クライアント（MySQL）  |

### DI登録シンボル

定義: [`src/types/symbol.ts`](../../src/types/symbol.ts) / 登録: [`src/lib/inversify.config.ts`](../../src/lib/inversify.config.ts)

`IGeppoImportApplicationService` / `IWbsSyncApplicationService` / `IImportJobApplicationService` / `IWorkRecordApplicationService` / `IWorkRecordImportService` / `IKeyResolver` / `IImportSourceRepository` / `IExternalKeyMappingRepository` / `IGeppoRepository` / `IExcelWbsRepository` / `ISyncLogRepository` / `IConfirmedWbsImportService` / `IConfirmedWbsImportRepository`

---

## 付録: 関連画面一覧

| 画面名               | パス                                  | 関連内容                                   |
| -------------------- | ------------------------------------- | ------------------------------------------ |
| Geppo月報インポート  | `src/app/work-records/geppo/page.tsx` | MySQL接続確認・月報データの検索/プレビュー |
| WBS詳細              | `src/app/wbs/[id]/page.tsx`           | 月報・WBSのインポート、月報の定期実行の設定 |
| インポートジョブ管理 | `src/app/import-jobs/page.tsx`        | 実行の記録と進捗（SSE）の監視              |
