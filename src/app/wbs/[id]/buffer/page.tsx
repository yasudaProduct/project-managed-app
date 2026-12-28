export const dynamic = 'force-dynamic';

import { notFound } from 'next/navigation';
import { getProjectById } from '@/app/projects/actions';
import { BufferPlanContent } from '@/components/buffer/buffer-plan-content';
import { isBufferConfirmationEnabled } from '@/lib/feature-flags';
import { getBufferPlan } from '../actions/buffer-actions';
import { getWbsById } from '../actions/wbs-actions';
import { getWbsPhases } from '../actions/wbs-phase-actions';

/** バッファの明細画面。常設プロジェクトは EVM を使わないため、バッファも扱わない */
export default async function BufferPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const wbsId = Number((await params).id);

  const wbs = await getWbsById(wbsId);
  if (!wbs) notFound();
  const project = await getProjectById(wbs.projectId);
  if (!project || project.kind === 'STANDING') notFound();

  const [plan, phases] = await Promise.all([getBufferPlan(wbsId), getWbsPhases(wbsId)]);

  return (
    <BufferPlanContent
      wbsId={wbsId}
      wbsName={wbs.name}
      plan={plan}
      phases={phases.map(({ id, name }) => ({ id, name }))}
      confirmationEnabled={isBufferConfirmationEnabled()}
    />
  );
}
