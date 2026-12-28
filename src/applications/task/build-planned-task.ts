import { ManHour } from '@/domains/task/man-hour';
import { Period } from '@/domains/task/period';
import { Task } from '@/domains/task/task';
import { ManHourType } from '@/domains/task/value-object/man-hour-type';
import { PeriodType } from '@/domains/task/value-object/period-type';
import type { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';

/**
 * バッファ計画の確定後に追加する、未着手のタスクを組み立てる（計画変更での追加と、バッファの取り崩しで共用する）。
 * 予定は基準と同じ値で始め、以後は通常の運用で変える
 */
export function buildPlannedTask(args: {
  wbsId: number;
  taskNo: TaskNo;
  name: string;
  phaseId: number;
  assigneeId: number | null;
  baseline: Readonly<{ startDate: Date; endDate: Date; manHours: number }>;
}): Task {
  const { startDate, endDate, manHours } = args.baseline;
  return Task.create({
    taskNo: args.taskNo,
    wbsId: args.wbsId,
    name: args.name,
    phaseId: args.phaseId,
    assigneeId: args.assigneeId ?? undefined,
    status: new TaskStatus({ status: 'NOT_STARTED' }),
    periods: (['YOTEI', 'KIJUN'] as const).map((type) =>
      Period.create({
        type: new PeriodType({ type }),
        startDate,
        endDate,
        manHours: [ManHour.create({ kosu: manHours, type: new ManHourType({ type: 'NORMAL' }) })],
      })
    ),
  });
}
