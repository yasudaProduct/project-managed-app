# 外部からのインポート（標準形式とマッピング） 仕様書

## 1. 概要

スケジュールと作業実績（月報）を、外部システムが出力したファイルから取り込む。取り込み元の外部システムは固定しない。

当システムが対象ごとに **標準形式** を1つ定め、その手前に、利用者が設定する **マッピング**（外部のファイルを標準形式に読み替える設定）を置く。標準形式から先の取り込み（キーの解決・検証・プレビュー・書き込み・記録）は、取り込み元によらず1本である。取り込み元が増えても、増えるのは設定だけで、実装は増えない。

```
入口                      読み替え          共通の取り込み
─────────────────────────────────────────────────────────────────────────
画面（ファイルを選ぶ）  ┐
API（ファイルを送る）   ┼→ マッピング →  標準形式の行 → キーの解決 → 検証 → プレビュー
月報のデータベース      ┘  （月報のDBは                                    ↓
（MySQL。06 仕様書）        専用の変換）              範囲を置き換えて書き込み → ImportJob に記録
```

| 対象 | 取り込み先 | 画面 | API |
|---|---|---|---|
| スケジュール（`SCHEDULE`） | `UserSchedule` | `/schedule/import` | `POST /api/imports/schedule` |
| 作業実績（`WORK_RECORD`） | `WorkRecord` | `/work-records/import` | `POST /api/imports/work-record` |

WBS（タスク）は対象にしない（[06: MySQLインポート](./06-mysql-import.md) 5章のとおり、画面のプレビューからだけ取り込む）。

経緯と検討の内容は [構想](../plans/import-standard-format-and-mapping.md) を参照。

### 用語

| 用語 | 説明 |
|---|---|
| 送信元（`ImportSource`） | データを渡してくる外部システム。マッピング・キーの対応表・API トークンを、送信元ごとに持つ |
| 標準形式 | 当システムが定める、対象ごとの項目の並び（2章） |
| マッピング（`ImportMappingProfile`） | 送信元のファイルを標準形式に読み替える設定。送信元 × 対象ごとに1つ（3章） |
| キーの対応表（`ExternalKeyMapping`） | 送信元のキー（社員コード・案件コード）と、当システムの利用者・WBS の対応（4章） |
| 取り込み範囲 | 取り込みで置き換える範囲。期間 × 人（× 作業実績は WBS）（5章） |
| プレビュー | 取り込む前に、何を登録し、何が消え、何を取り込まないかを示すこと。何も書き込まない |

---

## 2. 標準形式

定義: [`src/domains/external-import/standard-format.ts`](../../src/domains/external-import/standard-format.ts)（マッピング・検証・画面が参照する唯一の定義）

### 2.1 スケジュール

1行が「1人 × 1つの予定」。

| 項目 | キー | 必須 | 型 | 説明 |
|---|---|---|---|---|
| 利用者キー | `userKey` | ✓ | 文字 | 外部システムでの利用者のキー（社員コードなど） |
| 日付 | `date` | ✓ | 日付 | 予定の日 |
| 開始時刻 | `startTime` | | 時刻 | |
| 終了時刻 | `endTime` | | 時刻 | |
| 件名 | `title` | | 文字 | |
| 場所 | `location` | | 文字 | |
| 内容 | `description` | | 文字 | |

### 2.2 作業実績

1行が「1人 × 1日 × 1つの作業」（縦持ち）。1人 × 1か月が1行で、日ごとの列を持つ形（横持ち）のファイルは、外部システムの側で縦持ちにして出力する。

| 項目 | キー | 必須 | 型 | 説明 |
|---|---|---|---|---|
| 利用者キー | `userKey` | ✓ | 文字 | 外部システムでの利用者のキー |
| 日付 | `date` | ✓ | 日付 | 作業した日 |
| プロジェクトキー | `projectKey` | ✓ | 文字 | 外部システムでのプロジェクトのキー。WBS に対応づける |
| タスクキー | `taskKey` | | 文字 | タスクNo。空なら WBS にだけ紐づく |
| 作業時間 | `hours` | ✓ | 時間 | 単位は時間（0以上） |

### 2.3 共通のルール

- ファイルは CSV / TSV（`.csv` `.tsv` `.txt`）。1行目（マッピングで変えられる）が見出し。上限は 10MB
- 標準形式どおりのファイルは、UTF-8・カンマ区切りで、見出しが上の「キー」の名前。日付は `YYYY-MM-DD`、時刻は `HH:mm`、作業時間は時間の数値
- 日付は暦の日付として扱い、タイムゾーンの変換はしない（保存は UTC 0時の暦日）
- 存在しない日付（`2027-02-30` など）や、読めない値は、その行のエラーにする。黙って捨てたり、別の日に読み替えたりしない

---

## 3. マッピング

定義: [`src/domains/external-import/mapping-profile.ts`](../../src/domains/external-import/mapping-profile.ts)、書式: [`value-format.ts`](../../src/domains/external-import/value-format.ts)

### 3.1 設定できること

| 設定 | 内容 |
|---|---|
| 読み取り設定 | 区切り（カンマ・タブ）、文字コード（UTF-8・Shift_JIS）、見出しの行 |
| 項目ごとの対応 | 標準形式の項目に、ファイルの列をつなぐ。または固定値を入れる |
| 書式 | 日付（`2027-01-06` / `2027/01/06` / `20270106` / 日時つき）、時刻（`9:30` / `0930`）、作業時間（時間 / 分） |
| 範囲の対象者 | 「ファイルに載っている人だけ」（既定）か「全員」（5章） |

できることは、列の対応・固定値・書式の3つだけである。計算式、条件分岐、値の置き換え、行の結合や展開は持たない。それらが要るデータは、外部システムの側で整えてから出力する。

必須の項目がそろわないマッピングは保存できない。保存すると、更新者と更新日時を記録する。取り込みを実行したときのマッピングの内容は、ジョブの結果（`result.mapping`）に残る。

### 3.2 設定の画面

「インポート設定」（`/settings/import-sources`）で送信元を登録し、送信元 × 対象ごとに「設定する」からマッピングを作る（`/settings/import-sources/{送信元ID}/{schedule|work-record}`）。

- 見本のファイルを渡すと、区切り・文字コード・書式を推定し、列名から候補をつないだ状態で開く
- 左にファイルの列、右に標準形式の項目が並ぶ。列を項目へドラッグする、列をクリックしてから項目をクリックする、項目の一覧から列を選ぶ、のどれでもつなげる
- 見本の先頭の行を、いまの設定で読み替えた結果を下に示す（サーバーの変換をそのまま使う。取り込みのときと同じ結果になる）

設定を変えられるのは、ログインしている人である。

### 3.3 登録済みの送信元

| 送信元 | 内容 |
|---|---|
| グループウェア（現行のスケジュール出力） | これまでのスケジュールの TSV（Shift_JIS・タブ区切り）を読むマッピングを、マイグレーションで登録してある |
| 月報（MySQL） | 月報のデータベースからの取り込み（06 仕様書）で使う。キーの対応表を持つ。削除できない |

送信元を選ばずに「標準形式どおり」で取り込むこともできる（マッピングとキーの対応表は使わない）。

---

## 4. キーの解決

実装: [`src/applications/external-import/key-resolver.ts`](../../src/applications/external-import/key-resolver.ts)

外部のキーは、次の順で当システムのデータに対応づける。

| キー | 1. 送信元のキーの対応表 | 2. 既定の照合 |
|---|---|---|
| 利用者キー | 利用者キー → 利用者 | ユーザーID と同じ |
| プロジェクトキー | プロジェクトキー → WBS | WBS の名前と同じ |
| タスクキー | （対応表なし） | 対応づいた WBS の中で、タスクNo と同じ |

キーの対応表は、送信元ごとに「キーの対応表」（`/settings/import-sources/{送信元ID}/keys`）で登録する。プレビューに出た対応づかないキーは、その場で「対応づける」から登録でき、次の取り込みからも使われる。「標準形式どおり」の取り込みは、対応表を使わない。

### 対応づかない行の扱い

| 対象 | 対応づかないもの | 扱い |
|---|---|---|
| スケジュール | 利用者 | その行を取り込まず、キーと行数を示す |
| 作業実績 | WBS（プロジェクトキー） | その行を取り込まず、キーと行数を示す（案件外の作業は取り込まない） |
| 作業実績 | 利用者（WBS に対応する行） | **全体を取り込まない**。案件の実績が抜けたまま取り込まれるのを防ぐ |
| 作業実績 | タスク | WBS にだけ紐づけて取り込み、警告として示す |

---

## 5. 取り込み範囲（置き換え）

取り込みは **追記ではなく、範囲の置き換え** である。範囲の中のいまのデータを消し、ファイルの内容を登録する。同じファイルを何度取り込んでも結果は同じになる。範囲の外のデータには触れない。

| 軸 | 決め方 |
|---|---|
| 期間 | 取り込むときに指定する。初期値は、取り込む行の日付の最小〜最大 |
| 人 | マッピングの「範囲の対象者」。「ファイルに載っている人だけ」なら、ファイルに載っていて利用者に対応づいた人。「全員」なら、ファイルに載っていない人も含む |
| WBS（作業実績だけ） | ファイルに載っていて、対応づいた WBS |

- 期間の外の日付の行は取り込まない（件数を示す）
- 作業時間が0の行は登録しないが、その人と WBS は範囲に入る。実績を0に訂正したとき、古い実績が消える
- 作業実績では、WBS に対応しない行にだけ載っている人も、範囲の人に入る。その月に案件の実績がなくなった人の、古い実績を消すためである
- 取り込む行が1つもないときは、範囲だけを消すことはせず、取り込まない

削除と登録は1つのトランザクションで行う（`UserScheduleRepository.replaceInScope` / `WorkRecordRepository.replaceInScope`）。

---

## 6. 取り込みの流れ

実装: [`ExternalImportApplicationService`](../../src/applications/external-import/external-import-application-service.ts)（窓口）、[`ImportUploadProcessor`](../../src/applications/external-import/import-upload-processor.ts)（ファイル → 標準形式 → 計画）、[`ScheduleImportService`](../../src/applications/external-import/schedule-import-service.ts) / [`WorkRecordImportService`](../../src/applications/external-import/work-record-import-service.ts)（対象ごとの計画と書き込み）

### 6.1 画面

```
1. ファイルを選ぶ   送信元を選び、ファイルを渡す。ファイルをサーバーに保管し（ImportUpload）、計画を立てる
2. 内容を確認する   プレビュー。期間を変えると、計画を立て直す。対応づかないキーは、その場で対応づけられる
3. 取り込む         ジョブ（ImportJob）を作る。ジョブは作成順に1件ずつ実行される
```

プレビューに示すもの：登録する件数と先頭の行、置き換えで消える件数、取り込まない行の件数と内訳、読めない値のある行（行番号・項目・値・理由）、対応づかないキー。作業実績では、対象の WBS、タスクが見つからない行、0時間の行も示す。

次のときは、取り込めない（「取り込む」を押せない）。

- 読めない値のある行がある
- 作業実績で、利用者が対応づかない行がある
- 取り込む行がない

### 6.2 プレビューと実行のずれを防ぐ

プレビューは、計画の内容（書き込む内容・置き換える範囲・件数）のダイジェスト（SHA-256）を返す。実行のときに同じ変換をやり直し、ダイジェストが変わっていれば（プレビューの後にマッピング・キーの対応表・当システムのデータが変わった）、何も書き込まずに失敗にする。

### 6.3 受け取ったファイルの保管

| 時点 | 扱い |
|---|---|
| 取り込みが終わった | ファイルの内容を消す。ファイル名・ハッシュ・受け取った日時は残す |
| 「別のファイルを選ぶ」でやめた／読めなかった／API で検証に通らなかった・dryRun | すぐに消す |
| 実行されないまま残った | 7日で消す（次にファイルを受け取ったとき） |

### 6.4 記録と通知

取り込みは `ImportJob`（種別 `SCHEDULE` / `WORK_RECORD`）として記録され、「インポートジョブ管理」（`/import-jobs`）で確認できる。結果（`result`）に、送信元・ファイル名・期間・登録と削除の件数・取り込まなかった行の内訳・実行したときのマッピングを残す。作業実績のジョブは、取り込んだ WBS の名前を対象（`targetProjectIds`）に持ち、[データの鮮度](./10-data-freshness.md) の「月報の取り込み」に出る。

完了・失敗の通知は、画面から実行した人に届く。API からの取り込みは実行者がいないため、通知はない（呼び出し元が、応答とジョブの状態で確認する）。

---

## 7. API

`POST /api/imports/{target}`（`target` は `schedule` か `work-record`）。実装: [`src/app/api/imports/[target]/route.ts`](../../src/app/api/imports/[target]/route.ts)。呼び出し方は [IMPORT_API_DOCS.md](../IMPORT_API_DOCS.md) を参照。

- 認証は、送信元の API トークン（`Authorization: Bearer <トークン>`）。トークンが送信元を示し、その送信元のマッピングとキーの対応表でファイルを読む
- 本文はファイルの内容そのもの。クエリで期間（`from` / `to`。必須）を指定する
- 検証に通れば、人の確認を待たずに取り込む（202 とジョブID）。通らなければ何も書き込まず、理由と内訳を返す（422）
- `dryRun=true` なら、検証の結果だけを返し、何も書き込まない（200）

### API トークン

実装: [`ImportSourceTokenService`](../../src/applications/external-import/import-source-token-service.ts)

- 「インポート設定」の一覧の「API トークン」から、送信元ごとに発行する。発行できるのは、ログインしている人
- トークンは、発行した直後に一度だけ表示する。保存するのは SHA-256 のハッシュだけで、あとから表示することはできない
- 発行し直すと、前のトークンは使えなくなる。無効にすることもできる
- 送信元「月報（MySQL）」には、トークンを発行する操作を出さない。月報のデータベースからの取り込みの実行（`POST /api/import-jobs`）は、認証しないためである（06 仕様書 3.2）

API のうち、トークンを使うのは、このファイルを送る API だけである。このアプリは社内のネットワークでだけ使う前提で、ほかの API は認証しない。ファイルを送る API は、どの送信元のファイルかを呼び出し側が示す必要があり、トークンがその役目を兼ねる。

---

## 8. エッジケース一覧

| ケース | 挙動 |
|---|---|
| ファイルが空／10MB を超える | 受け取らない |
| 文字コード・区切りが、マッピングの読み取り設定と違う | 列が見つからず、「ファイルに次の列がありません」で止まる |
| マッピングでつないだ列が、ファイルにない | 同上（列名を示す） |
| 必須の項目が空／書式に合わない値／存在しない日付 | その行をエラーにし、全体を取り込まない |
| 同じファイルを2回取り込む | 結果は同じ（2回目は、1回目に登録したものを置き換える） |
| 一部の人だけのファイル（対象者が「ファイルに載っている人だけ」） | 載っていない人のデータは残る |
| 期間を、ファイルの日付より広く指定する | 広げた期間の、対象の人（と WBS）のデータも消える |
| プレビューの後に、マッピングやキーの対応表を変えた | 実行のときにダイジェストが合わず、何も書き込まずに失敗する。プレビューからやり直す |
| 取り込み済みのファイルを、もう一度実行しようとする | 「このファイルは取り込み済みです」で止まる |
| 作業実績で、プロジェクトキーが空 | WBS に対応しない行として、取り込まない |
| 作業実績で、すべての行が WBS に対応しない | 取り込む行がないため、取り込めない |
| 送信元に、その対象のマッピングがない（API） | 422 |
| 送信元を削除する | マッピング・キーの対応表・API トークンも消える。取り込み済みのデータと、ジョブの記録は残る |

---

## 付録: 関連クラス一覧

| クラス / 関数 | ファイル | 責務 |
|---|---|---|
| `getStandardFields` | `src/domains/external-import/standard-format.ts` | 標準形式の項目の定義 |
| `MappingProfile` | `src/domains/external-import/mapping-profile.ts` | マッピングの検証と、ファイルの行 → 標準形式の行の読み替え |
| `parseValue` / `detectFormat` | `src/domains/external-import/value-format.ts` | 書式ごとの値の変換と、書式の推定 |
| `ImportScope` | `src/domains/external-import/import-scope.ts` | 取り込み範囲（期間）の判定 |
| `KeyResolver` | `src/applications/external-import/key-resolver.ts` | 利用者・WBS・タスクのキーの解決 |
| `ScheduleImportService` | `src/applications/external-import/schedule-import-service.ts` | スケジュールの取り込みの計画と書き込み |
| `WorkRecordImportService` | `src/applications/external-import/work-record-import-service.ts` | 作業実績の取り込みの計画と書き込み（ファイルと、月報のデータベースの両方が通る） |
| `ImportUploadProcessor` | `src/applications/external-import/import-upload-processor.ts` | 受け取ったファイルの読み替えと、プレビュー・実行 |
| `ExternalImportApplicationService` | `src/applications/external-import/external-import-application-service.ts` | 画面と API の窓口（受け取り・プレビュー・ジョブの作成） |
| `ImportSettingsApplicationService` | `src/applications/external-import/import-settings-application-service.ts` | 送信元とマッピングの設定 |
| `KeyMappingApplicationService` | `src/applications/external-import/key-mapping-application-service.ts` | キーの対応表の設定 |
| `ImportSourceTokenService` | `src/applications/external-import/import-source-token-service.ts` | API トークンの発行・無効化・認証 |
| `CsvTabularFileParser` | `src/infrastructures/external-import/csv-tabular-file-parser.ts` | CSV / TSV の読み取り（文字コード・区切りの推定） |
| 各リポジトリ | `src/infrastructures/external-import/` | 送信元・マッピング・キーの対応表・受け取ったファイルの保存 |
| 画面 | `src/features/external-import/` | 取り込みの手順、マッピングの設定、キーの対応表、API トークン |

### テーブル

`ImportSource`（送信元）／`ImportMappingProfile`（マッピング）／`ExternalKeyMapping`（キーの対応表）／`ImportUpload`（受け取ったファイル）。定義は [`prisma/schema.prisma`](../../prisma/schema.prisma)、関連は [ERD](../ERD.md) を参照。
