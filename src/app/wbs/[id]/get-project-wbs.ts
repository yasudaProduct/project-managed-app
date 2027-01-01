import { notFound } from 'next/navigation';
import { getProjectById } from '@/features/project/actions/project-actions';
import { getWbsById } from '@/features/wbs/actions/wbs-actions';

/** バッファと計画変更の画面で使う WBS。常設プロジェクトは EVM を使わないため、これらの画面も扱わない（404） */
export async function getProjectWbsOrNotFound(wbsId: number): Promise<{ id: number; name: string }> {
  const wbs = await getWbsById(wbsId);
  if (!wbs) notFound();
  const project = await getProjectById(wbs.projectId);
  if (!project || project.kind === 'STANDING') notFound();
  return { id: wbsId, name: wbs.name };
}
