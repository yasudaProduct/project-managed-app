import type { PlanChangeDto } from "@/applications/plan-change/plan-change-dto";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PLAN_CHANGE_CATEGORY_LABELS, PLAN_CHANGE_ITEM_TYPE_LABELS, PLAN_CHANGE_SOURCE_LABELS } from "@/types/plan-change";
import { formatSignedHours } from "@/utils/buffer-format";
import { formatDate } from "@/utils/date-util";
import { cn } from "@/utils/utils";
import { formatBaseline } from "../utils/format-baseline";

/** 計画変更の記録1件（理由と、タスクごとの変更前・変更後の基準） */
export function PlanChangeRecord({ change }: { change: PlanChangeDto }) {
  const { approval } = change;
  const titleId = `plan-change-${change.id}`;

  return (
    <article aria-labelledby={titleId}>
      <Card className={cn(!change.isEffective && "opacity-70")}>
        <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>{formatDate(new Date(change.changedOn), "YYYY/MM/DD")}</span>
              <Badge variant="secondary">{PLAN_CHANGE_CATEGORY_LABELS[change.category]}</Badge>
              {approval && (
                <span>
                  {`${approval.isPaid ? "有償" : "無償"}（承認：${approval.approver}、${formatDate(new Date(approval.approvedOn), "YYYY/MM/DD")}）`}
                </span>
              )}
              {!change.isEffective && (
                <Badge variant="outline" title="今の確定より前の記録のため、BAC の内訳には数えません">
                  確定し直す前の記録
                </Badge>
              )}
            </div>
            <h2 id={titleId} className="whitespace-pre-wrap font-semibold">
              {change.description}
            </h2>
            <p className="text-xs text-muted-foreground">
              {`登録：${change.registeredBy}（${PLAN_CHANGE_SOURCE_LABELS[change.source]}）`}
            </p>
          </div>
          <div className="text-right">
            <div className="text-xs text-muted-foreground">増減の合計</div>
            <div className="text-lg font-semibold">{formatSignedHours(change.deltaHours)}</div>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>変更</TableHead>
                <TableHead>タスク</TableHead>
                <TableHead>変更前の基準</TableHead>
                <TableHead>変更後の基準</TableHead>
                <TableHead className="text-right">増減</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {change.items.map((item) => (
                <TableRow key={item.taskNo}>
                  <TableCell className="whitespace-nowrap">{PLAN_CHANGE_ITEM_TYPE_LABELS[item.type]}</TableCell>
                  <TableCell>{`${item.taskNo} ${item.taskName}`}</TableCell>
                  <TableCell>{item.before ? formatBaseline(item.before) : "—"}</TableCell>
                  <TableCell>{item.after ? formatBaseline(item.after) : "—"}</TableCell>
                  <TableCell className="text-right">{formatSignedHours(item.deltaHours)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </article>
  );
}
