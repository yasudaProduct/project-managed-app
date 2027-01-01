"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Loader2,
  Play,
  XCircle,
  RefreshCcw,
  Radio,
  AlertCircle,
} from "lucide-react";
import { toast } from "@/hooks/use-toast";
import {
  getImportJobs,
  executeImportJob,
  cancelImportJob,
} from "../actions/import-job-actions";
import type { ImportJobDto as Job } from "@/types/import-job";
import { WBS_IMPORT_MODE_LABELS } from "../utils/wbs-import-labels";

type GeppoImportError = {
  memberId: string;
  projectId?: string;
  date: string;
  errorType:
  | "USER_NOT_FOUND"
  | "PROJECT_NOT_FOUND"
  | "TASK_NOT_FOUND"
  | "INVALID_DATA"
  | "DB_ERROR";
  message: string;
  originalData?: unknown;
};

type GeppoImportValidation = {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  userMapping: Record<string, unknown>;
  projectMapping: Record<string, unknown>;
  taskMapping: Record<string, unknown>;
  statistics: Record<string, unknown>;
};

/**
 * 完了時にジョブへ保存される件数サマリ（GEPPO/WBSで項目が異なる）。
 * replaceモードの削除件数が見えないと「消えすぎ/消えなさすぎ」に気づけないため表示する。
 */
type ImportJobCounts = {
  totalGeppoRecords?: number;
  totalWorkRecords?: number;
  successCount?: number;
  errorCount?: number;
  createdCount?: number;
  updatedCount?: number;
  deletedCount?: number;
  skippedCount?: number;
  recordCount?: number;
  addedCount?: number;
  changedCount?: number;
  unchangedCount?: number;
};

const COUNT_LABELS: Array<{ key: keyof ImportJobCounts; label: string }> = [
  { key: "totalGeppoRecords", label: "月報行" },
  { key: "recordCount", label: "対象行" },
  { key: "totalWorkRecords", label: "変換件数" },
  { key: "createdCount", label: "作成" },
  { key: "addedCount", label: "追加" },
  { key: "changedCount", label: "変更" },
  { key: "unchangedCount", label: "変更なし" },
  { key: "updatedCount", label: "更新" },
  { key: "deletedCount", label: "削除" },
  { key: "skippedCount", label: "スキップ" },
  { key: "errorCount", label: "エラー" },
];

/** 種別（WBSのインポートはモードも示す） */
const typeLabel = (job: Job) => {
  if (job.type === "WBS") return `WBS${job.syncMode ? `（${WBS_IMPORT_MODE_LABELS[job.syncMode]}）` : ""}`;
  if (job.type === "SCHEDULE") return "スケジュール";
  if (job.type === "WORK_RECORD") return "作業実績（ファイル）";
  return "月報";
};

/** 一覧に示す進み具合。WBSのインポートは、完了後に内容の要約を示す */
const progressText = (job: Job) => {
  if (job.totalRecords > 0) {
    return `${job.processedRecords}/${job.totalRecords} 成功:${job.successCount} エラー:${job.errorCount}`;
  }
  if (job.status === "RUNNING") return "実行中...";
  const counts = job.result as ImportJobCounts | undefined;
  if (job.type === "WBS" && counts?.changedCount !== undefined) {
    return `追加 ${counts.addedCount ?? 0}件・変更 ${counts.changedCount}件・削除 ${counts.deletedCount ?? 0}件`;
  }
  return "-";
};

export default function ImportJobsClient() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(false);
  const [subscribingJobId, setSubscribingJobId] = useState<string | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());

  const fetchJobs = async () => {
    setLoading(true);

    try {
      const data = await getImportJobs();
      setJobs(data);
    } catch (error) {
      toast({
        title: "エラー",
        description:
          error instanceof Error ? error.message : "ジョブの取得に失敗しました",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs();
  }, []);

  // SSEで状態を購読
  useEffect(() => {
    if (!subscribingJobId) return;
    const eventSource = new EventSource(
      `/api/import-jobs/${subscribingJobId}/stream`
    );
    eventSource.onmessage = (e) => {
      try {
        const payload = JSON.parse(e.data);
        if (payload.type === "job_update" && payload.job) {
          setJobs((prev) =>
            prev.map((j) =>
              j.id === subscribingJobId ? { ...j, ...payload.job } : j
            )
          );
        }
      } catch { }
    };
    eventSource.onerror = () => {
      eventSource.close();
    };
    return () => eventSource.close();
  }, [subscribingJobId]);

  const statusBadge = (job: Job) => {
    const { status } = job;
    const color =
      status === "COMPLETED"
        ? "bg-green-100 text-green-700"
        : status === "FAILED"
          ? "bg-red-100 text-red-700"
          : status === "RUNNING"
            ? "bg-blue-100 text-blue-700"
            : status === "CANCELLED"
              ? "bg-gray-100 text-gray-700"
              : "bg-yellow-100 text-yellow-700";

    const hasDetails =
      job.errorCount > 0 ||
      !!job.errorDetails ||
      // 成功時も取込結果（作成/更新/削除件数）を開いて確認できるようにする
      !!job.result;
    const isClickable =
      (status === "FAILED" || status === "COMPLETED") && hasDetails;

    return (
      <Badge
        className={`${color} rounded ${isClickable ? "cursor-pointer hover:opacity-80" : ""
          }`}
        onClick={isClickable ? () => toggleRowExpansion(job.id) : undefined}
      >
        {statusName(status)}
      </Badge>
    );
  };

  const statusName = (status: Job["status"]) => {
    return status === "COMPLETED"
      ? "完了"
      : status === "FAILED"
        ? "失敗"
        : status === "RUNNING"
          ? "実行中"
          : status === "CANCELLED"
            ? "キャンセル"
            : status === "PENDING"
              ? "実行待ち"
              : "不明";
  };

  const startJob = async (id: string) => {
    const result = await executeImportJob(id);
    if (result.success) {
      if (result.data.isQueued) {
        toast({
          title: "実行待ち",
          description: "他のインポートジョブが実行中のため、完了後に順番に実行されます。",
        });
      } else {
        setSubscribingJobId(id);
      }
      fetchJobs();
    } else {
      toast({
        title: "エラー",
        description: result.error,
        variant: "destructive",
      });
    }
  };

  const cancelJob = async (id: string) => {
    const result = await cancelImportJob(id);
    if (!result.success) {
      toast({
        title: "エラー",
        description: result.error,
        variant: "destructive",
      });
    }
    fetchJobs();
  };

  const columns = useMemo(
    () => [
      { key: "target", label: "対象" },
      { key: "type", label: "種別" },
      { key: "executor", label: "実行者" },
      { key: "status", label: "状態" },
      { key: "progress", label: "進捗" },
      { key: "createdAt", label: "作成" },
      { key: "startedAt", label: "開始" },
      { key: "completedAt", label: "完了" },
      { key: "actions", label: "操作" },
    ],
    []
  );

  const toggleRowExpansion = (jobId: string) => {
    setExpandedRows((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(jobId)) {
        newSet.delete(jobId);
      } else {
        newSet.add(jobId);
      }
      return newSet;
    });
  };

  /** 取込結果の件数サマリ（削除件数を含む）をレンダリング */
  const renderResultCounts = (job: Job) => {
    const counts = job.result as ImportJobCounts | undefined;
    if (!counts) return null;

    const entries = COUNT_LABELS.filter(
      ({ key }) => typeof counts[key] === "number"
    );
    if (entries.length === 0) return null;

    return (
      <div className="mb-4">
        <h4 className="font-semibold text-sm mb-2">取込結果</h4>
        <div className="flex flex-wrap gap-2">
          {entries.map(({ key, label }) => (
            <Badge key={key} variant="outline" className="text-xs font-normal">
              {label}: {counts[key]}
            </Badge>
          ))}
        </div>
        {counts.deletedCount === 0 && (counts.createdCount ?? 0) > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            削除0件で作成が発生しています。再取込の場合は既存実績が置換されず
            二重計上になっていないか確認してください。
          </p>
        )}
      </div>
    );
  };

  // 取込結果・エラー詳細をレンダリング
  const renderErrorDetails = (job: Job) => {
    if (!job.errorDetails && !job.result) return null;

    // job.result は成功時は件数サマリ、バリデーション失敗時は検証結果が入る。
    // 件数サマリを検証結果として読むと errors が undefined で落ちるため、形で判別する。
    const rawResult = job.result as Partial<GeppoImportValidation> | undefined;
    const validation =
      rawResult && Array.isArray(rawResult.errors)
        ? (rawResult as GeppoImportValidation)
        : undefined;
    const errors = job.errorDetails as
      | { errors?: GeppoImportError[] }
      | undefined;

    return (
      <div className="p-4 bg-gray-50 border-t">
        {renderResultCounts(job)}
        {validation && !validation.isValid && (
          <div className="mb-4">
            <h4 className="font-semibold text-sm mb-2 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-red-500" />
              バリデーションエラー
            </h4>
            {validation.errors.length > 0 && (
              <div className="mb-2">
                <p className="text-sm font-medium text-red-600 mb-1">エラー:</p>
                <ul className="list-disc list-inside text-sm text-red-600 space-y-1">
                  {validation.errors.map((error, idx) => (
                    <li key={idx}>{error}</li>
                  ))}
                </ul>
              </div>
            )}
            {validation.warnings.length > 0 && (
              <div>
                <p className="text-sm font-medium text-yellow-600 mb-1">
                  警告:
                </p>
                <ul className="list-disc list-inside text-sm text-yellow-600 space-y-1">
                  {validation.warnings.map((warning, idx) => (
                    <li key={idx}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {errors?.errors && errors.errors.length > 0 && (
          <div>
            <h4 className="font-semibold text-sm mb-2">実行時エラー詳細</h4>
            <div className="max-h-60 overflow-y-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-1 px-2">メンバーID</th>
                    <th className="text-left py-1 px-2">日付</th>
                    <th className="text-left py-1 px-2">エラータイプ</th>
                    <th className="text-left py-1 px-2">メッセージ</th>
                  </tr>
                </thead>
                <tbody>
                  {(errors.errors as GeppoImportError[]).map((error, idx) => (
                    <tr key={idx} className="border-b">
                      <td className="py-1 px-2">{error.memberId}</td>
                      <td className="py-1 px-2">{error.date}</td>
                      <td className="py-1 px-2">
                        <Badge variant="outline" className="text-xs">
                          {error.errorType}
                        </Badge>
                      </td>
                      <td className="py-1 px-2">{error.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!!job.errorDetails && !errors?.errors && (
          <div>
            <h4 className="font-semibold text-sm mb-2">エラー詳細</h4>
            <pre className="text-xs bg-white p-2 rounded border overflow-x-auto">
              {JSON.stringify(job.errorDetails, null, 2)}
            </pre>
          </div>
        )}
      </div>
    );
  };

  return (
    <Card className="rounded-none shadow-none">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg">インポートジョブ</CardTitle>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={fetchJobs}>
              <RefreshCcw className="h-4 w-4" />
              更新
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-gray-50">
                {columns.map((col) => (
                  <TableHead key={col.key} className="font-semibold">
                    {col.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell
                    colSpan={columns.length}
                    className="text-center text-gray-500 py-6"
                  >
                    <Loader2 className="inline h-4 w-4 animate-spin" />{" "}
                    読み込み中...
                  </TableCell>
                </TableRow>
              ) : jobs.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={columns.length}
                    className="text-center text-gray-500 py-6"
                  >
                    ジョブがありません
                  </TableCell>
                </TableRow>
              ) : (
                jobs.map((job) => {
                  const isExpanded = expandedRows.has(job.id);

                  return (
                    <Fragment key={job.id}>
                      <TableRow>
                        <TableCell className="font-mono text-xs">
                          {job.wbsName || job.wbsId
                            ? `${job.wbsName ?? job.wbsId}`
                            : ""}
                        </TableCell>
                        <TableCell>{typeLabel(job)}</TableCell>
                        <TableCell>{job.executorName ?? "—"}</TableCell>
                        <TableCell>{statusBadge(job)}</TableCell>
                        <TableCell>{progressText(job)}</TableCell>
                        <TableCell>
                          {new Date(job.createdAt).toLocaleString()}
                        </TableCell>
                        <TableCell>
                          {job.startedAt
                            ? new Date(job.startedAt).toLocaleString()
                            : "-"}
                        </TableCell>
                        <TableCell>
                          {job.completedAt
                            ? new Date(job.completedAt).toLocaleString()
                            : "-"}
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-2">
                            {job.status === "PENDING" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => startJob(job.id)}
                              >
                                <Play className="h-4 w-4" /> 実行
                              </Button>
                            )}
                            {job.status === "RUNNING" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setSubscribingJobId(job.id)}
                              >
                                <Radio className="h-4 w-4" /> 監視
                              </Button>
                            )}
                            {(job.status === "PENDING" ||
                              job.status === "RUNNING") && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => cancelJob(job.id)}
                                >
                                  <XCircle className="h-4 w-4" /> キャンセル
                                </Button>
                              )}
                          </div>
                        </TableCell>
                      </TableRow>
                      {isExpanded && (
                        <TableRow>
                          <TableCell colSpan={columns.length} className="p-0">
                            {renderErrorDetails(job)}
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
