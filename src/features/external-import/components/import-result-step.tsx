"use client";

import Link from "next/link";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useImportExecutionStatus } from "../hooks/use-import-execution-status";

type Props = {
  jobId: string;
  /** 取り込んだ結果を見るページ */
  resultHref: string;
  resultLabel: string;
  onRestart: () => void;
};

/** 手順3: 取り込みの実行の状況と結果 */
export function ImportResultStep({ jobId, resultHref, resultLabel, onRestart }: Props) {
  const { data, error } = useImportExecutionStatus(jobId);

  if (error) {
    return (
      <Alert variant="destructive">
        <XCircle className="h-4 w-4" />
        <AlertTitle>取り込みの状況を確認できませんでした</AlertTitle>
        <AlertDescription>
          {error.message} 取り込み自体は続いている場合があります。<Link href="/import-jobs" className="underline">インポートジョブ</Link>で確認してください。
        </AlertDescription>
      </Alert>
    );
  }

  if (!data || data.status === "PENDING" || data.status === "RUNNING") {
    return (
      <div className="flex items-center gap-3 rounded-lg border p-6">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span>{data?.status === "PENDING" ? "他の取り込みが終わるのを待っています..." : "取り込んでいます..."}</span>
      </div>
    );
  }

  if (data.status === "COMPLETED" && data.result) {
    const { result } = data;
    return (
      <div className="space-y-4">
        <Alert>
          <CheckCircle2 className="h-4 w-4" />
          <AlertTitle>取り込みが終わりました</AlertTitle>
          <AlertDescription>
            {result.period.from} 〜 {result.period.to} の範囲で、{result.createdCount.toLocaleString()} 件を登録し、
            それまでの {result.deletedCount.toLocaleString()} 件を置き換えました。
            {result.unmatchedRowCount + result.outOfPeriodCount > 0 &&
              `（取り込まなかった行: ${(result.unmatchedRowCount + result.outOfPeriodCount).toLocaleString()}）`}
          </AlertDescription>
        </Alert>
        <div className="flex gap-3">
          <Button asChild>
            <Link href={resultHref}>{resultLabel}</Link>
          </Button>
          <Button variant="outline" onClick={onRestart}>
            続けて取り込む
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Alert variant="destructive">
        <XCircle className="h-4 w-4" />
        <AlertTitle>取り込めませんでした</AlertTitle>
        <AlertDescription>{data.errorMessage ?? "取り込みが中止されました"}（データは書き換えていません）</AlertDescription>
      </Alert>
      <Button variant="outline" onClick={onRestart}>
        ファイルを選び直す
      </Button>
    </div>
  );
}
