"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Plus } from "lucide-react";
import { deleteBufferItem } from "@/app/wbs/[id]/actions/buffer-actions";
import type { BufferItemDto, BufferPlanDto } from "@/applications/buffer/buffer-plan-dto";
import { runAction } from "@/components/form/run-action";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EVM_BUFFER_COST_METHOD_LABELS } from "@/types/evm-buffer-cost-method";
import { formatBufferAmount, formatBufferHours, formatYen } from "@/utils/buffer-format";
import { BufferCancelConfirmationDialog } from "./buffer-cancel-confirmation-dialog";
import { BufferConfirmDialog } from "./buffer-confirm-dialog";
import { BufferHistoryTable } from "./buffer-history-table";
import { BufferItemDialog, type BufferItemDialogTarget } from "./buffer-item-dialog";
import { BufferItemTable } from "./buffer-item-table";

type BufferPlanContentProps = {
  wbsId: number;
  wbsName: string;
  /** 保存すると Server Action が画面を再検証し、最新の値が渡し直される */
  plan: BufferPlanDto;
  phases: { id: number; name: string }[];
  /** 確定と取り消しを使えるか（機能フラグ） */
  confirmationEnabled: boolean;
};

/** バッファの明細画面（docs/specs/15-buffer.md 5章・6章） */
export function BufferPlanContent({ wbsId, wbsName, plan, phases, confirmationEnabled }: BufferPlanContentProps) {
  const [itemDialogTarget, setItemDialogTarget] = useState<BufferItemDialogTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BufferItemDto | null>(null);
  const [openDialog, setOpenDialog] = useState<"confirm" | "cancel" | null>(null);
  const isPlanning = plan.status === "PLANNING";

  const deleteItem = async (item: BufferItemDto) => {
    await runAction(() => deleteBufferItem(wbsId, item.id), "明細を削除しました");
    setDeleteTarget(null);
  };

  return (
    <div className="container mx-auto mt-4 space-y-4">
      <Link href={`/wbs/${wbsId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowLeft className="h-4 w-4" />
        {wbsName}
      </Link>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between space-y-0">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              バッファ計画
              {isPlanning ? <Badge variant="outline">未確定</Badge> : <Badge>確定済み</Badge>}
            </CardTitle>
            <CardDescription>
              リスクの対応と見積もりのブレに備える工数です。タスクの工数とは別に持ち、BAC には含めません。
            </CardDescription>
          </div>
          {confirmationEnabled &&
            (isPlanning ? (
              <Button onClick={() => setOpenDialog("confirm")} disabled={plan.items.length === 0}>
                確定する
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => setOpenDialog("cancel")}
                disabled={!plan.canCancelConfirmation}
                title={plan.canCancelConfirmation ? undefined : "確定後にバッファの操作を記録したため、取り消せません"}
              >
                確定を取り消す
              </Button>
            ))}
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
            <SummaryValue label="確保量" value={formatBufferHours(plan.securedHours)} />
            <SummaryValue label="現在のBAC" value={formatBufferHours(plan.bacHours)} />
            {plan.confirmation && (
              <>
                <SummaryValue
                  label="当初BAC"
                  value={formatBufferAmount(plan.confirmation.initialBacHours, plan.confirmation.initialBacAmount)}
                />
                <SummaryValue
                  label="換算単価"
                  value={`${formatYen(plan.confirmation.hourlyRate)}/h（${EVM_BUFFER_COST_METHOD_LABELS[plan.confirmation.rateMethod]}）`}
                />
              </>
            )}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg">明細</CardTitle>
          {isPlanning && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setItemDialogTarget("RISK")}>
                <Plus className="h-4 w-4" />
                リスクを追加
              </Button>
              <Button variant="outline" size="sm" onClick={() => setItemDialogTarget("RATIO")}>
                <Plus className="h-4 w-4" />
                比率を追加
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent>
          <BufferItemTable
            items={plan.items}
            securedHours={plan.securedHours}
            isEditable={isPlanning}
            onEdit={setItemDialogTarget}
            onDelete={setDeleteTarget}
          />
        </CardContent>
      </Card>

      {plan.history.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-lg">履歴</CardTitle>
            <Link href={`/wbs/${wbsId}/plan-changes`} className="text-sm underline">
              計画変更
            </Link>
          </CardHeader>
          <CardContent>
            <BufferHistoryTable history={plan.history} />
          </CardContent>
        </Card>
      )}

      <BufferItemDialog
        wbsId={wbsId}
        target={itemDialogTarget}
        phases={phases}
        probabilityPcts={plan.probabilityPcts}
        onClose={() => setItemDialogTarget(null)}
      />
      <BufferConfirmDialog wbsId={wbsId} isOpen={openDialog === "confirm"} onClose={() => setOpenDialog(null)} />
      <BufferCancelConfirmationDialog
        wbsId={wbsId}
        isOpen={openDialog === "cancel"}
        onClose={() => setOpenDialog(null)}
      />
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>明細を削除しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && `「${deleteTarget.title}」（${formatBufferHours(deleteTarget.securedHours)}）を削除します。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && deleteItem(deleteTarget)}
              className="bg-red-600 hover:bg-red-700"
            >
              削除する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function SummaryValue({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold">{value}</dd>
    </div>
  );
}
