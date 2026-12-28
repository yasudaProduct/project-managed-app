import { useFormContext } from "react-hook-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

/** 取り崩しがバッファ残を超えるときの警告と確認。値を acceptsShortage に持つフォーム（Form）の中で使う */
export function BufferShortageConfirmation({ detail }: { /** 超えている量の説明 */ detail?: string }) {
  const { control } = useFormContext<{ acceptsShortage: boolean }>();
  return (
    <Alert>
      <AlertDescription className="space-y-3">
        <p>
          {detail}
          バッファ残を超えています。今の超過が縮まらなければ、バッファが足りなくなります。上位者へのエスカレーションを検討してください。
        </p>
        <FormField
          control={control}
          name="acceptsShortage"
          render={({ field }) => (
            <FormItem>
              <div className="flex items-center gap-2">
                <FormControl>
                  <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
                </FormControl>
                <FormLabel className="cursor-pointer font-normal">バッファ残を超えることを確認しました</FormLabel>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
      </AlertDescription>
    </Alert>
  );
}
