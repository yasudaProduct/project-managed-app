"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import type { ExternalKeyKind } from "@/types/external-import";
import { saveKeyMapping } from "../actions/key-mapping-actions";
import { useKeyTargets } from "../hooks/use-key-targets";
import { KeyTargetPicker } from "./key-target-picker";

/** キーの種類ごとの呼び名 */
const KIND_TEXT: Record<ExternalKeyKind, { keyLabel: string; targetLabel: string; noun: string }> = {
  USER: { keyLabel: "利用者キー", targetLabel: "当システムの利用者", noun: "利用者" },
  PROJECT: { keyLabel: "プロジェクトキー", targetLabel: "当システムの WBS", noun: "WBS" },
};

type Props = {
  sourceId: number;
  sourceName: string;
  /** キーの種類（USER: 利用者キー → 利用者、PROJECT: プロジェクトキー → WBS） */
  kind: ExternalKeyKind;
  /** 対応づけるキー。null のときは閉じている */
  externalKey: string | null;
  onClose: () => void;
  /** 対応を登録したあとに呼ぶ */
  onSaved: () => void;
};

/** 取り込みの確認の途中で、対応づかないキーを、当システムの利用者や WBS に対応づける */
export function KeyMappingDialog({ sourceId, sourceName, kind, externalKey, onClose, onSaved }: Props) {
  const text = KIND_TEXT[kind];
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [internalId, setInternalId] = useState("");
  const { data: targets = [], isLoading } = useKeyTargets(kind, externalKey !== null);

  const close = () => {
    setInternalId("");
    onClose();
  };

  const handleSave = () => {
    if (externalKey === null || internalId === "") return;
    startTransition(async () => {
      const result = await saveKeyMapping({ sourceId, kind, externalKey, internalId });
      if (!result.success) {
        toast({ title: "対応を登録できません", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: `「${externalKey}」の対応を登録しました` });
      close();
      onSaved();
    });
  };

  return (
    <Dialog open={externalKey !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {text.keyLabel}「{externalKey}」を対応づける
          </DialogTitle>
          <DialogDescription>
            「{sourceName}」のファイルに出てくるこのキーを、{text.targetLabel}に対応づけます。次の取り込みからも、この対応を使います。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="key-mapping-target">{text.targetLabel}</Label>
          <KeyTargetPicker id="key-mapping-target" targets={targets} value={internalId} onSelect={setInternalId} isLoading={isLoading} noun={text.noun} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            キャンセル
          </Button>
          <Button onClick={handleSave} disabled={internalId === "" || isPending}>
            対応づける
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
