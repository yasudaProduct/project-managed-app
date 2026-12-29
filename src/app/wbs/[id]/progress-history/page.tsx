export const dynamic = 'force-dynamic';

import { notFound } from 'next/navigation';
import { getWbsById } from '@/features/wbs/actions/wbs-actions';
import { getEditableProgressSnapshots } from './actions';
import { ProgressHistoryContent } from '@/app/wbs/[id]/progress-history/_components/progress-history-content';

export default async function ProgressHistoryPage({
  params,
}: {
  params: Promise<{ id: number }>;
}) {
  const { id } = await params;
  const wbsId = Number(id);

  const wbs = await getWbsById(wbsId);
  if (!wbs) notFound();

  const result = await getEditableProgressSnapshots({ wbsId });

  return (
    <ProgressHistoryContent
      wbsId={wbsId}
      wbsName={wbs.name}
      snapshots={result.success && result.data ? result.data : []}
    />
  );
}
