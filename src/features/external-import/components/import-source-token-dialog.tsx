"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Check, Copy } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import type { ImportSourceListItemDto } from "@/types/external-import";
import { formatDate } from "@/utils/date-util";
import { issueImportSourceToken, revokeImportSourceToken } from "../actions/import-token-actions";

type Props = {
  /** トークンを管理する送信元。null のときは閉じている */
  source: ImportSourceListItemDto | null;
  onClose: () => void;
};

/** API の呼び出し方の例。トークンは、呼び出す側で環境変数などに入れて使う */
function exampleOf(source: ImportSourceListItemDto): string {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  if (source.isBuiltin) {
    return [
      `curl -X POST "${origin}/api/import-jobs" \\`,
      `  -H "Authorization: Bearer $IMPORT_TOKEN" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -d '{"type":"GEPPO","targetMonth":"2027-01"}'`,
    ].join("\n");
  }
  return [
    `curl -X POST "${origin}/api/imports/work-record?from=2027-01-01&to=2027-01-31" \\`,
    `  -H "Authorization: Bearer $IMPORT_TOKEN" \\`,
    `  --data-binary @work.csv`,
  ].join("\n");
}

/** 送信元の API トークンの発行・無効化。トークンは、発行した直後に一度だけ表示する */
export function ImportSourceTokenDialog({ source, onClose }: Props) {
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  const close = () => {
    setIssuedToken(null);
    setIsCopied(false);
    onClose();
  };

  const handleIssue = () => {
    if (!source) return;
    startTransition(async () => {
      const result = await issueImportSourceToken(source.id);
      if (!result.success) {
        toast({ title: "API トークンを発行できません", description: result.error, variant: "destructive" });
        return;
      }
      setIssuedToken(result.data.token);
      setIsCopied(false);
    });
  };

  const handleRevoke = () => {
    if (!source) return;
    startTransition(async () => {
      const result = await revokeImportSourceToken(source.id);
      if (!result.success) {
        toast({ title: "API トークンを無効にできません", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: `「${source.name}」の API トークンを無効にしました` });
      close();
    });
  };

  const handleCopy = async () => {
    if (!issuedToken) return;
    try {
      await navigator.clipboard.writeText(issuedToken);
      setIsCopied(true);
    } catch {
      toast({ title: "コピーできませんでした", description: "トークンを選んで、手でコピーしてください。", variant: "destructive" });
    }
  };

  return (
    <Dialog open={source !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>「{source?.name}」の API トークン</DialogTitle>
          <DialogDescription>
            外部システムやスクリプトが、API でこの送信元として
            {source?.isBuiltin ? "月報のデータベースからの取り込みを実行する" : "ファイルを送る"}
            ときに使います。トークンを持つ人は、この送信元としてデータを置き換えられます。
          </DialogDescription>
        </DialogHeader>

        {issuedToken ? (
          <div className="space-y-4">
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>トークンは、いまだけ表示します</AlertTitle>
              <AlertDescription>
                この画面を閉じると、二度と表示できません。コピーして、呼び出す側の安全な場所（環境変数や、秘密情報の保管の仕組み）に保存してください。
              </AlertDescription>
            </Alert>
            <div className="space-y-2">
              <Label htmlFor="issued-token">API トークン</Label>
              <div className="flex gap-2">
                <Input id="issued-token" readOnly value={issuedToken} className="font-mono text-sm" onFocus={(event) => event.target.select()} />
                <Button type="button" variant="outline" onClick={handleCopy}>
                  {isCopied ? <Check className="mr-1 h-4 w-4" /> : <Copy className="mr-1 h-4 w-4" />}
                  {isCopied ? "コピーしました" : "コピー"}
                </Button>
              </div>
            </div>
            {source && (
              <div className="space-y-2">
                <div className="text-sm font-medium">呼び出し方の例</div>
                <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{exampleOf(source)}</pre>
                <p className="text-xs text-muted-foreground">
                  <code>IMPORT_TOKEN</code> に、上のトークンを入れます。くわしくは <code>docs/IMPORT_API_DOCS.md</code> を参照してください。
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            {source?.token ? (
              <>
                <p>
                  発行済み（{formatDate(new Date(source.token.issuedAt), "YYYY/MM/DD HH:mm:ss")}
                  {source.token.issuedByName ? ` ${source.token.issuedByName}` : ""}）
                </p>
                <p className="text-muted-foreground">
                  発行し直すと、いまのトークンは使えなくなります。呼び出す側の設定も、新しいトークンに変えてください。
                </p>
              </>
            ) : (
              <p className="text-muted-foreground">まだ発行していません。発行するまで、この送信元として API を呼ぶことはできません。</p>
            )}
          </div>
        )}

        <DialogFooter>
          {issuedToken ? (
            <Button onClick={close}>閉じる</Button>
          ) : (
            <>
              {source?.token && (
                <Button type="button" variant="outline" className="text-destructive" onClick={handleRevoke} disabled={isPending}>
                  無効にする
                </Button>
              )}
              <Button type="button" variant="outline" onClick={close}>
                キャンセル
              </Button>
              <Button onClick={handleIssue} disabled={isPending}>
                {source?.token ? "発行し直す" : "発行する"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
