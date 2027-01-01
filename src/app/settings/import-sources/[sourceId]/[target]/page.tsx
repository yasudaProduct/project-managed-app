export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound } from "next/navigation";
import { getMappingEditor } from "@/features/external-import/actions/import-settings-actions";
import { MappingEditor } from "@/features/external-import/components/mapping-editor";
import { IMPORT_SETTINGS_PATH, targetFromSlug } from "@/features/external-import/utils/target-slug";
import { IMPORT_TARGET_LABELS } from "@/types/external-import";

export default async function MappingEditorPage({ params }: { params: Promise<{ sourceId: string; target: string }> }) {
  const { sourceId, target: targetSlug } = await params;
  const target = targetFromSlug(targetSlug);
  if (!target || !/^\d+$/.test(sourceId)) notFound();

  const editor = await getMappingEditor(Number(sourceId), target);
  if (!editor) notFound();

  return (
    <div className="container mx-auto max-w-6xl p-6">
      <div className="mb-6">
        <Link href={IMPORT_SETTINGS_PATH} className="text-sm text-muted-foreground underline">
          インポート設定
        </Link>
        <h1 className="mt-1 text-2xl font-bold">
          {editor.source.name} ／ {IMPORT_TARGET_LABELS[target]}のマッピング
        </h1>
        <p className="mt-2 text-gray-500">
          送信元のファイルの列を、当システムの項目につなぎます。取り込むときは、この設定で読み替えます。
        </p>
      </div>
      <MappingEditor editor={editor} />
    </div>
  );
}
