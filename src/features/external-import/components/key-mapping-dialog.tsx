"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { saveKeyMapping } from "../actions/key-mapping-actions";
import { useUserKeyTargets } from "../hooks/use-key-targets";
import { KeyTargetPicker } from "./key-target-picker";

type Props = {
  sourceId: number;
  sourceName: string;
  /** 対応づける利用者キー。null のときは閉じている */
  externalKey: string | null;
  onClose: () => void;
  /** 対応を登録したあとに呼ぶ */
  onSaved: () => void;
};

/** 取り込みの確認の途中で、対応づかない利用者キーを、当システムの利用者に対応づける */
export function KeyMappingDialog({ sourceId, sourceName, externalKey, onClose, onSaved }: Props) {
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [userId, setUserId] = useState("");
  const { data: targets = [], isLoading } = useUserKeyTargets(externalKey !== null);

  const close = () => {
    setUserId("");
    onClose();
  };

  const handleSave = () => {
    if (externalKey === null || userId === "") return;
    startTransition(async () => {
      const result = await saveKeyMapping({ sourceId, kind: "USER", externalKey, internalId: userId });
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
          <DialogTitle>利用者キー「{externalKey}」を対応づける</DialogTitle>
          <DialogDescription>
            「{sourceName}」のファイルに出てくるこのキーを、当システムの利用者に対応づけます。次の取り込みからも、この対応を使います。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="key-mapping-user">当システムの利用者</Label>
          <KeyTargetPicker id="key-mapping-user" targets={targets} value={userId} onSelect={setUserId} isLoading={isLoading} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            キャンセル
          </Button>
          <Button onClick={handleSave} disabled={userId === "" || isPending}>
            対応づける
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
