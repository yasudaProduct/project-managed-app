import type { Control, FieldPath, FieldValues } from "react-hook-form";
import { FormField, FormItem, FormMessage } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/utils/utils";

type RadioOption = { value: string; label: string; description?: string; disabled?: boolean };

type RadioFormFieldProps<T extends FieldValues> = {
  control: Control<T, unknown, unknown>;
  name: FieldPath<T>;
  label: string;
  options: RadioOption[];
  /** 選択肢を横に並べる（説明のない、短い選択肢のとき） */
  isInline?: boolean;
  /** ラベルを表示しない（囲みの見出しなどで、何を選ぶかが分かるとき）。読み上げには使う */
  isLabelHidden?: boolean;
};

/** ラベル・エラー付きの、1つだけ選ぶ選択肢 */
export function RadioFormField<T extends FieldValues>({
  control,
  name,
  label,
  options,
  isInline = false,
  isLabelHidden = false,
}: RadioFormFieldProps<T>) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          {!isLabelHidden && (
            <Label asChild>
              <span>{label}</span>
            </Label>
          )}
          <RadioGroup
            value={field.value ?? ""}
            onValueChange={field.onChange}
            name={field.name}
            aria-label={label}
            className={cn(isInline && "flex min-h-10 flex-wrap items-center gap-x-6 gap-y-2")}
          >
            {options.map((option) => (
              <label
                key={option.value}
                className={cn(
                  "flex cursor-pointer items-start gap-2 text-sm",
                  option.disabled && "cursor-not-allowed opacity-50"
                )}
              >
                <RadioGroupItem value={option.value} disabled={option.disabled} className="mt-0.5" />
                <span>
                  {option.label}
                  {option.description && <span className="ml-2 text-muted-foreground">{option.description}</span>}
                </span>
              </label>
            ))}
          </RadioGroup>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
