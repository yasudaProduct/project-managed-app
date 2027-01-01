import Link from "next/link";
import { getImportSourceOptions } from "@/features/external-import/actions/external-import-actions";
import { ImportWizard } from "@/features/external-import/components/import-wizard";

// 送信元の一覧は設定で変わるため、ビルド時に固定しない
export const dynamic = "force-dynamic";

export default async function ScheduleImportPage() {
  const sources = await getImportSourceOptions("SCHEDULE");

  return (
    <div className="container mx-auto p-4">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold">スケジュールのインポート</h1>
        <Link href="/schedule" className="text-sm text-muted-foreground underline">
          スケジュールに戻る
        </Link>
      </div>
      <ImportWizard target="SCHEDULE" sources={sources} resultHref="/schedule" resultLabel="スケジュールを見る" />
    </div>
  );
}
