import type { Phase } from '@/domains/phase/phase';
import type { WbsAssignee } from '@/domains/wbs/wbs-assignee';

/** タスクを追加する画面で選べる、工程と担当者（WBS担当者） */
export type TaskInputOptions = {
  phases: { id: number; name: string }[];
  assignees: { id: number; name: string }[];
};

export function toTaskInputOptions(
  phases: ReadonlyArray<Phase>,
  assignees: ReadonlyArray<WbsAssignee>
): TaskInputOptions {
  return {
    phases: phases.flatMap(({ id, name }) => (id === undefined ? [] : { id, name })),
    assignees: assignees.flatMap(({ id, userId, userName }) =>
      id === undefined ? [] : { id, name: userName ?? userId }
    ),
  };
}
