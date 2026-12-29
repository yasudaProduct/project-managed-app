import { BUFFER_RISK_STATUS_LABELS, type BufferRiskStatus } from "@/types/buffer";

/** 発生したリスクの選択肢。未発生でないものは、状態を添えて示す */
export function toRiskOptions(
  risks: ReadonlyArray<{ id: number; title: string; status: BufferRiskStatus }>
): { id: number; name: string }[] {
  return risks.map(({ id, title, status }) => ({
    id,
    name: status === "OPEN" ? title : `${title}（${BUFFER_RISK_STATUS_LABELS[status]}）`,
  }));
}
