-- CreateEnum
CREATE TYPE "ImportTarget" AS ENUM ('SCHEDULE', 'WORK_RECORD');

-- AlterEnum
ALTER TYPE "ImportJobType" ADD VALUE 'SCHEDULE';

-- CreateTable
CREATE TABLE "import_sources" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "import_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_mapping_profiles" (
    "id" SERIAL NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "target" "ImportTarget" NOT NULL,
    "definition" JSONB NOT NULL,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "import_mapping_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_uploads" (
    "id" TEXT NOT NULL,
    "target" "ImportTarget" NOT NULL,
    "sourceId" INTEGER,
    "fileName" TEXT NOT NULL,
    "content" BYTEA,
    "contentHash" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMPTZ,

    CONSTRAINT "import_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "import_sources_name_key" ON "import_sources"("name");

-- CreateIndex
CREATE UNIQUE INDEX "import_mapping_profiles_sourceId_target_key" ON "import_mapping_profiles"("sourceId", "target");

-- CreateIndex
CREATE INDEX "import_uploads_createdAt_idx" ON "import_uploads"("createdAt");

-- AddForeignKey
ALTER TABLE "import_mapping_profiles" ADD CONSTRAINT "import_mapping_profiles_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "import_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_uploads" ADD CONSTRAINT "import_uploads_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "import_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- これまで固定だったスケジュールのTSV（タブ区切り・Shift_JIS）を、送信元とマッピングとして登録する。
-- 以後は、この設定を画面から変えられる
INSERT INTO "import_sources" ("name", "description", "updatedAt")
VALUES ('グループウェア（現行のスケジュール出力）', 'これまで取り込んでいたスケジュールのTSV（タブ区切り・Shift_JIS）', CURRENT_TIMESTAMP);

INSERT INTO "import_mapping_profiles" ("sourceId", "target", "definition", "updatedAt")
SELECT "id", 'SCHEDULE'::"ImportTarget",
  '{
    "readOptions": { "delimiter": "tab", "encoding": "sjis", "headerRow": 1 },
    "scopeUsers": "IN_FILE",
    "columns": {
      "userKey": { "kind": "column", "column": "個人ｺｰﾄﾞ" },
      "date": { "kind": "column", "column": "年月日", "format": "ymd_slash_dt" },
      "startTime": { "kind": "column", "column": "開始時間", "format": "hm_colon" },
      "endTime": { "kind": "column", "column": "終了時間", "format": "hm_colon" },
      "title": { "kind": "column", "column": "ﾀｲﾄﾙ" },
      "location": { "kind": "column", "column": "場所" },
      "description": { "kind": "column", "column": "内容" }
    }
  }'::jsonb,
  CURRENT_TIMESTAMP
FROM "import_sources"
WHERE "name" = 'グループウェア（現行のスケジュール出力）';
