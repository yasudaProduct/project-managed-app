"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { bufferProbabilityPctsSchema } from "@/features/system-settings/schemas";
import { updateBufferProbabilityPcts } from "@/features/system-settings/actions/system-settings-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import {
  BUFFER_PROBABILITY_LEVELS,
  BUFFER_PROBABILITY_LEVEL_LABELS,
  type BufferProbabilityLevel,
  type BufferProbabilityPcts,
} from "@/types/buffer";

/** バッファの発生確率の値（システム全体。docs/specs/15-buffer.md 5章） */
export function BufferProbabilitySettingsForm({ pcts }: { pcts: BufferProbabilityPcts }) {
  const form = useForm<Record<BufferProbabilityLevel, number>>({
    resolver: zodResolver(bufferProbabilityPctsSchema),
    defaultValues: { ...pcts },
  });

  const onSubmit = async (values: BufferProbabilityPcts) => {
    try {
      const result = await updateBufferProbabilityPcts(values);
      if (result.success) {
        toast({ title: "保存成功", description: "バッファの発生確率を保存しました" });
      } else {
        toast({ title: "保存失敗", description: result.error, variant: "destructive" });
      }
    } catch {
      toast({ title: "エラー", description: "予期しないエラーが発生しました", variant: "destructive" });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">バッファの発生確率</CardTitle>
        <CardDescription>
          バッファの明細（リスク）で選ぶ「高・中・低」の値です。全プロジェクトで共通です。変更しても、登録済みの明細の値は変わりません。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-6">
            <div className="flex flex-wrap gap-6">
              {BUFFER_PROBABILITY_LEVELS.map((level) => (
                <FormField
                  key={level}
                  control={form.control}
                  name={level}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{`${BUFFER_PROBABILITY_LEVEL_LABELS[level]}（%）`}</FormLabel>
                      <FormControl>
                        <Input type="number" min="1" max="100" step="1" className="w-24" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </div>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              保存
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
