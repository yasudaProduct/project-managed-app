import type { ReactNode } from "react";
import Link from "next/link";

/** バッファ計画の確定後に、できない操作の代わりに計画変更の画面を案内する */
export function PlanChangeNotice({ wbsId, children }: { wbsId: number; children: ReactNode }) {
  return (
    <div className="space-y-2 rounded-md border bg-muted/50 p-3 text-sm">
      <p>{children}</p>
      <Link href={`/wbs/${wbsId}/plan-changes`} className="font-medium underline">
        計画変更を開く
      </Link>
    </div>
  );
}
