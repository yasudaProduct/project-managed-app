import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { BacBreakdownDto } from "@/applications/plan-change/plan-change-dto";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BUFFER_DRAWDOWN_CAUSE_LABELS } from "@/types/buffer";
import { PLAN_CHANGE_CATEGORY_LABELS } from "@/types/plan-change";
import { formatBufferHours, formatSignedHours } from "@/utils/buffer-format";
import { formatDate } from "@/utils/date-util";

/** BAC の内訳（docs/specs/15-buffer.md 8章）。当初BAC から現在の BAC までの差を、取り崩しと計画変更の記録で説明する */
export function EvmBacBreakdownCard({ wbsId, breakdown }: { wbsId: number; breakdown: BacBreakdownDto }) {
  const { drawdown } = breakdown;
  const changedCategories = breakdown.categories.filter(({ changes }) => changes.length > 0);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-base">BAC の内訳（工数）</CardTitle>
        <Link href={`/wbs/${wbsId}/plan-changes`} className="text-sm underline">
          計画変更
        </Link>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <Row label="当初BAC" value={formatBufferHours(breakdown.initialHours)} />
        {drawdown.entries.length > 0 && (
          <ExpandableRow
            label="バッファの取り崩し"
            hours={drawdown.hours}
            records={drawdown.entries.map((entry) => ({
              id: entry.id,
              date: entry.entryDate,
              hours: entry.hours,
              text: `${entry.taskNo} ${entry.taskName}（${BUFFER_DRAWDOWN_CAUSE_LABELS[entry.cause]}：${entry.reason}）`,
            }))}
          />
        )}
        {changedCategories.map(({ category, deltaHours, changes }) => (
          <ExpandableRow
            key={category}
            label={PLAN_CHANGE_CATEGORY_LABELS[category]}
            hours={deltaHours}
            records={changes.map(({ id, changedOn, deltaHours: hours, description, approval }) => ({
              id,
              date: changedOn,
              hours,
              text: approval
                ? `${description}（${approval.isPaid ? "有償" : "無償"}、承認：${approval.approver}）`
                : description,
            }))}
          />
        ))}
        {drawdown.entries.length === 0 && changedCategories.length === 0 && (
          <p className="text-muted-foreground">確定してからの取り崩しと計画変更はありません。</p>
        )}
        {breakdown.unexplainedHours !== 0 && (
          <>
            <Row
              label={<span className="text-destructive">理由の記録がない差</span>}
              value={formatSignedHours(breakdown.unexplainedHours)}
            />
            <Alert variant="destructive">
              <AlertDescription>
                計画変更として記録されていない変更があります。タスクの追加・削除や、基準の変更を確認してください。
              </AlertDescription>
            </Alert>
          </>
        )}
        <div className="border-t pt-2 font-semibold">
          <Row label="現在のBAC" value={formatBufferHours(breakdown.currentHours)} />
        </div>
      </CardContent>
    </Card>
  );
}

type BreakdownRecord = { id: number; date: string; text: string; hours: number };

/** 増減の合計。開くと、もとになった記録を示す */
function ExpandableRow({ label, hours, records }: { label: string; hours: number; records: BreakdownRecord[] }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none justify-between" data-breakdown-row>
        <span className="flex items-center gap-1">
          <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" />
          {label}
          <span className="ml-1 text-xs text-muted-foreground">{`${records.length}件`}</span>
        </span>
        <span>{formatSignedHours(hours)}</span>
      </summary>
      <ul className="my-1 space-y-1 border-l pl-3 text-xs text-muted-foreground">
        {records.map((record) => (
          <li key={record.id} className="flex justify-between gap-4">
            <span>{`${formatDate(new Date(record.date), "YYYY/MM/DD")} ${record.text}`}</span>
            <span className="shrink-0">{formatSignedHours(record.hours)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Row({ label, value }: { label: ReactNode; value: string }) {
  return (
    <div className="flex justify-between" data-breakdown-row>
      {typeof label === "string" ? <span>{label}</span> : label}
      <span>{value}</span>
    </div>
  );
}
