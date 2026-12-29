# プロジェクト管理アプリケーション

## ドキュメント一覧

1. [プロジェクト概要](/docs/01-project-overview.md)
2. [画面一覧](/docs/06-screen-list.md)

---

## 開発環境のセットアップ

### 前提
Windowsの場合はWSL上で開発を前提とします。(WSL構築の手順は省略)

#### 必要環境
- Node.js: v22.x
- npm: （Node.jsに同梱）
- Docker: 最新安定版（Compose対応必須）

### 1. 依存関係のインストール

```bash
npm install
```

---

### 2. 環境変数の設定

`.env`ファイルを作成し、必要な環境変数を設定してください。
```bash
TZ = 'Asia/Tokyo'

DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres
GEPPO_DATABASE_URL=mysql://test_user:test_password@localhost:3307/project_managed_test

NEXT_PUBLIC_BASE_URL=http:localhost:3000

# バッファ計画の確定を使えるようにする（true のときだけ有効。機能がそろうまで本番では設定しない）
BUFFER_CONFIRMATION_ENABLED=

# Push Notification VAPID Keys
CRON_SECRET=
NEXT_PUBLIC_VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=
```

#### 2.1 プッシュ通知 VAPID キーの生成

Web Push の署名に使用するVAPIDキーは以下で生成します。<br>
出力された `NEXT_PUBLIC_VAPID_PUBLIC_KEY` `VAPID_PRIVATE_KEY` `CRON_SECRET` `VAPID_SUBJECT`を <br>
`.env`に追記して下さい。

```
# 鍵の生成
node script/generate-vapid-keys.js
```

---

### 3. データベース
開発時のDBサーバーはdockerにて構築して下さい。 <br>

#### 3.1 docker セットアップ

```bash
# イメージビルド
docker compose up --build

# postgres立ち上げ
docker compose up db -d
```

#### 3.2 Prismaセットアップ

```bash
# マイグレーション実行
npx prisma migrate dev

# Prismaクライアント生成
npx prisma generate

# シードデータ投入
npx prisma db seed
```

#### mysql構築(WBS・GEPPOデータベース)
mysqlへは読み取りしか行なっていない(※)ため、本番へ接続した状態で開発は可能ですが、テストデータを使用したい場合などは <br>
[docker/mysql/README.md](docker/mysql/README.md)を参考に構築して下さい。
※リードオンリーの制御は行なっていません。

### 4.開発

```bash
# 開発サーバー起動
npm run dev
```

## Tips

### 拡張機能インストール
extensions.jsonに記載されてある拡張機能のインストールを推奨します。<br>
コマンドパレットでExtensions: Add to Recommended Extensionsを選択すると表示されます。

### Prisma

テーブル定義を変更した場合
```bash
# 新しいマイグレーション作成
npx prisma migrate dev --name <migration_name>

# マイグレーションを適応
npx prisma migrate dev
```

```bash
# データベースをリセット
npx prisma migrate reset
```

## テスト

### テスト戦略

```bash
...未検討
```

---

## Cron コンテナの使い方

アプリとは別に、定期実行（通知チェック/クリーンアップ/インポート実行 など）を行う cron 専用コンテナを用意しています。

### ビルド

```bash
docker build -f docker/cron/dockerfile-cron -t project-managed-cron:latest .
```

### docker compose での起動（cron）

```bash
# cron コンテナのみビルド/起動
docker compose build notification-cron
docker compose up -d notification-cron

# ログ確認
docker compose logs -f notification-cron
```

compose による `notification-cron` では、以下の環境変数が設定されています（compose.yml参照）。必要に応じて `.env` で上書きしてください。

- `API_BASE_URL=http://localhost:3000`（`app` と同じく host ネットワークで動くため localhost の API を呼ぶ）
- `CRON_SECRET`（`.env` から取り込み。アプリ側と同じ値にする）

cron のジョブはコンテナの環境変数を直接引き継がないため、`run-cron.sh` が起動時に環境変数を `/etc/cron.env` へ書き出し、crontab の `BASH_ENV` で bash スクリプトに読み込ませています。環境変数を変更した場合はコンテナを再作成してください（`docker compose up -d notification-cron`）。

### 定期インポート

定期インポートで取り込むのは月報（実績）だけです。設定は画面で行います（cron の設定変更やコンテナの再作成は不要です）。WBS（タスク）の正はシステムのため、ExcelのWBSは定期では取り込みません。必要なときに、WBS画面でプレビューを確認してから取り込みます。

- **WBSごとの設定**: WBS画面の「設定」タブ →「月報の定期インポート」
  - 定期実行の有無、頻度（毎日 3:00 / 毎日 9時・12時・17時 / 毎時。いずれも JST）。そのWBSの実績を前月分・当月分取り込む
- **全体の設定と一覧**: システム設定（`/settings/system`）→「定期インポート」
  - 全体の一時停止スイッチ（停止中に来た予定はスキップされる）と、全WBSの設定一覧

cron コンテナは毎分 `run-import-scheduler.sh` で `POST /api/cron/import-schedules` を呼ぶだけです。期限が来た予定のジョブ登録と、実行待ちジョブの開始はアプリ側で行います。インポートジョブは作成順に1件ずつ実行されます（詳細は [IMPORT_API_DOCS.md](./docs/IMPORT_API_DOCS.md)）。

ログは `logs/cron/import-scheduler.log`（コンテナ内 `/var/log/cron`）に、ジョブを登録したときとエラー時のみ出力されます。各ジョブの結果は画面の「インポートジョブ管理」（`/import-jobs`）で確認できます。

Jenkins や curl など cron 以外から月報のインポートを実行する場合は、インポートジョブ API を直接呼び出してください（[IMPORT_API_DOCS.md](./docs/IMPORT_API_DOCS.md)）。


### テストの種類と実行方法

#### 1. ユニットテスト

```bash
# ユニットテストを実行
npm run test

# ウォッチモードで実行
npm run test:watch

# カバレッジ付きで実行
npm run test:coverage
```

#### 2. 統合テスト（Jest）

```bash
# 統合テストを実行
npm run test:integration

# ウォッチモードで実行
npm run test:integration:watch
```