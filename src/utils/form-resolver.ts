import { zodResolver } from '@hookform/resolvers/zod';
import type { FieldValues, Resolver } from 'react-hook-form';
import type { z } from 'zod';

/**
 * フォームの値の型が、スキーマの入力の型より広いときに使う zodResolver。
 * 未選択の `''` や、区分によって使わない項目もフォームは値として持つため、入力の型は照合せず、実行時の検証に任せる
 */
export function formResolver<TValues extends FieldValues, TOutput>(
  schema: z.ZodType<TOutput, unknown>
): Resolver<TValues, unknown, TOutput> {
  return zodResolver(schema as z.ZodType<TOutput, TValues>);
}
