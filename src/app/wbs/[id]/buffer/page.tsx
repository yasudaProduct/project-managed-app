export const dynamic = 'force-dynamic';

import { BufferPlanContent } from '@/components/buffer/buffer-plan-content';
import { isBufferConfirmationEnabled } from '@/lib/feature-flags';
import { getBufferPlan } from '../actions/buffer-actions';
import { getWbsPhases } from '../actions/wbs-phase-actions';
import { getProjectWbsOrNotFound } from '../get-project-wbs';

/** バッファの明細画面 */
export default async function BufferPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const wbs = await getProjectWbsOrNotFound(Number((await params).id));
  const [plan, phases] = await Promise.all([getBufferPlan(wbs.id), getWbsPhases(wbs.id)]);

  return (
    <BufferPlanContent
      wbsId={wbs.id}
      wbsName={wbs.name}
      plan={plan}
      phases={phases.map(({ id, name }) => ({ id, name }))}
      confirmationEnabled={isBufferConfirmationEnabled()}
    />
  );
}
