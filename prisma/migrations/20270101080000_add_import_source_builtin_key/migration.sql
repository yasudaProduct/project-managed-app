-- AlterTable
ALTER TABLE "import_sources" ADD COLUMN     "builtinKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "import_sources_builtinKey_key" ON "import_sources"("builtinKey");

-- 月報のデータベース（MySQL）からの取り込みで使う送信元。
-- MEMBER_ID・PROJECT_ID を社内のデータに対応づけるキーの対応表を、この送信元に持つ
INSERT INTO "import_sources" ("name", "description", "builtinKey", "updatedAt")
VALUES ('月報（MySQL）', '月報のデータベースから直接取り込むときに使う送信元です。キーの対応表で、MEMBER_ID と PROJECT_ID を対応づけます。', 'GEPPO_MYSQL', CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO UPDATE SET "builtinKey" = 'GEPPO_MYSQL';
