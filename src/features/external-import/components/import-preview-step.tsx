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
import type { ImportPreviewDto } from "@/types/external-import";
import { importPeriodSchema, type ImportPeriodValues } from "../schemas";
import { KeyMappingDialog } from "./key-mapping-dialog";

const USERS_MODE_TEXT = {
  IN_FILE: "ファイルに載っている人だけ（載っていない人の予定には触れません）",
  ALL: "全員（ファイルに載っていない人の予定も、期間の中は消えます）",
} as const;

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

/** 手順2: 取り込む内容を確認する。期間を変えると計画を立て直す */
export function ImportPreviewStep({ preview, isBusy, onChangePeriod, onKeyMappingSaved, onExecute, onBack }: Props) {
  const [mappingKey, setMappingKey] = useState<string | null>(null);
  const form = useForm<ImportPeriodValues>({
    resolver: zodResolver(importPeriodSchema),
    values: preview.period ?? { from: "", to: "" },
  });
  const skippedCount = preview.unmatchedRowCount + preview.outOfPeriodCount;

  return (
    <div className="space-y-6">
      <div className="text-sm text-muted-foreground">
        {preview.sourceName} ／ {preview.fileName} ／ {preview.totalRows.toLocaleString()} 行
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onChangePeriod)} className="space-y-2 rounded-lg border p-4">
          <div className="font-medium">取り込み範囲</div>
          <p className="text-sm text-muted-foreground">
            この期間の予定を、ファイルの内容で置き換えます。期間の外の予定には触れません。
          </p>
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
              ファイルの中の日付: {preview.fileDateRange.from} 〜 {preview.fileDateRange.to}
            </p>
          )}
          <p className="text-sm">対象者: {USERS_MODE_TEXT[preview.usersMode]}</p>
        </form>
      </Form>

      <div className="grid gap-3 sm:grid-cols-3">
        <Count label="登録する予定" value={preview.importCount} note={`${preview.targetUserCount} 人分`} />
        <Count label="置き換えで消える、いまの予定" value={preview.deleteCount} note="取り込み範囲の中にあるもの" />
        <Count
          label="取り込まない行"
          value={skippedCount}
          note={`利用者が対応づかない ${preview.unmatchedRowCount} ／ 期間の外 ${preview.outOfPeriodCount}`}
        />
      </div>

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

      {preview.unmatchedUsers.length > 0 && (
        <div className="rounded-lg border p-4">
          <div className="font-medium">利用者が対応づかないため、取り込まない行（{preview.unmatchedRowCount} 行）</div>
          <p className="mb-2 text-sm text-muted-foreground">
            当システムの利用者に対応づかないキーです。取り込むべき人が含まれていないか、確認してください。
            {preview.sourceId === null
              ? "標準形式どおりのファイルでは、利用者キーをユーザーIDに合わせてください。"
              : "取り込むべき人は、「対応づける」から当システムの利用者を選ぶと、次からも自動で対応づきます。"}
          </p>
          <div className="max-h-48 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>利用者キー</TableHead>
                  <TableHead className="w-24 text-right">行数</TableHead>
                  {preview.sourceId !== null && <TableHead className="w-32" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.unmatchedUsers.map((user) => (
                  <TableRow key={user.key}>
                    <TableCell className="font-mono">{user.key}</TableCell>
                    <TableCell className="text-right tabular-nums">{user.rowCount}</TableCell>
                    {preview.sourceId !== null && (
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" disabled={isBusy} onClick={() => setMappingKey(user.key)}>
                          対応づける
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {preview.sourceId !== null && (
        <KeyMappingDialog
          sourceId={preview.sourceId}
          sourceName={preview.sourceName}
          externalKey={mappingKey}
          onClose={() => setMappingKey(null)}
          onSaved={onKeyMappingSaved}
        />
      )}

      {preview.sampleRows.length > 0 && (
        <div className="rounded-lg border p-4">
          <div className="mb-2 font-medium">
            登録する予定（先頭 {preview.sampleRows.length} 件 ／ 全 {preview.importCount.toLocaleString()} 件）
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
                {preview.sampleRows.map((row) => (
                  <TableRow key={row.rowNumber}>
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
