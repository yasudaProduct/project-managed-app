"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ExternalKeyKind, ImportPreviewDto, ImportTarget, ScopeUsersMode, UnmatchedKeyDto } from "@/types/external-import";
import { importPeriodSchema, type ImportPeriodValues } from "../schemas";
import { KeyMappingDialog } from "./key-mapping-dialog";

/** 対象ごとの文言 */
const TARGET_TEXT: Record<ImportTarget, { noun: string; scope: string; usersMode: Record<ScopeUsersMode, string> }> = {
  SCHEDULE: {
    noun: "予定",
    scope: "この期間の予定を、ファイルの内容で置き換えます。期間の外の予定には触れません。",
    usersMode: {
      IN_FILE: "ファイルに載っている人だけ（載っていない人の予定には触れません）",
      ALL: "全員（ファイルに載っていない人の予定も、期間の中は消えます）",
    },
  },
  WORK_RECORD: {
    noun: "作業実績",
    scope: "この期間の、対象の WBS の作業実績を、ファイルの内容で置き換えます。期間の外と、ほかの WBS の作業実績には触れません。",
    usersMode: {
      IN_FILE: "ファイルに載っている人だけ（載っていない人の作業実績には触れません）",
      ALL: "全員（ファイルに載っていない人の作業実績も、期間と対象の WBS の中は消えます）",
    },
  },
};

type Props = {
  preview: ImportPreviewDto;
  isBusy: boolean;
  onChangePeriod: (period: ImportPeriodValues) => void;
  /** キーの対応を登録したあと。いまの期間で確認し直す */
  onKeyMappingSaved: () => void;
  onExecute: () => void;
  onBack: () => void;
};

function Count({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="rounded-lg border p-4">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</div>
      {note && <div className="mt-1 text-xs text-muted-foreground">{note}</div>}
    </div>
  );
}

type KeyTableProps = {
  title: string;
  description: string;
  keyLabel: string;
  keys: UnmatchedKeyDto[];
  /** 対応づける操作。渡さなければ、ボタンを出さない */
  onMap?: (key: string) => void;
  isBusy: boolean;
  tone?: "default" | "destructive";
};

/** 対応づかないキーの一覧 */
function KeyTable({ title, description, keyLabel, keys, onMap, isBusy, tone = "default" }: KeyTableProps) {
  return (
    <div className={`rounded-lg border p-4 ${tone === "destructive" ? "border-destructive/50" : ""}`}>
      <div className={`font-medium ${tone === "destructive" ? "text-destructive" : ""}`}>{title}</div>
      <p className="mb-2 text-sm text-muted-foreground">{description}</p>
      <div className="max-h-48 overflow-y-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{keyLabel}</TableHead>
              <TableHead className="w-24 text-right">行数</TableHead>
              {onMap && <TableHead className="w-32" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.map(({ key, rowCount }) => (
              <TableRow key={key}>
                <TableCell className="font-mono">{key === "" ? "（空）" : key}</TableCell>
                <TableCell className="text-right tabular-nums">{rowCount}</TableCell>
                {onMap && (
                  <TableCell className="text-right">
                    {key !== "" && (
                      <Button size="sm" variant="outline" disabled={isBusy} onClick={() => onMap(key)}>
                        対応づける
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** 手順2: 取り込む内容を確認する。期間を変えると計画を立て直す */
export function ImportPreviewStep({ preview, isBusy, onChangePeriod, onKeyMappingSaved, onExecute, onBack }: Props) {
  const [mapping, setMapping] = useState<{ kind: ExternalKeyKind; key: string } | null>(null);
  const form = useForm<ImportPeriodValues>({
    resolver: zodResolver(importPeriodSchema),
    values: preview.period ?? { from: "", to: "" },
  });
  const text = TARGET_TEXT[preview.target];
  const detail = preview.workRecord;
  const hasSource = preview.sourceId !== null;
  const mapKey = (kind: ExternalKeyKind) => (hasSource ? (key: string) => setMapping({ kind, key }) : undefined);

  // 作業実績では、利用者が対応づかない行があれば取り込み自体を止めるので、「取り込まない行」には数えない
  const skippedCount = detail
    ? detail.unmatchedProjectRowCount + preview.outOfPeriodCount
    : preview.unmatchedRowCount + preview.outOfPeriodCount;
  const skippedNote = detail
    ? `WBS に対応しない ${detail.unmatchedProjectRowCount} ／ 期間の外 ${preview.outOfPeriodCount}`
    : `利用者が対応づかない ${preview.unmatchedRowCount} ／ 期間の外 ${preview.outOfPeriodCount}`;

  return (
    <div className="space-y-6">
      <div className="text-sm text-muted-foreground">
        {preview.sourceName} ／ {preview.fileName} ／ {preview.totalRows.toLocaleString()} 行
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onChangePeriod)} className="space-y-2 rounded-lg border p-4">
          <div className="font-medium">取り込み範囲</div>
          <p className="text-sm text-muted-foreground">{text.scope}</p>
          <div className="flex flex-wrap items-end gap-3">
            <FormField
              control={form.control}
              name="from"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>開始日</FormLabel>
                  <FormControl>
                    <Input type="date" className="w-44" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="to"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>終了日</FormLabel>
                  <FormControl>
                    <Input type="date" className="w-44" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" variant="outline" disabled={isBusy}>
              この期間で確認し直す
            </Button>
          </div>
          {preview.fileDateRange && (
            <p className="text-xs text-muted-foreground">
              {detail ? "取り込む行の日付" : "ファイルの中の日付"}: {preview.fileDateRange.from} 〜 {preview.fileDateRange.to}
            </p>
          )}
          {detail && (
            <p className="text-sm">
              対象の WBS: {detail.targetWbsNames.length > 0 ? detail.targetWbsNames.join("、") : "（WBS に対応する行がありません）"}
            </p>
          )}
          <p className="text-sm">対象者: {text.usersMode[preview.usersMode]}</p>
        </form>
      </Form>

      <div className="grid gap-3 sm:grid-cols-3">
        <Count label={`登録する${text.noun}`} value={preview.importCount} note={`${preview.targetUserCount} 人分`} />
        <Count label={`置き換えで消える、いまの${text.noun}`} value={preview.deleteCount} note="取り込み範囲の中にあるもの" />
        <Count label="取り込まない行" value={skippedCount} note={skippedNote} />
      </div>

      {detail && detail.zeroHourRowCount > 0 && (
        <p className="text-sm text-muted-foreground">
          作業時間が0の行が {detail.zeroHourRowCount} 行あります。登録はしませんが、その人と WBS の、期間の中の作業実績は置き換えます。
        </p>
      )}

      {preview.errorCount > 0 && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>読めない値のある行が {preview.errorCount} 件あります</AlertTitle>
          <AlertDescription>
            <p className="mb-2">このままでは取り込めません。ファイルを直すか、送信元のマッピングを見直してください。</p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">行</TableHead>
                  <TableHead>項目</TableHead>
                  <TableHead>元の列</TableHead>
                  <TableHead>値</TableHead>
                  <TableHead>理由</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.errors.map((error, index) => (
                  <TableRow key={`${error.rowNumber}-${error.field}-${index}`}>
                    <TableCell className="tabular-nums">{error.rowNumber}</TableCell>
                    <TableCell>{error.fieldLabel}</TableCell>
                    <TableCell>{error.column ?? "（固定値）"}</TableCell>
                    <TableCell className="font-mono">{error.value === "" ? "（空）" : error.value}</TableCell>
                    <TableCell>{error.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </AlertDescription>
        </Alert>
      )}

      {preview.unmatchedUsers.length > 0 &&
        (detail ? (
          <KeyTable
            tone="destructive"
            title={`利用者が対応づかない行があるため、取り込めません（${preview.unmatchedRowCount} 行）`}
            description={`案件の作業実績が抜けたまま取り込まれないように、利用者が対応づかない行があるときは、全体を取り込みません。${
              hasSource
                ? "「対応づける」から当システムの利用者を選ぶと、次からも自動で対応づきます。"
                : "標準形式どおりのファイルでは、利用者キーをユーザーIDに合わせてください。"
            }`}
            keyLabel="利用者キー"
            keys={preview.unmatchedUsers}
            onMap={mapKey("USER")}
            isBusy={isBusy}
          />
        ) : (
          <KeyTable
            title={`利用者が対応づかないため、取り込まない行（${preview.unmatchedRowCount} 行）`}
            description={`当システムの利用者に対応づかないキーです。取り込むべき人が含まれていないか、確認してください。${
              hasSource
                ? "取り込むべき人は、「対応づける」から当システムの利用者を選ぶと、次からも自動で対応づきます。"
                : "標準形式どおりのファイルでは、利用者キーをユーザーIDに合わせてください。"
            }`}
            keyLabel="利用者キー"
            keys={preview.unmatchedUsers}
            onMap={mapKey("USER")}
            isBusy={isBusy}
          />
        ))}

      {detail && detail.unmatchedProjects.length > 0 && (
        <KeyTable
          title={`WBS に対応しないため、取り込まない行（${detail.unmatchedProjectRowCount} 行）`}
          description={`当システムの WBS に対応づかないプロジェクトキーです。案件外の作業（社内業務など）は、このままでかまいません。${
            hasSource
              ? "取り込むべき案件は、「対応づける」から WBS を選ぶと、次からも自動で対応づきます。"
              : "標準形式どおりのファイルでは、プロジェクトキーを WBS の名前に合わせてください。"
          }`}
          keyLabel="プロジェクトキー"
          keys={detail.unmatchedProjects}
          onMap={mapKey("PROJECT")}
          isBusy={isBusy}
        />
      )}

      {detail && detail.unmatchedTasks.length > 0 && (
        <KeyTable
          title={`タスクが見つからないため、WBS にだけ紐づける行（${detail.unmatchedTaskRowCount} 行）`}
          description="タスクキーが、その WBS のタスクNoに一致しません。作業実績は WBS の実績として取り込みますが、タスクの実績には入りません。"
          keyLabel="WBS / タスクキー"
          keys={detail.unmatchedTasks}
          isBusy={isBusy}
        />
      )}

      {preview.sourceId !== null && (
        <KeyMappingDialog
          sourceId={preview.sourceId}
          sourceName={preview.sourceName}
          kind={mapping?.kind ?? "USER"}
          externalKey={mapping?.key ?? null}
          onClose={() => setMapping(null)}
          onSaved={onKeyMappingSaved}
        />
      )}

      {preview.sampleRows.length > 0 && (
        <div className="rounded-lg border p-4">
          <div className="mb-2 font-medium">
            登録する{text.noun}（先頭 {preview.sampleRows.length} 件 ／ 全 {preview.importCount.toLocaleString()} 件）
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {preview.sampleColumns.map((column) => (
                    <TableHead key={column.key}>{column.label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.sampleRows.map((row, index) => (
                  <TableRow key={`${row.rowNumber}-${index}`}>
                    {preview.sampleColumns.map((column) => (
                      <TableCell key={column.key}>{row[column.key]}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={onExecute} disabled={!preview.canExecute || isBusy || form.formState.isDirty}>
          取り込む
        </Button>
        <Button variant="outline" onClick={onBack} disabled={isBusy}>
          別のファイルを選ぶ
        </Button>
        {form.formState.isDirty ? (
          <span className="text-sm text-muted-foreground">期間を変えたら、「この期間で確認し直す」を押してください</span>
        ) : (
          !preview.canExecute && preview.errorCount === 0 && <span className="text-sm text-destructive">{preview.blockReason}</span>
        )}
      </div>
    </div>
  );
}
