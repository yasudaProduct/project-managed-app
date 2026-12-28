import type { ReactNode } from "react";

/** 内訳のカードの1行（左に項目、右に量） */
export function BreakdownRow({ label, value }: { label: ReactNode; value: string }) {
  return (
    <div className="flex justify-between gap-4" data-breakdown-row>
      {typeof label === "string" ? <span>{label}</span> : label}
      <span className="shrink-0">{value}</span>
    </div>
  );
}
