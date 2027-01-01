# インポートAPI ドキュメント

## 概要

外部からデータを取り込むAPIです。2つあります。

| API | 内容 |
|---|---|
| **ファイルを送って取り込む**（`POST /api/imports/{target}`） | 外部システムが出力したファイル（CSV / TSV）を送り、スケジュールか作業実績を取り込む。取り込み元の外部システムを問わない（[仕様](./specs/16-external-import.md)） |
| **月報のデータベースから取り込む**（`POST /api/import-jobs`） | Geppo月報システム（MySQL）から、当システムが読みに行って取り込む（[仕様](./specs/06-mysql-import.md)） |

どちらも **インポートジョブ** として実行され、状態と結果を同じAPI（`GET /api/import-jobs/{id}`）で確認できます。

**WBS（タスク）は、このAPIでは取り込めません。** タスクの正はシステムで、ExcelのWBSは初回作成などの入力補助です。タスクの変更や削除を確認してから取り込めるよう、WBS画面のプレビューからだけ実行できます。`type: "WBS"` を指定すると `400` を返します。

- 呼び出し元を問いません。Jenkins・curl・外部システムのバッチのいずれからでも、同じAPIでインポートを実行できます。定期インポートの設定には依存しません。
- **ジョブを作成するとインポートが実行されます。** 作成したジョブは実行待ち（`PENDING`）になり、実行中のジョブがなければ直ちに開始されます。
- **ジョブは作成順に1件ずつ実行されます（並行実行はしません）。** 実行中のジョブが終わると、次の実行待ちジョブが自動で開始されます。
  - WBSの洗い替え（画面から実行）と実績取込を同時に行う、同じ対象を二重に取り込む、といった並行実行ではデータが壊れるためです。
- 30分以上 `RUNNING` のままのジョブ（アプリの再起動などで処理が中断されたもの）は、タイムアウトとして `FAILED` になります。

### ジョブの状態

| 状態 | 説明 |
|---|---|
| `PENDING` | 実行待ち |
| `RUNNING` | 実行中（同時に1件まで） |
| `COMPLETED` | 完了 |
| `FAILED` | 失敗（`errorDetails` に原因） |
| `CANCELLED` | キャンセル（`PENDING` / `RUNNING` から） |

### 認証

データを取り込むAPIは、**送信元の API トークン** で認証します。

```
Authorization: Bearer <API トークン>
```

| API | 必要なトークン |
|---|---|
| `POST /api/imports/{target}` | ファイルを送る送信元のトークン。トークンが送信元を示し、その送信元のマッピングとキーの対応表でファイルを読む |
| `POST /api/import-jobs` | 送信元「月報（MySQL）」のトークン |
| `POST /api/cron/import-schedules` | `CRON_SECRET`（環境変数） |

トークンがない・誤っているときは `401` を返します。

**トークンの発行:** 画面の「インポート設定」（`/settings/import-sources`）で、送信元の行の「API トークン」→「管理」→「発行する」。

- トークンは、発行した直後に一度だけ表示されます。あとから表示することはできません（サーバーにはハッシュだけを保存します）
- 呼び出す側では、トークンをスクリプトに直接書かず、環境変数や、秘密情報の保管の仕組み（Jenkins の Credentials など）に入れてください
- 発行し直すと、前のトークンは使えなくなります。漏れた疑いがあるときは、発行し直すか、無効にしてください
- トークンを持つ人は、その送信元としてデータを置き換えられます

> **`POST /api/import-jobs` は、以前は認証がありませんでした。** 既存の呼び出し（Jenkins・cron・curl）は、送信元「月報（MySQL）」のトークンを発行し、`Authorization` ヘッダーを付けるまで `401` になります。

ジョブの状態の取得・一覧・キャンセルなど、上の表にないAPI（`GET /api/import-jobs` など）は認証なしです。アプリをネットワークで保護してください。

### レスポンス形式

成功: `{ "success": true, "data": ..., "message"?: string, "timestamp": string }`
失敗: `{ "success": false, "error": string, "errors"?: ..., "timestamp": string }`

日時はすべて ISO 8601（UTC）です。

## エンドポイント一覧

| メソッド | パス | 説明 |
|---|---|---|
| POST | `/api/imports/{target}` | ファイルを送って取り込む（`target` は `schedule` か `work-record`。送信元のトークン必須） |
| POST | `/api/import-jobs` | 月報のデータベースから取り込むジョブを作成する（＝インポートを実行する。「月報（MySQL）」のトークン必須） |
| GET | `/api/import-jobs/{id}` | ジョブの状態・結果を取得する |
| GET | `/api/import-jobs` | ジョブ一覧を取得する（`?status=PENDING` / `?status=RUNNING` / `?userId=`） |
| POST | `/api/import-jobs/{id}/execute` | 実行待ちのジョブを今すぐ開始する（通常は不要） |
| POST | `/api/import-jobs/{id}/cancel` | ジョブをキャンセルする |
| DELETE | `/api/import-jobs/{id}` | 実行中でないジョブを削除扱い（未完了ならキャンセル）にする |
| GET | `/api/import-jobs/{id}/stream` | 進捗を Server-Sent Events で受け取る |
| POST | `/api/cron/import-schedules` | 定期インポートを起動する（cron から毎分呼ぶ。`CRON_SECRET` 必須） |

## ファイルを送って取り込む

**POST** `/api/imports/{target}`

| `target` | 取り込むもの |
|---|---|
| `schedule` | スケジュール |
| `work-record` | 作業実績（月報）。1行が「1人 × 1日 × 1つの作業」のファイル |

事前に、画面の「インポート設定」で次を済ませておきます。

1. 送信元を登録し、その対象のマッピング（ファイルの列と、当システムの項目の対応）を設定する
2. 必要なら、キーの対応表（外部の社員コード・案件コードと、当システムの利用者・WBS の対応）を登録する
3. API トークンを発行する

### リクエスト

| 場所 | 名前 | 必須 | 説明 |
|---|---|---|---|
| ヘッダー | `Authorization` | ✓ | `Bearer <送信元の API トークン>` |
| クエリ | `from` | ✓ | 取り込み範囲の期間の開始日（`YYYY-MM-DD`） |
| クエリ | `to` | ✓ | 取り込み範囲の期間の終了日（`YYYY-MM-DD`） |
| クエリ | `dryRun` | | `true` なら、検証の結果だけを返し、何も書き込まない |
| クエリ | `fileName` | | 記録に残すファイル名（省略時は `upload.csv`） |
| 本文 | | ✓ | ファイルの内容そのもの（CSV / TSV。10MB まで）。文字コードと区切りは、送信元のマッピングの設定で読む |

**取り込みは、追記ではなく範囲の置き換えです。** `from`〜`to` の期間の、対象の人（作業実績は、ファイルに載っている WBS も）のいまのデータを消し、ファイルの内容を登録します。同じファイルを何度送っても、結果は同じです。期間の外の日付の行は取り込みません。対象の人は、マッピングの「範囲の対象者」で決まります（既定は、ファイルに載っている人だけ）。

### レスポンス

| ステータス | 説明 |
|---|---|
| `202` | 検証に通り、取り込みを受け付けた。`data.jobId` のジョブで実行される（完了は待たない） |
| `200` | `dryRun=true` で、検証に通った。何も書き込んでいない |
| `400` | `from` / `to` / `dryRun` の指定が正しくない |
| `401` | トークンがない・誤っている |
| `404` | `target` が `schedule` でも `work-record` でもない |
| `413` | ファイルが 10MB を超える |
| `422` | 検証に通らなかった。**何も書き込んでいない。** `error` に理由、`errors` に内訳 |

`202` の例（作業実績）:

```json
{
  "success": true,
  "data": {
    "jobId": "cmycpngho000a7dx9ylsgjvcx",
    "status": "PENDING",
    "summary": {
      "period": { "from": "2027-01-01", "to": "2027-01-31" },
      "totalRows": 6,
      "importCount": 4,
      "deleteCount": 0,
      "outOfPeriodCount": 0,
      "unmatchedUsers": [],
      "errorCount": 0,
      "errors": [],
      "targetWbsNames": ["新規機能開発A", "基幹刷新2027"],
      "unmatchedProjects": [{ "key": "社内業務", "rowCount": 1 }],
      "unmatchedTasks": [{ "key": "新規機能開発A / NO-TASK", "rowCount": 1 }],
      "zeroHourRowCount": 1
    }
  },
  "message": "取り込みを受け付けました。結果は GET /api/import-jobs/{jobId} で確認できます",
  "timestamp": "2027-01-01T08:08:08.510Z"
}
```

| `summary` の項目 | 説明 |
|---|---|
| `importCount` / `deleteCount` | 登録する件数／置き換えで消える、いまの件数 |
| `outOfPeriodCount` | 期間の外のため、取り込まない行数 |
| `unmatchedUsers` | 利用者に対応づかないキーと行数。スケジュールでは、その行を取り込まない。**作業実績では、1件でもあれば全体を取り込まない（`422`）** |
| `errorCount` / `errors` | 読めない値のある行数と、その内容（行番号・項目・値・理由）。1件でもあれば全体を取り込まない（`422`） |
| `targetWbsNames` | 作業実績だけ。置き換えの対象の WBS |
| `unmatchedProjects` | 作業実績だけ。WBS に対応しないため取り込まない、プロジェクトキーと行数（案件外の作業など） |
| `unmatchedTasks` | 作業実績だけ。タスクが見つからず、WBS にだけ紐づけた行（`WBS名 / タスクキー`） |
| `zeroHourRowCount` | 作業実績だけ。作業時間が0の行数（登録しないが、置き換えの対象には入る） |

`422` の例:

```json
{
  "success": false,
  "error": "利用者が対応づかない行があります（X-999）。キーの対応表で、当システムの利用者に対応づけてください",
  "errors": { "unmatchedUsers": [{ "key": "X-999", "rowCount": 1 }], "errorCount": 0, "errors": [] },
  "timestamp": "2027-01-01T08:08:07.000Z"
}
```

検証に通らなかった送信は、ジョブとして記録されません（インポートジョブ管理の画面には出ません）。呼び出し元で、応答のステータスを確認してください。

## 月報のデータベースから取り込む（ジョブの作成）

**POST** `/api/import-jobs`（ヘッダー `Authorization: Bearer <送信元「月報（MySQL）」の API トークン>`）

### リクエストボディ

| フィールド | 型 | 必須 | 説明 |
|---|---|---|---|
| `type` | `"GEPPO"` | ✓ | 実績（Geppo）取込 |
| `wbsId` | number | | 指定すると、完了通知がそのWBSの担当者に届く |
| `targetMonth` | string | | 対象月（`YYYY-MM`）。省略時は全期間 |
| `targetProjectIds` | string[] | | 対象の WBS（当システムの WBS の名前）。省略時は、月報に載っていて WBS に対応するすべて |
| `options` | object | | `{ "dryRun": true }` で保存せずに検証のみ |

対象月の、月報に載っている人と WBS の実績を置き換えます。WBS に対応しない行（案件外の作業）は取り込みません。利用者に対応づかない `MEMBER_ID` があると、全体を取り込まずに失敗します（送信元「月報（MySQL）」のキーの対応表に登録してください）。

### レスポンス

`201 Created`（ジョブを作成した時点で返ります。完了は待ちません）

```json
{
  "success": true,
  "data": {
    "id": "cmvmqszxr000s7dgcblgfhe3z",
    "type": "GEPPO",
    "status": "PENDING",
    "createdAt": "2026-10-24T18:39:01.000Z"
  },
  "timestamp": "2026-10-24T18:39:01.010Z"
}
```

`400 Bad Request`（入力不正。例: `type` が `GEPPO` でない、`targetMonth` が `YYYY-MM` でない）

```json
{
  "success": false,
  "error": "リクエストが不正です",
  "errors": { "type": ["type は GEPPO を指定してください（WBSは画面からインポートします）"] },
  "timestamp": "2026-10-24T18:39:01.010Z"
}
```

## ジョブの状態・結果の取得

**GET** `/api/import-jobs/{id}`

画面から実行したWBSのジョブも取得できます。次は、差分インポートの結果の例です（`changedCount` は値が変わったタスクの件数）。

```json
{
  "success": true,
  "data": {
    "id": "cmvmqszxr000s7dgcblgfhe3z",
    "type": "WBS",
    "status": "COMPLETED",
    "progress": 0,
    "totalRecords": 0,
    "processedRecords": 0,
    "successCount": 0,
    "errorCount": 0,
    "createdAt": "2026-10-24T18:39:01.000Z",
    "startedAt": "2026-10-24T18:39:01.100Z",
    "completedAt": "2026-10-24T18:39:02.000Z",
    "wbsId": 1,
    "errorDetails": null,
    "result": { "recordCount": 21, "addedCount": 1, "changedCount": 4, "unchangedCount": 16, "deletedCount": 0 }
  },
  "timestamp": "2026-10-24T18:39:05.000Z"
}
```

`status` が `COMPLETED` / `FAILED` / `CANCELLED` になれば終了です。`404` はジョブが存在しない場合です。

## 実行待ちのジョブを今すぐ開始

**POST** `/api/import-jobs/{id}/execute`

ジョブは作成時に自動で開始・順番待ちされるため、通常は呼ぶ必要はありません。

| ステータス | 説明 |
|---|---|
| `200` | 開始した（`{ "started": true, "queued": false }`） |
| `202` | 他のジョブが実行中のため実行待ちのまま。完了後に順番に開始される（`{ "started": false, "queued": true }`） |
| `404` | ジョブが存在しない |
| `409` | 実行待ちのジョブではない（既に開始・終了・キャンセル済み） |

## 定期インポートの起動

**POST** `/api/cron/import-schedules`（ヘッダー `Authorization: Bearer <CRON_SECRET>`）

WBS画面の「設定」タブで設定した月報の定期インポートのうち、期限が来たものをジョブとして登録し、実行待ちのジョブを開始します。cron コンテナ（`docker/cron/run-import-scheduler.sh`）が毎分呼び出します。

```json
{ "success": true, "data": { "isSkipped": false, "createdJobIds": ["cmv..."] }, "timestamp": "..." }
```

`isSkipped: true` は、システム設定で定期インポートが停止中のためジョブを作成しなかったことを表します。

## 使用例

### curl

```bash
BASE_URL=http://localhost:3000

# トークンは環境変数から読む（スクリプトに直接書かない）
#   IMPORT_TOKEN … ファイルを送る送信元のトークン
#   GEPPO_TOKEN  … 送信元「月報（MySQL）」のトークン

# 勤怠システムが出力した 2027-01 の作業実績のファイルを、検証だけする
curl -s -X POST -H "Authorization: Bearer $IMPORT_TOKEN" --data-binary @work-202701.csv \
  "$BASE_URL/api/imports/work-record?from=2027-01-01&to=2027-01-31&dryRun=true"

# 同じファイルを取り込む
curl -s -X POST -H "Authorization: Bearer $IMPORT_TOKEN" --data-binary @work-202701.csv \
  "$BASE_URL/api/imports/work-record?from=2027-01-01&to=2027-01-31&fileName=work-202701.csv"

# スケジュールのファイルを取り込む
curl -s -X POST -H "Authorization: Bearer $IMPORT_TOKEN" --data-binary @schedule.tsv \
  "$BASE_URL/api/imports/schedule?from=2027-01-01&to=2027-01-31"

# 月報のデータベースから、WBS「新規機能開発A」の 2026-09 の実績を取り込む
curl -s -X POST -H "Authorization: Bearer $GEPPO_TOKEN" -H 'Content-Type: application/json' \
  -d '{"type":"GEPPO","wbsId":1,"targetMonth":"2026-09","targetProjectIds":["新規機能開発A"]}' \
  "$BASE_URL/api/import-jobs"

# 月報のデータベースから、全プロジェクトの 2026-09 の実績を取り込む
curl -s -X POST -H "Authorization: Bearer $GEPPO_TOKEN" -H 'Content-Type: application/json' \
  -d '{"type":"GEPPO","targetMonth":"2026-09"}' \
  "$BASE_URL/api/import-jobs"

# 状態を確認する
curl -s "$BASE_URL/api/import-jobs/<ジョブID>"
```

### 完了まで待つ（シェルスクリプト）

```bash
#!/bin/bash
set -e
BASE_URL="${BASE_URL:-http://localhost:3000}"

# GEPPO_TOKEN は環境変数から読む
job_id=$(curl -sf -X POST -H "Authorization: Bearer $GEPPO_TOKEN" -H 'Content-Type: application/json' \
  -d '{"type":"GEPPO","targetMonth":"2026-09"}' "$BASE_URL/api/import-jobs" \
  | grep -o '"id":"[^"]*"' | head -n 1 | cut -d '"' -f4)

for _ in $(seq 1 60); do
  status=$(curl -sf "$BASE_URL/api/import-jobs/$job_id" \
    | grep -o '"status":"[^"]*"' | head -n 1 | cut -d '"' -f4)
  case "$status" in
    COMPLETED) echo "completed"; exit 0 ;;
    FAILED|CANCELLED) echo "finished with $status"; exit 1 ;;
  esac
  sleep 30
done
echo "timeout"; exit 2
```

### Jenkins（Declarative Pipeline）

```groovy
pipeline {
  agent any
  environment {
    BASE_URL = 'http://app.example.local:3000'
    // 送信元「月報（MySQL）」の API トークン。Jenkins の Credentials（Secret text）に登録しておく
    GEPPO_TOKEN = credentials('pm-geppo-import-token')
  }
  stages {
    stage('Import') {
      steps {
        script {
          def created = readJSON text: httpRequest(
            httpMode: 'POST',
            url: "${BASE_URL}/api/import-jobs",
            contentType: 'APPLICATION_JSON',
            customHeaders: [[name: 'Authorization', value: "Bearer ${GEPPO_TOKEN}", maskValue: true]],
            requestBody: '{"type":"GEPPO","targetMonth":"2026-09"}',
            validResponseCodes: '201'
          ).content
          def jobId = created.data.id

          timeout(time: 30, unit: 'MINUTES') {
            waitUntil(initialRecurrencePeriod: 15000) {
              def job = readJSON text: httpRequest(url: "${BASE_URL}/api/import-jobs/${jobId}").content
              if (job.data.status in ['FAILED', 'CANCELLED']) {
                error("Import job ${jobId} finished with ${job.data.status}")
              }
              return job.data.status == 'COMPLETED'
            }
          }
        }
      }
    }
  }
}
```
