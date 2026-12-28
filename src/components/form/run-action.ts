import { toast } from "@/hooks/use-toast";
import type { ActionResult } from "@/types/action-result";

/** Server Action を実行し、結果をトーストで知らせる。成功したら true を返す */
export async function runAction(action: () => Promise<ActionResult<unknown>>, successTitle: string): Promise<boolean> {
  try {
    const result = await action();
    if (result.success) {
      toast({ title: successTitle });
      return true;
    }
    toast({ title: "エラー", description: result.error, variant: "destructive" });
  } catch {
    toast({ title: "エラー", description: "予期しないエラーが発生しました", variant: "destructive" });
  }
  return false;
}
