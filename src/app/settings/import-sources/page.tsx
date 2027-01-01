export const dynamic = "force-dynamic";

import { getImportSources } from "@/features/external-import/actions/import-settings-actions";
import { ImportSourceList } from "@/features/external-import/components/import-source-list";

export default async function ImportSourcesPage() {
  const sources = await getImportSources();

  return (
    <div className="container mx-auto max-w-6xl p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">インポート設定</h1>
        <p className="mt-2 text-gray-500">
          外部のシステムから受け取るファイルを、当システムの形式に読み替える設定（マッピング）を、送信元ごとに管理します。
        </p>
      </div>
      <ImportSourceList sources={sources} />
    </div>
  );
}
