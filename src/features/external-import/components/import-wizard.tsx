"use client";

import { useState, useTransition } from "react";
import { useToast } from "@/hooks/use-toast";
import { IMPORT_TARGET_LABELS, type ImportPreviewDto, type ImportSourceOptionDto, type ImportTarget } from "@/types/external-import";
import { discardImportUpload, executeImport, previewImport, uploadImportFile } from "../actions/external-import-actions";
import type { ImportPeriodValues } from "../schemas";
import { ImportFileStep } from "./import-file-step";
import { ImportPreviewStep } from "./import-preview-step";
import { ImportResultStep } from "./import-result-step";

type Props = {
  target: ImportTarget;
  sources: ImportSourceOptionDto[];
  /** 取り込んだ結果を見るページ */
  resultHref: string;
  resultLabel: string;
};

const STEPS = ["ファイルを選ぶ", "内容を確認する", "取り込む"];

/** ファイルの取り込み: ファイルを選ぶ → 内容を確認する → 取り込む */
export function ImportWizard({ target, sources, resultHref, resultLabel }: Props) {
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [preview, setPreview] = useState<ImportPreviewDto | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);

  const currentStep = jobId ? 2 : preview ? 1 : 0;
  const showError = (description: string) =>
    toast({ title: `${IMPORT_TARGET_LABELS[target]}を取り込めません`, description, variant: "destructive" });

  const handleSelectFile = (file: File, sourceId: number | null) => {
    const formData = new FormData();
    formData.set("target", target);
    formData.set("sourceId", sourceId === null ? "" : String(sourceId));
    formData.set("file", file);
    startTransition(async () => {
      const result = await uploadImportFile(formData);
      if (result.success) setPreview(result.data);
      else showError(result.error);
    });
  };

  /** 計画を立て直す。期間を省くと、ファイルの日付の範囲を期間にする */
  const refreshPreview = (period?: ImportPeriodValues) => {
    if (!preview) return;
    startTransition(async () => {
      const result = await previewImport({ uploadId: preview.uploadId, period });
      if (result.success) setPreview(result.data);
      else showError(result.error);
    });
  };

  /**
   * キーの対応を登録したら、計画を立て直す。
   * 期間を変えていなければ、新しく対応づいた行の日付も入るように、期間を決め直す
   */
  const handleKeyMappingSaved = () => {
    if (!preview) return;
    const { period, fileDateRange } = preview;
    const isDefaultPeriod = period === null || (fileDateRange?.from === period.from && fileDateRange?.to === period.to);
    refreshPreview(isDefaultPeriod ? undefined : period);
  };

  const handleExecute = () => {
    if (!preview?.period) return;
    const { uploadId, period, digest } = preview;
    startTransition(async () => {
      const result = await executeImport({ uploadId, period, digest });
      if (result.success) setJobId(result.data.jobId);
      else showError(result.error);
    });
  };

  const restart = () => {
    setPreview(null);
    setJobId(null);
  };

  /** 取り込まずにやめる。受け取ったファイルをサーバーに残さない */
  const handleDiscard = () => {
    const uploadId = preview?.uploadId;
    restart();
    if (uploadId) startTransition(async () => void (await discardImportUpload(uploadId)));
  };

  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap gap-2 text-sm">
        {STEPS.map((label, index) => (
          <li
            key={label}
            aria-current={index === currentStep ? "step" : undefined}
            className={`rounded-full border px-3 py-1 ${
              index === currentStep ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground"
            }`}
          >
            {index + 1}. {label}
          </li>
        ))}
      </ol>

      {jobId ? (
        <ImportResultStep jobId={jobId} resultHref={resultHref} resultLabel={resultLabel} onRestart={restart} />
      ) : preview ? (
        <ImportPreviewStep
          preview={preview}
          isBusy={isPending}
          onChangePeriod={refreshPreview}
          onKeyMappingSaved={handleKeyMappingSaved}
          onExecute={handleExecute}
          onBack={handleDiscard}
        />
      ) : (
        <ImportFileStep sources={sources} isUploading={isPending} onSelectFile={handleSelectFile} />
      )}
    </div>
  );
}
