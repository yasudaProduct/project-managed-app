export const dynamic = 'force-dynamic';

import { PlanChangeListContent } from '@/components/plan-change/plan-change-list-content';
import { getPlanChanges } from '../actions/plan-change-actions';
import { getProjectWbsOrNotFound } from '../get-project-wbs';

/** 計画変更の記録の一覧 */
export default async function PlanChangesPage({ params }: { params: Promise<{ id: string }> }) {
  const wbs = await getProjectWbsOrNotFound(Number((await params).id));
  const { planVersion, changes } = await getPlanChanges(wbs.id);

  return (
    <PlanChangeListContent wbsId={wbs.id} wbsName={wbs.name} isConfirmed={planVersion !== null} changes={changes} />
  );
}
