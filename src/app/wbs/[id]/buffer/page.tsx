export const dynamic = 'force-dynamic';

import { BufferPlanContent } from '@/features/buffer/components/buffer-plan-content';
import { isBufferConfirmationEnabled } from '@/lib/feature-flags';
import { getBufferPlan } from '@/features/buffer/actions/buffer-actions';
import { getBufferOperations } from '@/features/buffer/actions/buffer-operation-actions';
import { getWbsPhases } from '@/features/phase/actions/wbs-phase-actions';
import { getProjectWbsOrNotFound } from '../get-project-wbs';

type BufferPlanPageProps = {
  params: Promise<{ id: string }>;
  /** scopeChangeId：スコープ変更の登録から続けて、増えた範囲のバッファを追加するときに渡す */
  searchParams: Promise<{ scopeChangeId?: string }>;
};

/** バッファの明細画面 */
export default async function BufferPlanPage({ params, searchParams }: BufferPlanPageProps) {
  const [{ id }, { scopeChangeId }] = await Promise.all([params, searchParams]);
  const wbs = await getProjectWbsOrNotFound(Number(id));
  const [plan, operations, phases] = await Promise.all([
    getBufferPlan(wbs.id),
    getBufferOperations(wbs.id),
    getWbsPhases(wbs.id),
  ]);

  return (
    <BufferPlanContent
      wbsId={wbs.id}
      wbsName={wbs.name}
      plan={plan}
      operations={operations}
      initialScopeChangeId={scopeChangeId === undefined ? null : Number(scopeChangeId)}
      phases={phases.map(({ id, name }) => ({ id, name }))}
      confirmationEnabled={isBufferConfirmationEnabled()}
    />
  );
}
