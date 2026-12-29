export const dynamic = 'force-dynamic';

import { PlanChangeListContent } from '@/features/plan-change/components/plan-change-list-content';
import { getPlanChanges } from '@/features/plan-change/actions/plan-change-actions';
import { getProjectWbsOrNotFound } from '../get-project-wbs';

/** 計画変更の記録の一覧 */
export default async function PlanChangesPage({ params }: { params: Promise<{ id: string }> }) {
  const wbs = await getProjectWbsOrNotFound(Number((await params).id));
  const { planVersion, changes } = await getPlanChanges(wbs.id);

  return (
    <PlanChangeListContent wbsId={wbs.id} wbsName={wbs.name} isConfirmed={planVersion !== null} changes={changes} />
  );
}
