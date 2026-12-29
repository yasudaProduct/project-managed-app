# MySQLインポート 仕様書

## 1. 概要

本システムは、外部の **Geppo月報システム（MySQL）** をデータソースとして、2種類のデータを本アプリケーション（PostgreSQL）へインポートする。

| インポート種別        | データソース（MySQL）                     | インポート先（PostgreSQL） | 実行サービス                    |
| --------------------- | ----------------------------------------- | -------------------------- | ------------------------------- |
| **GEPPO**（月報実績） | `geppo` テーブル（日別工数 DAY01〜DAY31） | `WorkRecord`（作業記録）   | `GeppoImportApplicationService` |
| **WBS**（ExcelのWBS） | `wbs` テーブル（Excel取り込み済みWBS）    | `WbsTask`（タスク）        | `WbsSyncApplicationService`     |

データの正は、種別によって違う。

| データ             | 正       | 取り込み方                                                                                     |
| ------------------ | -------- | ---------------------------------------------------------------------------------------------- |
| 月報（実績工数）   | Excel    | 定期インポート、または画面・API から取り込む                                                   |
| タスク（WBS）      | システム | 初回作成などの入力補助として、画面でプレビューを確認してから取り込む。定期・API では取り込まない |

WBSの扱いを決めた経緯は [計画書](../plans/excel-wbs-import-as-input-aid.md) を参照。バッファ計画の確定後のルールは 5.9 にまとめた。

いずれも非同期の **インポートジョブ（`ImportJob`）** として登録・実行され、進捗・結果が永続化される。インポート元の MySQL は本アプリの主データベース（PostgreSQL）とは独立した接続として扱われる。

### このインポートが解決すること

- 別システム（Geppo月報）で記録された日別の作業実績工数を、本システムのWBSタスクに紐づけて取り込む
- Excelから月報MySQLに取り込まれたWBS構造（タスク・期間・工数・担当者）を、本システムのタスクとして取り込み、入力の手間を省く
- 取り込み前のマッピング検証（ユーザー・プロジェクト・タスク）により、対応関係が成立しないデータを事前に検出する
- ジョブとして実行状況と実行の記録（実行者・モード・件数）を残し、完了/失敗を通知する

---

## 2. 用語定義

| 用語                              | 説明                                                                                                           |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **インポートジョブ（ImportJob）** | インポート処理の単位。`type`（GEPPO/WBS）・`status`・進捗・結果を持ち、PostgreSQLに永続化される                |
| **マッピング**                    | MySQL側のキー（要員ID・プロジェクトID・WBS_NO）を、本システムのエンティティ（User・WBS・Task）へ対応づける処理 |
| **バリデーション（事前検証）**    | 実際の書き込み前に、マッピング成立率・データ整合性を検証する処理。失敗時は書き込みを行わない                   |
| **ドライラン（dryRun）**          | DBを変更せず、変換結果・件数のみを返す試験実行モード                                                           |
| **更新モード（updateMode）**      | GEPPOインポートの書き込み方式。`merge`（upsert）/ `replace`（対象範囲を削除して再作成）                        |
| **WBSのインポートのモード（syncMode）** | WBSの書き込み方式。`diff`（差分）/ `replace`（洗い替え）                                                 |
| **プレビュー**                    | WBSを取り込む前に、何が変わるか・何が失われるかを示すこと。DBは変更しない                                      |
| **日次展開**                      | 月報の `DAY01`〜`DAY31` を、`GEPPO_YYYYMM` と組み合わせて日付つきの作業記録に分解する処理                      |

---

## 3. インポートジョブ（ImportJob）

### 3.1 ジョブの種別とステータス

定義: [`src/domains/import-job/import-job-enums.ts`](../../src/domains/import-job/import-job-enums.ts)

| 種別（`ImportJobType`） | 説明                 |
| ----------------------- | -------------------- |
| `GEPPO`                 | 月報実績のインポート |
| `WBS`                   | ExcelのWBSのインポート |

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
| `POST /api/import-jobs`              | 月報のジョブ作成（`type` は `GEPPO` だけ。`WBS` は 400）             |
| `POST /api/import-jobs/[id]/execute` | 実行待ちのジョブを今すぐ開始する（通常は不要。`PENDING` 以外は 409） |
| `GET /api/import-jobs/[id]/stream`   | SSEによる進捗のストリーミング配信                                    |

`POST /api/import-jobs` が WBS を受け付けないのは、プレビューを通らずにタスクを書き換えられてしまうためである。WBSのジョブは、画面のサーバーアクション（`createImportJob`）だけが作る。APIの詳細は [IMPORT_API_DOCS.md](../IMPORT_API_DOCS.md) を参照。

実装: [`src/app/api/import-jobs/route.ts`](../../src/app/api/import-jobs/route.ts)、[`src/app/api/import-jobs/[id]/execute/route.ts`](../../src/app/api/import-jobs/[id]/execute/route.ts)

### 3.3 ジョブ実行の全体フロー

```
createJob()                      … ジョブ作成（status=PENDING）
        │  dispatchPendingJobs()：実行中のジョブがなければ、作成順に1件だけ開始
        ▼
startJob() で status=RUNNING → executeImportInBackground(jobId)（完了は待たない）
        ├─ job.type === 'GEPPO' → executeGeppoImport()
        └─ job.type === 'WBS'   → executeWbsImport()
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

公開メソッドは2つ。

```ts
validateImportData(options: GeppoImportOptions): Promise<GeppoImportValidation>
executeImport(options: GeppoImportOptions): Promise<GeppoImportResult>
```

### 4.1 オプション（GeppoImportOptions）

定義: [`src/domains/geppo-import/geppo-import-result.ts`](../../src/domains/geppo-import/geppo-import-result.ts)

| オプション           | 型                     | 説明                                       |
| -------------------- | ---------------------- | ------------------------------------------ |
| `targetMonth`        | `string`（`YYYY-MM`）  | 対象月。省略時は **全期間**                |
| `targetProjectNames` | `string[]`             | WBS名（=Geppo `PROJECT_ID`）による絞り込み |
| `dryRun`             | `boolean`              | DBを変更しない試験実行                     |
| `updateMode`         | `'merge' \| 'replace'` | 書き込み方式                               |

> **注意:** インポートジョブ経由（`POST /api/import-jobs/[id]/execute`）でGEPPOを実行する場合、`updateMode` は現状 **`'replace'` 固定**で呼び出される（`dryRun` はジョブの `options.dryRun` を反映）。`merge` を使う場合はサービスを直接呼び出す経路が必要。

### 4.2 マッピング規則

| 対象         | MySQL側キー              | 本システム側               | 一致条件                                                         | サービス                                                                                     |
| ------------ | ------------------------ | -------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| ユーザー     | `geppo.MEMBER_ID`        | `users.id` / `users.email` | `id` の完全一致 **または** `email` が `MEMBER_ID` で始まる       | [`UserMappingService`](../../src/infrastructures/geppo-import/user-mapping-service.ts)       |
| プロジェクト | `geppo.PROJECT_ID`       | `wbs.name`                 | 完全一致                                                         | [`ProjectMappingService`](../../src/infrastructures/geppo-import/project-mapping-service.ts) |
| タスク       | (`PROJECT_ID`, `WBS_NO`) | `Task.taskNo`              | プロジェクトで解決したWBSスコープ内で `taskNo === WBS_NO` の一致 | [`TaskMappingService`](../../src/infrastructures/geppo-import/task-mapping-service.ts)       |

- タスクマッピングの複合キーは `buildTaskMapKey(projectId, wbsNo)`（= `"<projectId>::<wbsNo>"`）で構築する。
- ユーザーがマッピングできないレコードは **変換時にスキップ**される（バリデーションでもエラー化される）。

### 4.3 バリデーション（validateImportData）

処理順:

```
1. Geppoデータ取得（targetMonth指定があれば月で絞り込み、なければ全期間）
   → 0件なら isValid=false（エラーメッセージ付き）
2. targetProjectNames 指定があれば PROJECT_ID 完全一致でフィルタ
   → 0件なら isValid=false
3. ユーザーマッピング検証（未マッピングが1件でもあれば errors に追加）
4. プロジェクトマッピング検証（未マッピングは warnings に追加）
5. タスクマッピング検証（未マッピングは warnings に追加）
6. isValid = (errors.length === 0)
7. プロジェクト別統計（recordCount / userCount / mappingStatus）を作成
```

**重要:** ユーザーの未マッピングは `errors`（=`isValid=false`）だが、プロジェクト・タスクの未マッピングは `warnings`（=インポートは継続可能）として扱われる。

返却型 `GeppoImportValidation` は、`userMapping` / `projectMapping` / `taskMapping` それぞれの `totalXxx` / `mappedXxx` / `unmappedXxx` / `mappingRate`（0.0〜1.0）と、`statistics`（`totalGeppoRecords`・`expectedWorkRecords`・`projectBreakdown`）を含む。

### 4.4 実行（executeImport）

```
1. validateImportData() を実行 → isValid=false なら例外スロー（中断）
2. Geppoデータ取得＋targetProjectNamesフィルタ（再取得）
3. convertGeppoToWorkRecords() で WorkRecord[] へ変換
4. dryRun の場合:
     DB変更なし。変換結果と件数（createdCount=全件）を返す
5. updateMode === 'replace' の場合:
     - 対象ユーザーID・対象WBS IDを算出
     - targetMonth指定あり → 月単位（YYYY-MM-01 〜 YYYY-MM-31）で削除
       targetMonth指定なし → 変換結果の最小〜最大日付範囲で削除
     - deleteByUserAndDateRange(userIds, from, to, wbsIds) で対象WBSのみ削除
     - bulkCreate() で新規作成
   updateMode === 'merge' の場合:
     - bulkUpsert() で作成 or 更新（キー: userId, taskId, startDate）
6. 結果（GeppoImportResult）を返す
```

- **replaceの削除範囲は「対象ユーザー × 対象WBS × 日付範囲」に限定**される。別WBSの実績を誤って削除しない設計。
- WorkRecord操作は [`WorkRecordApplicationService`](../../src/applications/work-record/work-record-application-service.ts)（`bulkCreate` / `bulkUpsert` / `deleteByUserAndDateRange`）に委譲する。

### 4.5 日次展開（convertGeppoToWorkRecords）

各 `geppo` レコードについて `DAY01`〜`DAY31` を走査し、**工数 > 0 の日だけ** WorkRecord を生成する。

```
for day in 1..31:
    hoursWorked = geppo["day" + zeroPad(day)]
    if hoursWorked > 0:
        workDate = Date(YYYY, MM-1, day)   // GEPPO_YYYYMM から年月、dayから日
        WorkRecord.createFromGeppo({ userId, taskId, wbsId, date: workDate, hoursWorked })
```

- 日付生成は `createDateFromYearMonthDay(GEPPO_YYYYMM, day)`。`GEPPO_YYYYMM` の先頭4桁=年、5〜6桁目=月（0ベースに補正）。
- `taskId` はタスクマッピングで解決（解決できない場合は `undefined` のまま WorkRecord を生成）。
- 変換中の例外は `errorType='INVALID_DATA'` として `errors[]` に蓄積し、当該日のみスキップして処理を継続する。

### 4.6 結果型（GeppoImportResult）

| フィールド                                       | 説明                                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------------- |
| `totalGeppoRecords`                              | 処理対象のGeppoレコード数                                                       |
| `totalWorkRecords`                               | 生成されたWorkRecord数                                                          |
| `successCount`                                   | 成功件数（`totalWorkRecords - errors.length`）                                  |
| `errorCount`                                     | エラー件数                                                                      |
| `createdCount` / `updatedCount` / `deletedCount` | 作成・更新・削除件数                                                            |
| `errors`                                         | `GeppoImportError[]`（`memberId`・`projectId`・`date`・`errorType`・`message`） |
| `importedRecords`                                | ドライラン時のみの変換プレビュー                                                |

`errorType` の種類: `USER_NOT_FOUND` / `PROJECT_NOT_FOUND` / `TASK_NOT_FOUND` / `INVALID_DATA` / `DB_ERROR`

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
| Geppo月報インポート  | [`src/app/work-records/geppo/page.tsx`](../../src/app/work-records/geppo/page.tsx) | 接続確認・月報データの検索/プレビュー。Server Action（`checkGeppoConnection` / `getGeppoFilterOptions` / `searchGeppoWorkEntries`） |
| WBS詳細              | [`src/features/import-job/components/wbs-import-job-buttons.tsx`](../../src/features/import-job/components/wbs-import-job-buttons.tsx) | 「月報」「WBS」のボタン。WBSはプレビュー（`wbs-import-preview-dialog.tsx`）を確認してから取り込む |
| インポートジョブ管理 | [`src/app/import-jobs/page.tsx`](../../src/app/import-jobs/page.tsx)               | 実行の記録（実行者・モード・件数）の確認と、進捗監視（SSE）                                                                         |

---

## 7. エラーハンドリングと冪等性

| 観点                        | 挙動                                                                      |
| --------------------------- | ------------------------------------------------------------------------- |
| バリデーション失敗（GEPPO） | `executeImport` 内で例外をスロー → ジョブは `FAILED`、エラー詳細を保存    |
| 変換エラー（GEPPO・特定日） | 当該日をスキップし `errors[]` に蓄積、処理は継続                          |
| 検証エラー（WBS）           | DBを一切変更せず中断（部分置換なし）、`SyncLog` に FAILED を記録          |
| 確認していない削除（WBS）   | 同上（5.5）                                                               |
| 確定後のルール違反（WBS）   | 同上（5.9）。理由をジョブに残す                                           |
| トランザクションエラー      | ロールバック。`SyncError(TRANSACTION_ERROR)` に包んで再スロー             |
| 冪等性（GEPPO `replace`）   | 対象ユーザー×対象WBS×日付範囲を削除してから再作成。再実行で同一結果に収束 |
| 冪等性（GEPPO `merge`）     | (`userId`, `taskId`, `startDate`) をキーに upsert                         |
| 冪等性（WBS `diff`）        | taskNo をキーに upsert/revive/soft-delete。再実行で同一結果に収束         |
| ジョブ通知の失敗            | ログ出力のみ。ジョブ処理は継続                                            |

---

## 8. エッジケース一覧

| ケース                                     | 挙動                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| 対象月/期間にGeppoデータが0件              | バリデーションで `isValid=false`（エラーメッセージ返却）                             |
| `targetProjectNames` に対応するデータが0件 | バリデーションで `isValid=false`                                                     |
| ユーザーが未マッピング                     | `errors` に追加され `isValid=false`。変換時は当該レコードをスキップ                  |
| プロジェクト/タスクが未マッピング          | `warnings` に追加（インポートは継続）。タスク未解決のWorkRecordは `taskId=undefined` |
| `DAY01`〜`DAY31` がすべて0                 | WorkRecordは生成されない（工数>0の日のみ展開）                                       |
| `targetMonth` 未指定（全期間）             | 削除範囲は変換結果の最小〜最大日付（`replace`時）                                    |
| Geppoレコードが10,000件超                  | 取得上限10,000件で打ち切られる（1ページ取得のため）                                  |
| バッファ計画を確定したWBSへの洗い替え       | プレビューも実行も受け付けず、理由を返す（Excelにはアクセスしない）                  |
| プレビューの後に、確定・確定の取り消しをした | 何も取り込まずに失敗にする。もう一度プレビューを確認する                             |
| プレビューの後に、バッファ計画が変わった    | 同上（5.9）                                                                          |
| WBSのインポートでExcel側データなし         | プレビューはエラーを表示して閉じる。実行は `SyncError(VALIDATION_ERROR/CONNECTION_ERROR)` |
| WBSのインポートで1行でも検証エラー         | プレビューに行番号と理由を示し、実行できない。実行側でもDBを変更せず中断する         |
| プレビューの後に、削除されるタスクが増えた | 何も取り込まずに失敗にする。もう一度プレビューを確認する（5.5）                      |
| ジョブが `PENDING` 以外で execute 呼び出し | 409 エラー                                                                           |
| APIで `type` が `GEPPO` 以外               | 400 エラー（`WBS` も受け付けない）                                                   |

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
   - validateImportData            - previewImport                  │
   - executeImport                 - replaceAll / syncDiff          │
       │ マッピング検証                  │ 事前検証→トランザクション適用     │
       │ 日次展開・変換                  │ SyncLog・スナップショット         │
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
| `GeppoImportApplicationService` | `src/applications/geppo-import/geppo-import-application-service.ts` | 月報インポートの検証・実行・日次展開      |
| `WbsSyncApplicationService`     | `src/applications/wbs-sync/wbs-sync-application-service.ts`         | WBSのインポート（プレビュー・差分・洗い替え） |
| `buildWbsImportDiff`            | `src/domains/wbs-sync/wbs-import-diff.ts`                               | プレビューと実行で共通の差分計算          |
| `ConfirmedWbsImportService`     | `src/applications/wbs-sync/confirmed-wbs-import-service.ts`         | バッファ計画の確定後の差分インポート      |
| `buildConfirmedWbsImportDiff`   | `src/domains/wbs-sync/confirmed-wbs-import-diff.ts`                     | 確定後の差分計算                          |
| `ConfirmedWbsImportRepository`  | `src/infrastructures/wbs-sync/confirmed-wbs-import-repository.ts`       | 確定後の取り込みを1つのトランザクションで書き込む |
| `ImportJobApplicationService`   | `src/applications/import-job/import-job-application-service.ts`     | インポートジョブの状態遷移・進捗管理      |
| `WorkRecordApplicationService`  | `src/applications/work-record/work-record-application-service.ts`   | 作業記録の一括作成・upsert・範囲削除      |
| `UserMappingService`            | `src/infrastructures/geppo-import/user-mapping-service.ts`          | 要員ID → ユーザーのマッピング             |
| `ProjectMappingService`         | `src/infrastructures/geppo-import/project-mapping-service.ts`       | プロジェクトID → WBSのマッピング          |
| `TaskMappingService`            | `src/infrastructures/geppo-import/task-mapping-service.ts`          | (PROJECT_ID, WBS_NO) → タスクのマッピング |
| `GeppoRepository`               | `src/infrastructures/geppo/geppo-repository.ts`                     | MySQL `geppo` の検索・接続確認            |
| `ExcelWbsRepository`            | `src/infrastructures/wbs-sync/excel-wbs-repository.ts`                  | MySQL `wbs` の取得                        |
| `geppoPrisma`                   | `src/lib/prisma/geppo.ts`                                           | Geppo月報用 Prisma クライアント（MySQL）  |

### DI登録シンボル

定義: [`src/types/symbol.ts`](../../src/types/symbol.ts) / 登録: [`src/lib/inversify.config.ts`](../../src/lib/inversify.config.ts)

`IGeppoImportApplicationService` / `IWbsSyncApplicationService` / `IImportJobApplicationService` / `IWorkRecordApplicationService` / `ProjectMappingService` / `UserMappingService` / `TaskMappingService` / `IGeppoRepository` / `IExcelWbsRepository` / `ISyncLogRepository` / `IConfirmedWbsImportService` / `IConfirmedWbsImportRepository`

---

## 付録: 関連画面一覧

| 画面名               | パス                                  | 関連内容                                   |
| -------------------- | ------------------------------------- | ------------------------------------------ |
| Geppo月報インポート  | `src/app/work-records/geppo/page.tsx` | MySQL接続確認・月報データの検索/プレビュー |
| WBS詳細              | `src/app/wbs/[id]/page.tsx`           | 月報・WBSのインポート、月報の定期実行の設定 |
| インポートジョブ管理 | `src/app/import-jobs/page.tsx`        | 実行の記録と進捗（SSE）の監視              |
