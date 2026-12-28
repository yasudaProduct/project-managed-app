import Link from "next/link";
import { ArrowLeft, Plus } from "lucide-react";
import type { PlanChangeDto } from "@/applications/plan-change/plan-change-dto";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PlanChangeRecord } from "./plan-change-record";

type PlanChangeListContentProps = {
  wbsId: number;
  wbsName: string;
  /** バッファ計画が確定しているか。確定するまでは、計画変更として登録する必要がない */
  isConfirmed: boolean;
  /** 記録（新しい順） */
  changes: PlanChangeDto[];
};

/** 計画変更の記録の一覧（docs/specs/15-buffer.md 8章） */
export function PlanChangeListContent({ wbsId, wbsName, isConfirmed, changes }: PlanChangeListContentProps) {
  return (
    <div className="container mx-auto mt-4 space-y-4">
      <Link href={`/wbs/${wbsId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowLeft className="h-4 w-4" />
        {wbsName}
      </Link>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div className="space-y-1">
            <CardTitle>計画変更</CardTitle>
            <CardDescription>
              バッファ計画を確定した後のタスクの追加・削除と基準の変更を、理由と一緒に記録します。予定・担当者・状態・進捗の変更は、記録せずにこれまでどおり行えます。
            </CardDescription>
          </div>
          {isConfirmed && (
            <Button asChild>
              <Link href={`/wbs/${wbsId}/plan-changes/new`}>
                <Plus className="h-4 w-4" />
                計画変更を登録
              </Link>
            </Button>
          )}
        </CardHeader>
        {(!isConfirmed || changes.length === 0) && (
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            {!isConfirmed && (
              <p>
                バッファ計画が確定していないため、記録は必要ありません。タスクと基準は、タスクの編集画面で直接変えられます。
              </p>
            )}
            {changes.length === 0 && <p>計画変更の記録はありません。</p>}
          </CardContent>
        )}
      </Card>

      {changes.map((change) => (
        <PlanChangeRecord key={change.id} change={change} />
      ))}
    </div>
  );
}
