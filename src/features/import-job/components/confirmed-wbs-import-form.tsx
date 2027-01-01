"use client";

import { AlertTriangle, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { useForm, useFormContext, useWatch } from "react-hook-form";
import type { z } from "zod";
import { createConfirmedImportFormSchema } from "@/features/import-job/schemas";
import { BufferShortageConfirmation } from "@/features/buffer/components/buffer-shortage-confirmation";
import { PlanChangeReasonFields } from "@/features/plan-change/components/plan-change-reason-fields";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogFooter } from "@/components/ui/dialog";
import { Form, FormField } from "@/components/ui/form";
import { TableCell, TableRow } from "@/components/ui/table";
import type { ConfirmedImportChangesDto, WbsImportTaskDto } from "@/types/wbs-import";
import { formatBufferHours, formatSignedHours } from "@/utils/buffer-format";
import { calculateConfirmedImportTotals, type ConfirmedImportTotals } from "../utils/confirmed-import-totals";
import { formResolver } from "@/utils/form-resolver";
import { ConfirmedImportAdditionFields } from "./confirmed-import-addition-fields";
import {
  createConfirmedImportFormValues,
  toConfirmedWbsImport,
  type ConfirmedImportFormValues,
} from "../utils/confirmed-import-form-values";
import {
  DeletionWarnings,
  formatChangedFields,
  formatHours,
  formatManHours,
  IrregularTaskNosAlert,
  PreviewTable,
  RenumberedTasksAlert,
  Section,
  TaskCells,
  type ConfirmedWbsImport,
} from "./wbs-import-preview-parts";

type ConfirmedWbsImportValues = z.output<ReturnType<typeof createConfirmedImportFormSchema>>;

type ConfirmedWbsImportFormProps = {
  changes: ConfirmedImportChangesDto;
  isSubmitting: boolean;
  onClose: () => void;
  onExecute: (confirmed: ConfirmedWbsImport) => void;
};

/**
 * バッファ計画の確定後の、差分インポートのプレビュー（docs/plans/excel-wbs-import-as-input-aid.md 3章）。
 * 基準や BAC が記録なしで変わらないように、追加と削除は1件ずつ決めて、理由と一緒に取り込む。
 */
export function ConfirmedWbsImportForm({ changes, isSubmitting, onClose, onExecute }: ConfirmedWbsImportFormProps) {
  const form = useForm<ConfirmedImportFormValues, unknown, ConfirmedWbsImportValues>({
    resolver: formResolver(createConfirmedImportFormSchema(changes)),
    defaultValues: createConfirmedImportFormValues(changes),
  });
  const { control, formState } = form;
  const [additions, deletedTaskNos, category] = useWatch({
    control,
    name: ["additions", "deletedTaskNos", "category"],
  });
  const totals = calculateConfirmedImportTotals(changes, { additions, deletedTaskNos });
  const { unusedHours, remainingHours } = changes.buffer;
  const isOverUnused = totals.drawnHours > unusedHours;
  const isOverRemaining = !isOverUnused && totals.drawnHours > remainingHours;
  const { planChangeHours } = totals;
  const isScopeExpanded = category === "SCOPE_CHANGE" && planChangeHours !== null && planChangeHours > 0;
  const hasImports = changes.changed.length + totals.addedCount + totals.deletedCount > 0;

  const onSubmit = (values: ConfirmedWbsImportValues) =>
    onExecute(toConfirmedWbsImport(changes, values, isOverRemaining));

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        noValidate
        className="flex min-h-0 flex-1 flex-col gap-4"
      >
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto text-sm">
          <ImportSummary changes={changes} totals={totals} />
          <p className="text-muted-foreground">
            バッファ計画を確定しているため、既存のタスクには、タスク名・工程・担当者・予定だけを取り込みます。基準・状態・進捗率・実績日は取り込みません。
          </p>
          <RenumberedTasksAlert tasks={changes.renumberedTasks} />
          <IrregularTaskNosAlert taskNos={changes.irregularTaskNos} />

          {changes.added.length > 0 && (
            <Section
              title="追加するタスク"
              note="作る範囲が変わったときや組み替えは計画変更、リスクの発生や計画漏れは取り崩しです。追加したタスクは、未着手・0%で始めます。"
            >
              <div className="space-y-2">
                {changes.added.map((task, index) => (
                  <ConfirmedImportAdditionFields key={task.taskNo} index={index} task={task} risks={changes.risks} />
                ))}
              </div>
            </Section>
          )}
          {isOverUnused && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>取り崩せる上限を超えています</AlertTitle>
              <AlertDescription>
                {`取り崩しの合計（${formatBufferHours(totals.drawnHours)}）が、未使用の枠（${formatBufferHours(unusedHours)}）を超えています。先に、バッファ計画の画面でバッファを追加してください。`}
              </AlertDescription>
            </Alert>
          )}
          {isOverRemaining && (
            <BufferShortageConfirmation
              detail={`取り崩しの合計は ${formatBufferHours(totals.drawnHours)}、バッファ残は ${formatBufferHours(remainingHours)} です。`}
            />
          )}

          {changes.deletable.length > 0 && <DeletionSelector tasks={changes.deletable} />}

          {planChangeHours !== null && (
            <Section
              title="計画変更の理由"
              note="計画変更として追加するタスクと、削除するタスクを、1件の記録にまとめます。理由が違うものは、インポートを分けてください。"
            >
              <div className="space-y-4 rounded-md border p-3">
                <PlanChangeReasonFields />
                <p className="text-right">
                  <span className="mr-2 text-muted-foreground">増減の合計</span>
                  <span className="font-semibold">{formatSignedHours(planChangeHours)}</span>
                </p>
                {isScopeExpanded && (
                  <p className="text-muted-foreground">
                    増えた範囲のバッファは、取り込んだ後に、バッファ計画の画面から追加できます。
                  </p>
                )}
              </div>
            </Section>
          )}

          <TaskSection
            title="変更されるタスク"
            note="画面で編集した内容も、Excelの値で上書きされます。"
            detail="変わる項目"
            tasks={changes.changed}
            renderDetail={(task) => formatChangedFields(task.changedFields)}
          />
          <TaskSection
            title="基準がなく、追加できない行"
            note="Excelに基準の日程と工数を入力すると、追加できます。"
            tasks={changes.unaddable}
          />
          <TaskSection
            title="対象外のタスク（取り崩しで作ったタスク）"
            note="バッファの取り崩しで作ったタスクは、変更も削除もしません。タスク名や予定を変えるときは、画面で編集してください。"
            detail="Excelとの違い"
            tasks={changes.protectedTasks}
            renderDetail={(task) => (task.isMissing ? "Excelにない" : formatChangedFields(task.changedFields))}
          />
          <TaskSection
            title="取り込まない項目に違いがあるタスク"
            note="今の値を残します。基準を変えるときは、計画変更として登録してください。"
            detail="取り込まない項目"
            tasks={changes.ignoredChanges}
            renderDetail={(task) => formatChangedFields(task.changedFields)}
          />
        </div>

        <DialogFooter className="items-center gap-2 border-t pt-4">
          {Object.keys(formState.errors).length > 0 && (
            <p role="alert" className="mr-auto text-sm text-destructive">
              入力を確認してください（赤字の項目）
            </p>
          )}
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            キャンセル
          </Button>
          <Button type="submit" disabled={!hasImports || isSubmitting}>
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            インポートを実行
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

/** 件数と、画面で決めた追加・削除を反映した工数 */
function ImportSummary({ changes, totals }: { changes: ConfirmedImportChangesDto; totals: ConfirmedImportTotals }) {
  const { bacDifference } = totals;
  const figures = [
    ["予定工数", formatManHours(totals.plannedHours)],
    ["BAC", formatManHours(totals.bacHours)],
    ["当初BACとの差", `${formatSignedHours(bacDifference.before)} → ${formatSignedHours(bacDifference.after)}`],
  ];
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Badge variant="outline">追加 {totals.addedCount}件</Badge>
        <Badge variant="outline">変更 {changes.changed.length}件</Badge>
        <Badge variant={totals.deletedCount > 0 ? "destructive" : "outline"}>削除 {totals.deletedCount}件</Badge>
        <Badge variant="outline">変更なし {changes.unchangedCount}件</Badge>
      </div>
      <div className="space-y-1">
        {figures.map(([label, value]) => (
          <div key={label}>
            <span className="text-muted-foreground">{label}</span> {value}
          </div>
        ))}
      </div>
    </>
  );
}

/** Excelにないタスクから、削除するものを選ぶ */
function DeletionSelector({ tasks }: { tasks: ConfirmedImportChangesDto["deletable"] }) {
  const { control } = useFormContext<ConfirmedImportFormValues>();
  return (
    <FormField
      control={control}
      name="deletedTaskNos"
      render={({ field }) => {
        const selected = tasks.filter(({ taskNo }) => field.value.includes(taskNo));
        const toggle = (taskNo: string, isSelected: boolean) =>
          field.onChange(isSelected ? [...field.value, taskNo] : field.value.filter((value) => value !== taskNo));
        return (
          <Section title="Excelにないタスク" note="削除するタスクを選んでください。選ばなければ、そのまま残ります。">
            <PreviewTable headers={["削除", "タスクNo", "タスク名", "工程", "工数", "基準工数", "注意"]}>
              {tasks.map((task) => (
                <TableRow key={task.taskNo}>
                  <TableCell>
                    <Checkbox
                      aria-label={`${task.taskNo}を削除する`}
                      checked={field.value.includes(task.taskNo)}
                      onCheckedChange={(checked) => toggle(task.taskNo, checked === true)}
                    />
                  </TableCell>
                  <TaskCells task={task} />
                  <TableCell className="whitespace-nowrap">{formatHours(task.baselineManHours)}</TableCell>
                  <TableCell>
                    <DeletionWarnings task={task} />
                  </TableCell>
                </TableRow>
              ))}
            </PreviewTable>
            {selected.some((task) => task.workRecordHours > 0) && (
              <p className="text-destructive">
                作業実績のあるタスクを削除しても、実績は残り、超過として計上されます。
              </p>
            )}
          </Section>
        );
      }}
    />
  );
}

type TaskSectionProps<T extends WbsImportTaskDto> = {
  title: string;
  note: string;
  tasks: ReadonlyArray<T>;
  /** 最後の列の見出しと内容 */
  detail?: string;
  renderDetail?: (task: T) => ReactNode;
};

/** タスクの一覧。1件もなければ表示しない */
function TaskSection<T extends WbsImportTaskDto>({ title, note, tasks, detail, renderDetail }: TaskSectionProps<T>) {
  if (tasks.length === 0) return null;
  return (
    <Section title={title} note={note}>
      <PreviewTable headers={["タスクNo", "タスク名", "工程", "工数", ...(detail ? [detail] : [])]}>
        {tasks.map((task) => (
          <TableRow key={task.taskNo}>
            <TaskCells task={task} />
            {renderDetail && <TableCell>{renderDetail(task)}</TableCell>}
          </TableRow>
        ))}
      </PreviewTable>
    </Section>
  );
}
