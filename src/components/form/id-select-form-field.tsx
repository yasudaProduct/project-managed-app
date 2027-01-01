import type { Control, FieldPath, FieldValues } from "react-hook-form";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** 未選択（null）を表す選択値 */
const NONE = "none";

type IdSelectFormFieldProps<T extends FieldValues> = {
  control: Control<T, unknown, unknown>;
  /** 値は ID（number）か、未選択の null */
  name: FieldPath<T>;
  label: string;
  options: { id: number; name: string }[];
  /** 選ばないことを表す選択肢。なければ、必ず選ぶ項目とする */
  emptyLabel?: string;
};

/** ラベル・エラー付きの、ID で選ぶ選択欄 */
export function IdSelectFormField<T extends FieldValues>({
  control,
  name,
  label,
  options,
  emptyLabel,
}: IdSelectFormFieldProps<T>) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <Select
            value={field.value === null ? (emptyLabel ? NONE : "") : String(field.value)}
            onValueChange={(value) => field.onChange(value === NONE ? null : Number(value))}
          >
            <FormControl>
              <SelectTrigger>
                <SelectValue placeholder="選択してください" />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {emptyLabel && <SelectItem value={NONE}>{emptyLabel}</SelectItem>}
              {options.map((option) => (
                <SelectItem key={option.id} value={String(option.id)}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
