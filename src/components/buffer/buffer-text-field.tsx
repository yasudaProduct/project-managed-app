import type { Control, FieldPath, FieldValues } from "react-hook-form";
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type BufferTextFieldProps<T extends FieldValues> = {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
  description?: string;
  /** 入力欄の形。既定は1行のテキスト */
  kind?: "text" | "textarea" | "number";
};

/** バッファの明細・取り消しのフォームで使う、ラベル・説明・エラー付きの入力欄 */
export function BufferTextField<T extends FieldValues>({
  control,
  name,
  label,
  description,
  kind = "text",
}: BufferTextFieldProps<T>) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            {kind === "textarea" ? (
              <Textarea rows={2} {...field} />
            ) : (
              <Input {...(kind === "number" ? { type: "number", step: "any", min: "0" } : {})} {...field} />
            )}
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
