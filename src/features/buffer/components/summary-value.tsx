import { cn } from "@/utils/utils";

type SummaryValueProps = {
  label: string;
  value: string;
  /** 足りない量か（目立たせる） */
  isShort?: boolean;
};

/** 項目名と値（dl の中で使う） */
export function SummaryValue({ label, value, isShort = false }: SummaryValueProps) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("text-lg font-semibold", isShort && "text-destructive")}>{value}</dd>
    </div>
  );
}
