import { Badge } from "@/components/ui/badge";
import type { BufferTrajectoryPoint, EvmBufferStatus } from "@/applications/evm/evm-dashboard-dto";

type BufferZone = BufferTrajectoryPoint["zone"];

/** 判定の表示名（docs/specs/15-buffer.md 9章） */
export const BUFFER_ZONE_LABELS: Record<BufferZone, string> = { healthy: "健全", warning: "注意", critical: "危険" };

const ZONE_CLASS_NAMES: Record<BufferZone, string> = {
  healthy: "bg-green-500 hover:bg-green-500",
  warning: "bg-yellow-500 hover:bg-yellow-500",
  critical: "bg-red-600 hover:bg-red-600",
};

/** バッファの判定。計画が未確定なら「未確定」と示す */
export function BufferStatusBadge({ buffer }: { buffer: EvmBufferStatus }) {
  if (buffer.status === "UNCONFIRMED") return <Badge variant="outline">未確定</Badge>;
  return <Badge className={ZONE_CLASS_NAMES[buffer.zone]}>{BUFFER_ZONE_LABELS[buffer.zone]}</Badge>;
}
