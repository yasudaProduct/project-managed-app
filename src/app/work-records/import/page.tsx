import Link from "next/link";
import { getImportSourceOptions } from "@/features/external-import/actions/external-import-actions";
import { ImportWizard } from "@/features/external-import/components/import-wizard";

// 送信元の一覧は設定で変わるため、ビルド時に固定しない
export const dynamic = "force-dynamic";

export default async function WorkRecordImportPage() {
  const sources = await getImportSourceOptions("WORK_RECORD");

  return (
    <div className="container mx-auto p-4">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold">作業実績のインポート</h1>
        <Link href="/work-records" className="text-sm text-muted-foreground underline">
          作業実績に戻る
        </Link>
      </div>
      <p className="mb-6 text-sm text-muted-foreground">
        外部システムから出力した作業実績（月報）のファイルを取り込みます。1行が「1人 × 1日 × 1つの作業」のファイルに対応しています。
      </p>
      <ImportWizard target="WORK_RECORD" sources={sources} resultHref="/work-records" resultLabel="作業実績を見る" />
    </div>
  );
}
