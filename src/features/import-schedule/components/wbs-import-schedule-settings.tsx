"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import { toast } from "@/hooks/use-toast";
import { updateWbsImportSchedule } from "@/features/import-schedule/actions/wbs-import-schedule-actions";
import { IMPORT_SCHEDULE_PRESETS, type WbsImportScheduleDto } from "@/types/import-schedule";
import { getImportScheduleLabel } from "../utils/import-schedule-labels";
import { formatDate } from "@/utils/date-util";

const formSchema = z.object({
  isEnabled: z.boolean(),
  cronExpression: z.string().min(1),
});

type FormValues = z.infer<typeof formSchema>;

type Props = {
  wbsId: number;
  schedule: WbsImportScheduleDto;
};

function formatRunAt(iso: string | null): string {
  return iso ? formatDate(new Date(iso), "YYYY/MM/DD HH:mm:ss") : "—";
}

/** WBSごとの定期インポート設定（月報の前月・当月分。WBSは定期では取り込まない） */
export function WbsImportScheduleSettings({ wbsId, schedule }: Props) {
  const router = useRouter();
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      isEnabled: schedule.isEnabled,
      cronExpression: schedule.cronExpression,
    },
  });

  // 画面の選択肢にない実行タイミング（API 等で設定されたもの）も選択肢として残す
  const timingOptions = IMPORT_SCHEDULE_PRESETS.some((p) => p.cronExpression === schedule.cronExpression)
    ? IMPORT_SCHEDULE_PRESETS
    : [
        ...IMPORT_SCHEDULE_PRESETS,
        { label: getImportScheduleLabel(schedule.cronExpression), cronExpression: schedule.cronExpression },
      ];

  const onSubmit = async (values: FormValues) => {
    const result = await updateWbsImportSchedule({ wbsId, ...values });
    if (!result.success) {
      toast({ variant: "destructive", title: "保存に失敗しました", description: result.error });
      return;
    }
    toast({ title: "保存しました", description: "月報の定期インポートの設定を保存しました。" });
    router.refresh();
  };

  return (
    <Card className="rounded-none shadow-none">
      <CardHeader>
        <CardTitle className="text-lg">月報の定期インポート</CardTitle>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <FormField
              control={form.control}
              name="isEnabled"
              render={({ field }) => (
                <FormItem className="flex items-start gap-3 space-y-0">
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                  <div className="space-y-1">
                    <FormLabel className="text-base font-medium">月報の定期インポートを行う</FormLabel>
                    <FormDescription>
                      指定したタイミングで、このWBSの月報（実績工数）を前月分・当月分取り込みます。WBS（タスク）は定期では取り込みません。全体の一時停止は
                      <Link href="/settings/system" className="underline mx-1">
                        システム設定
                      </Link>
                      で行えます。
                    </FormDescription>
                  </div>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="cronExpression"
              render={({ field }) => (
                <FormItem>
                  <Label className="text-base font-medium">頻度</Label>
                  <RadioGroup value={field.value} onValueChange={field.onChange} name="cronExpression">
                    {timingOptions.map((option, index) => (
                      <div key={option.cronExpression} className="flex items-center space-x-3">
                        <RadioGroupItem value={option.cronExpression} id={`import-schedule-timing-${index}`} />
                        <Label htmlFor={`import-schedule-timing-${index}`} className="cursor-pointer font-normal">
                          {option.label}
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                </FormItem>
              )}
            />

            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-gray-500">次回実行予定</dt>
              <dd data-testid="import-schedule-next-run">
                {formatRunAt(schedule.isEnabled ? schedule.nextRunAt : null)}
              </dd>
              <dt className="text-gray-500">前回実行</dt>
              <dd data-testid="import-schedule-last-run">{formatRunAt(schedule.lastRunAt)}</dd>
            </dl>

            <Button type="submit" disabled={form.formState.isSubmitting}>
              保存
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
