import { toast } from "@/hooks/use-toast";
import type { ActionResult } from "@/types/action-result";

/** Server Action を実行し、結果をトーストで知らせる。成功したら結果を、失敗したら null を返す */
export async function runAction<T>(
  action: () => Promise<ActionResult<T>>,
  successTitle: string
): Promise<{ data: T } | null> {
  try {
    const result = await action();
    if (result.success) {
      toast({ title: successTitle });
      return { data: result.data };
    }
    toast({ title: "エラー", description: result.error, variant: "destructive" });
  } catch {
    toast({ title: "エラー", description: "予期しないエラーが発生しました", variant: "destructive" });
  }
  return null;
}
