"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { isPlanChangeRequired } from "@/features/plan-change/actions/plan-change-actions";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/hooks/use-toast";

type GuardedTask = { id: string; isMilestone: boolean };

/**
 * バッファ計画の確定後に、タスクを直接削除・複製する操作を止め、計画変更の画面を案内する。
 * マイルストーンは BAC に関係しないため、止めない。
 * 確定後かどうかを取得できない間は止めないが、サーバー側でも断るため、記録のない変更は起きない。
 */
export function usePlanChangeGuard(wbsId: number, tasks: ReadonlyArray<GuardedTask>) {
  const [isRequired, setIsRequired] = useState(false);

  useEffect(() => {
    let isActive = true;
    isPlanChangeRequired(wbsId)
      .then((required) => isActive && setIsRequired(required))
      .catch(() => isActive && setIsRequired(false));
    return () => {
      isActive = false;
    };
  }, [wbsId]);

  const guardTaskChange = useCallback(
    (change: (taskIds: string[]) => void) => (taskIds: string[]) => {
      const includesTask = tasks.some((task) => !task.isMilestone && taskIds.includes(task.id));
      if (!isRequired || !includesTask) {
        change(taskIds);
        return;
      }
      toast({
        title: "計画変更として登録してください",
        description: "バッファ計画を確定しているため、タスクの追加と削除は計画変更として行います。",
        action: (
          <ToastAction altText="計画変更を開く" asChild>
            <Link href={`/wbs/${wbsId}/plan-changes`}>計画変更を開く</Link>
          </ToastAction>
        ),
      });
    },
    [isRequired, tasks, wbsId]
  );

  return { guardTaskChange };
}
