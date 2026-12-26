-- 旧バッファの撤去（docs/plans/buffer-implementation-roadmap.md 段階3）
-- バッファは BAC に含めず、新しいバッファ計画（docs/specs/15-buffer.md）で扱う。

-- 「BACに含めない（EXCLUDE）」は廃止し、既定の「WBS平均単価」に読み替える
-- （バッファは常に BAC に含めないため、EXCLUDE を選んでいた意図はそのまま満たされる）。
-- 型を作り直す前に書き換えないと、EXCLUDE の行で型の変換が失敗する。
UPDATE "project_settings" SET "evmBufferCostMethod" = 'AVERAGE_RATE' WHERE "evmBufferCostMethod" = 'EXCLUDE';

-- AlterEnum
BEGIN;
CREATE TYPE "EvmBufferCostMethod_new" AS ENUM ('AVERAGE_RATE', 'DEFAULT_RATE');
ALTER TABLE "project_settings" ALTER COLUMN "evmBufferCostMethod" DROP DEFAULT;
ALTER TABLE "project_settings" ALTER COLUMN "evmBufferCostMethod" TYPE "EvmBufferCostMethod_new" USING ("evmBufferCostMethod"::text::"EvmBufferCostMethod_new");
ALTER TYPE "EvmBufferCostMethod" RENAME TO "EvmBufferCostMethod_old";
ALTER TYPE "EvmBufferCostMethod_new" RENAME TO "EvmBufferCostMethod";
DROP TYPE "EvmBufferCostMethod_old";
ALTER TABLE "project_settings" ALTER COLUMN "evmBufferCostMethod" SET DEFAULT 'AVERAGE_RATE';
COMMIT;

-- DropForeignKey
ALTER TABLE "wbs_buffer" DROP CONSTRAINT "wbs_buffer_wbsId_fkey";

-- DropTable（本番にデータはない。開発用のシードでだけ作られていた）
DROP TABLE "wbs_buffer";

-- DropEnum
DROP TYPE "BufferType";
