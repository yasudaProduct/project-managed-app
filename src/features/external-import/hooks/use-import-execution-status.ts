"use client";

import { useQuery } from "@tanstack/react-query";
import { getImportExecutionStatus } from "../actions/external-import-actions";
import type { ImportExecutionStatusDto } from "@/types/external-import";

const isFinished = (status: ImportExecutionStatusDto["status"]) =>
  status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";

/** 取り込みのジョブが終わるまで、状況を確認し続ける */
export function useImportExecutionStatus(jobId: string | null) {
  return useQuery({
    queryKey: ["external-import", "execution-status", jobId],
    enabled: jobId !== null,
    queryFn: async (): Promise<ImportExecutionStatusDto> => {
      const result = await getImportExecutionStatus(jobId as string);
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
    refetchInterval: (query) => (query.state.data && isFinished(query.state.data.status) ? false : 1000),
    gcTime: 0,
  });
}
