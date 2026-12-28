import type { ActionResult } from '@/types/action-result';

type RuleErrorClass = new (message: string) => Error;

/** ルール違反（ruleErrors のどれか）だけを失敗の Result に変える。それ以外の障害はそのまま伝える */
export async function toActionResult<T>(
  ruleErrors: ReadonlyArray<RuleErrorClass>,
  run: () => Promise<T>
): Promise<ActionResult<T>> {
  try {
    return { success: true, data: await run() };
  } catch (error) {
    if (error instanceof Error && ruleErrors.some((ruleError) => error instanceof ruleError)) {
      return { success: false, error: error.message };
    }
    throw error;
  }
}
