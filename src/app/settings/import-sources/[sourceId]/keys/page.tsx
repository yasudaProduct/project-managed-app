export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound } from "next/navigation";
import { getKeyMappings } from "@/features/external-import/actions/key-mapping-actions";
import { KeyMappingList } from "@/features/external-import/components/key-mapping-list";
import { IMPORT_SETTINGS_PATH } from "@/features/external-import/utils/target-slug";

export default async function KeyMappingsPage({ params }: { params: Promise<{ sourceId: string }> }) {
  const { sourceId } = await params;
  if (!/^\d+$/.test(sourceId)) notFound();

  const page = await getKeyMappings(Number(sourceId));
  if (!page) notFound();

  return (
    <div className="container mx-auto max-w-4xl p-6">
      <div className="mb-6">
        <Link href={IMPORT_SETTINGS_PATH} className="text-sm text-muted-foreground underline">
          インポート設定
        </Link>
        <h1 className="mt-1 text-2xl font-bold">{page.source.name} ／ キーの対応表</h1>
        <p className="mt-2 text-gray-500">
          この送信元のデータに出てくるキーを、当システムのデータに対応づけます。ここにないキーは、利用者キーは同じユーザーIDの利用者に、プロジェクトキーは同じ名前の WBS に対応づけます。
        </p>
      </div>
      <KeyMappingList sourceId={page.source.id} mappings={page.mappings} />
    </div>
  );
}
