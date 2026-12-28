import type { ConfirmedImportChangesDto, WbsImportManHoursDto } from '@/types/wbs-import';

/** 追加するタスクの扱い（計画変更として追加／取り崩しとして追加／追加しない） */
export type ImportAdditionHandling = 'PLAN_CHANGE' | 'DRAWDOWN' | 'SKIP';

/** 画面で決めた追加と削除 */
export type ImportChoices = {
  /** changes.added と同じ並び */
  additions: ReadonlyArray<{ handling: ImportAdditionHandling }>;
  deletedTaskNos: ReadonlyArray<string>;
};

export type ConfirmedImportTotals = {
  addedCount: number;
  deletedCount: number;
  /** 計画変更として記録する増減（追加 − 削除）。計画変更が1件もなければ null */
  planChangeHours: number | null;
  /** 取り崩しの合計 */
  drawnHours: number;
  bacHours: WbsImportManHoursDto;
  /** 当初BACとの差 */
  bacDifference: WbsImportManHoursDto;
  plannedHours: WbsImportManHoursDto;
};

/** 画面で決めた追加と削除を反映した、件数と工数の合計を求める */
export function calculateConfirmedImportTotals(
  changes: ConfirmedImportChangesDto,
  { additions, deletedTaskNos }: ImportChoices
): ConfirmedImportTotals {
  const addedBy = (handling: ImportAdditionHandling) =>
    changes.added.filter((_, index) => additions[index]?.handling === handling);
  const [changed, drawn] = [addedBy('PLAN_CHANGE'), addedBy('DRAWDOWN')];
  const deleted = changes.deletable.filter(({ taskNo }) => deletedTaskNos.includes(taskNo));

  const planChangeHours =
    sum(changed, (task) => task.baseline.manHours) - sum(deleted, (task) => task.baselineManHours);
  // 取り崩しは 0.01h 単位で記録するため、1件ずつ丸めてから合計する
  const drawnHours = roundHours(sum(drawn, (task) => roundHours(task.baseline.manHours)));
  const bacAfter = roundHours(changes.currentBacHours + planChangeHours + drawnHours);
  const plannedAfter =
    changes.plannedManHours.after +
    sum([...changed, ...drawn], (task) => task.plannedManHours) -
    sum(deleted, (task) => task.plannedManHours);

  return {
    addedCount: changed.length + drawn.length,
    deletedCount: deleted.length,
    planChangeHours: changed.length + deleted.length > 0 ? roundHours(planChangeHours) : null,
    drawnHours,
    bacHours: { before: changes.currentBacHours, after: bacAfter },
    bacDifference: {
      before: roundHours(changes.currentBacHours - changes.initialBacHours),
      after: roundHours(bacAfter - changes.initialBacHours),
    },
    plannedHours: { before: changes.plannedManHours.before, after: roundHours(plannedAfter) },
  };
}

function sum<T>(items: ReadonlyArray<T>, valueOf: (item: T) => number): number {
  return items.reduce((total, item) => total + valueOf(item), 0);
}

/** 0.01h 単位に丸める。小数の計算誤差も取り除く */
function roundHours(hours: number): number {
  const rounded = Math.round(Number((hours * 100).toPrecision(12))) / 100;
  return rounded === 0 ? 0 : rounded;
}
