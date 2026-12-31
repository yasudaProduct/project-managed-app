import type { Control, FieldPath, FieldValues } from "react-hook-form";
import { DatePicker } from "@/components/date-picker";
import { FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

type DateFormFieldProps<T extends FieldValues> = { control: Control<T, unknown, unknown>; name: FieldPath<T>; label: string };

/** ラベル・エラー付きの、日付（YYYY/MM/DD）の入力欄 */
export function DateFormField<T extends FieldValues>({ control, name, label }: DateFormFieldProps<T>) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <DatePicker field={field} />
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
