"use client";

import { useEffect } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { getProjectSettings, updateEvmSettings } from "@/features/project-settings/actions/project-settings-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { toast } from "@/hooks/use-toast";
import { EVM_BUFFER_COST_METHODS, EVM_BUFFER_COST_METHOD_LABELS } from "@/types/evm-buffer-cost-method";
import { DEFAULT_PROJECT_SETTINGS } from "@/types/project-settings";

// 数値入力は string で受け、送信時に数値へ変換する
const marginSchema = z
  .string()
  .refine((value) => /^\d+$/.test(value) && Number(value) <= 100, "0〜100の整数で入力してください");

const formSchema = z
  .object({
    evmBufferCostMethod: z.enum(EVM_BUFFER_COST_METHODS),
    bufferHealthyMarginPt: marginSchema,
    bufferCriticalMarginPt: marginSchema,
  })
  .refine((values) => Number(values.bufferHealthyMarginPt) <= Number(values.bufferCriticalMarginPt), {
    message: "健全の境界は、危険の境界以下にしてください",
    path: ["bufferHealthyMarginPt"],
  });

type FormValues = z.infer<typeof formSchema>;

const MARGIN_FIELDS = [
  {
    name: "bufferHealthyMarginPt",
    label: "健全の境界（pt）",
    description: "消化率が「出来高率 ＋ この値」以下なら健全とします。",
  },
  {
    name: "bufferCriticalMarginPt",
    label: "危険の境界（pt）",
    description: "消化率が「出来高率 ＋ この値」を超えたら危険とします。健全との間は注意です。",
  },
] as const;

/** プロジェクト設定のうち、バッファの判定の境界と換算単価の決め方（docs/specs/15-buffer.md 11章） */
export function BufferSettings({ projectId }: { projectId: string }) {
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: toFormValues(DEFAULT_PROJECT_SETTINGS),
  });

  useEffect(() => {
    (async () => {
      try {
        form.reset(toFormValues(await getProjectSettings(projectId)));
      } catch {
        toast({ title: "エラー", description: "設定の読み込みに失敗しました", variant: "destructive" });
      }
    })();
  }, [projectId, form]);

  const onSubmit = async (values: FormValues) => {
    try {
      const result = await updateEvmSettings(projectId, {
        evmBufferCostMethod: values.evmBufferCostMethod,
        bufferHealthyMarginPt: Number(values.bufferHealthyMarginPt),
        bufferCriticalMarginPt: Number(values.bufferCriticalMarginPt),
      });
      if (result.success) {
        toast({ title: "保存しました", description: "バッファの設定を保存しました" });
      } else {
        toast({ title: "保存に失敗しました", description: result.error, variant: "destructive" });
      }
    } catch {
      toast({ title: "エラー", description: "予期しないエラーが発生しました", variant: "destructive" });
    }
  };

  return (
    <Card className="rounded-none shadow-none">
      <CardHeader>
        <CardTitle className="text-lg">バッファ</CardTitle>
        <CardDescription>EVM タブに表示する、バッファの判定と金額換算の設定です。</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-6">
            <div className="grid gap-6 md:grid-cols-2">
              {MARGIN_FIELDS.map(({ name, label, description }) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={name}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{label}</FormLabel>
                      <FormControl>
                        <Input type="number" min="0" max="100" step="1" className="max-w-[120px]" {...field} />
                      </FormControl>
                      <FormDescription>{description}</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </div>
            <FormField
              control={form.control}
              name="evmBufferCostMethod"
              render={({ field }) => (
                <FormItem>
                  <Label>換算単価の決め方</Label>
                  <RadioGroup value={field.value} onValueChange={field.onChange} aria-label="換算単価の決め方">
                    {EVM_BUFFER_COST_METHODS.map((method) => (
                      <div key={method} className="flex items-center space-x-3">
                        <RadioGroupItem value={method} id={`buffer-cost-method-${method}`} />
                        <Label htmlFor={`buffer-cost-method-${method}`} className="cursor-pointer font-normal">
                          {EVM_BUFFER_COST_METHOD_LABELS[method]}
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                  <FormDescription>
                    バッファの工数を金額に換算する単価です。バッファ計画の確定時に決めて固定するため、確定後に変えても、確定済みの計画には影響しません。
                  </FormDescription>
                </FormItem>
              )}
            />
            <Button type="submit" disabled={form.formState.isSubmitting}>
              保存
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}

function toFormValues(
  settings: Pick<
    typeof DEFAULT_PROJECT_SETTINGS,
    "evmBufferCostMethod" | "bufferHealthyMarginPt" | "bufferCriticalMarginPt"
  >
): FormValues {
  return {
    evmBufferCostMethod: settings.evmBufferCostMethod,
    bufferHealthyMarginPt: String(settings.bufferHealthyMarginPt),
    bufferCriticalMarginPt: String(settings.bufferCriticalMarginPt),
  };
}
