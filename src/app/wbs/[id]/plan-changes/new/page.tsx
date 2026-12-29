export const dynamic = 'force-dynamic';

import { redirect } from 'next/navigation';
import { PlanChangeForm } from '@/features/plan-change/components/plan-change-form';
import { getPlanChanges } from '@/features/plan-change/actions/plan-change-actions';
import { getProjectWbsOrNotFound } from '../../get-project-wbs';

/** 計画変更の登録。確定前は記録が要らないため、一覧に戻して案内する */
export default async function NewPlanChangePage({ params }: { params: Promise<{ id: string }> }) {
  const wbs = await getProjectWbsOrNotFound(Number((await params).id));
  const { planVersion, tasks, phases, assignees } = await getPlanChanges(wbs.id);
  if (planVersion === null) redirect(`/wbs/${wbs.id}/plan-changes`);

  return (
    <PlanChangeForm wbsId={wbs.id} planVersion={planVersion} tasks={tasks} phases={phases} assignees={assignees} />
  );
}
