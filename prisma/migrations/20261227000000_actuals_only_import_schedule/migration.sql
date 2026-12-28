-- 定期インポートを月報（Geppo）だけにする（docs/plans/excel-wbs-import-as-input-aid.md 6章）
-- タスク（WBS）の正はシステムなので、Excel の WBS は定期では取り込まない。

-- 「実績も取り込む」が有効な設定は、月報の定期インポートとしてそのまま残す。
-- 無効な設定は WBS の同期だけをしていたので、定期インポートを無効にする。
-- includeActuals の列を消すと区別できなくなるため、列を消す前に書き換える。
UPDATE "wbs_import_schedules" SET "isEnabled" = false, "nextRunAt" = NULL WHERE "includeActuals" = false AND "isEnabled" = true;

-- AlterTable
ALTER TABLE "wbs_import_schedules" DROP COLUMN "includeActuals",
DROP COLUMN "syncMode";
