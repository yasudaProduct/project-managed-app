import { formatBufferHours } from "@/utils/buffer-format";
import { formatDate } from "@/utils/date-util";

/** 基準の日程と工数の表示（例：2026/10/05 〜 2026/10/09、40h） */
export function formatBaseline(baseline: { startDate: string | Date; endDate: string | Date; manHours: number }): string {
  const [start, end] = [baseline.startDate, baseline.endDate].map((date) => formatDate(new Date(date), "YYYY/MM/DD"));
  return `${start} 〜 ${end}、${formatBufferHours(baseline.manHours)}`;
}
