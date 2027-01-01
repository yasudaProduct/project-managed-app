"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { RefreshCcw, ChevronDown } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import GeppoImportModal from "./geppo-import-modal";
import { WbsImportPreviewDialog } from "./wbs-import-preview-dialog";
import type { ConfirmedWbsImport } from "./wbs-import-preview-parts";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { createImportJob } from "@/features/import-job/actions/import-job-actions";
import { previewWbsImport } from "@/features/import-job/actions/wbs-import-actions";
import type { WbsImportPreviewDto } from "@/types/wbs-import";
import type { WbsSyncMode } from "@/types/wbs-sync-mode";
import { WBS_IMPORT_MODE_LABELS } from "../utils/wbs-import-labels";

type Props = {
  wbsId: number;
  wbsName: string;
  onCreated?: (jobId: string) => void;
  onRefresh?: () => void;
};

/** 月報とWBSのインポートのボタン。WBSは、プレビューで内容を確認してから取り込む */
export default function WbsImportJobButtons({
  wbsId,
  wbsName,
  onCreated,
  onRefresh,
}: Props) {
  const [creating, setCreating] = useState(false);
  const [geppoModalOpen, setGeppoModalOpen] = useState(false);
  // 開いているプレビューのモード（閉じている間は null）と、その内容（読み込み中は null）
  const [previewMode, setPreviewMode] = useState<WbsSyncMode | null>(null);
  const [preview, setPreview] = useState<WbsImportPreviewDto | null>(null);
  // 閉じた後や開き直した後に届いた、古いプレビューを表示しないための番号
  const previewRequestId = useRef(0);

  const closePreview = () => {
    previewRequestId.current += 1;
    setPreviewMode(null);
    setPreview(null);
  };

  const openPreview = async (mode: WbsSyncMode) => {
    const requestId = ++previewRequestId.current;
    setPreviewMode(mode);
    setPreview(null);

    const result = await previewWbsImport(wbsId, mode);
    if (requestId !== previewRequestId.current) return;
    if (result.success) {
      setPreview(result.data);
      return;
    }
    closePreview();
    toast({
      title: "プレビューを表示できません",
      description: result.error,
      variant: "destructive",
    });
  };

  const executeImport = async (syncMode: WbsSyncMode, confirmed: ConfirmedWbsImport) => {
    setCreating(true);
    try {
      const result = await createImportJob({
        type: "WBS",
        wbsId,
        options: { syncMode, ...confirmed },
      });
      if (result.success) {
        closePreview();
        toast({
          title: "ジョブ作成",
          description: `WBSのインポート（${WBS_IMPORT_MODE_LABELS[syncMode]}）のジョブを作成しました。結果は「インポートジョブ管理」で確認できます。`,
        });
        onCreated?.(result.data.id);
        onRefresh?.();
      } else {
        toast({
          title: "エラー",
          description: result.error,
          variant: "destructive",
        });
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setGeppoModalOpen(true)}
          disabled={creating}
        >
          <RefreshCcw className="h-4 w-4" /> 月報
        </Button>
        {/* modal だと、メニューが閉じるアニメーションの間にプレビューのダイアログも閉じたとき（すぐにエラーになった場合）、Radix が body の pointer-events: none を戻さず、画面を操作できなくなる */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={creating}>
              <RefreshCcw className="h-4 w-4" /> WBS
              <ChevronDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => openPreview("diff")}>
              WBSをインポート（差分）
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openPreview("replace")}>
              WBSをインポート（洗い替え）
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {onRefresh && (
          <Button variant="outline" size="sm" onClick={onRefresh}>
            <RefreshCcw className="h-4 w-4" /> 更新
          </Button>
        )}
      </div>
      <GeppoImportModal
        open={geppoModalOpen}
        onOpenChange={setGeppoModalOpen}
        wbsName={wbsName}
        onCreated={onCreated}
        onRefresh={onRefresh}
      />
      {previewMode && (
        <WbsImportPreviewDialog
          mode={previewMode}
          preview={preview}
          isSubmitting={creating}
          onClose={closePreview}
          onExecute={(confirmed) => executeImport(previewMode, confirmed)}
        />
      )}
    </>
  );
}
