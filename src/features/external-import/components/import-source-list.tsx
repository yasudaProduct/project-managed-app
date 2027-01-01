"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { IMPORT_TARGET_LABELS, ImportTargets, type ImportSourceListItemDto, type ImportTarget } from "@/types/external-import";
import { formatDate } from "@/utils/date-util";
import { deleteImportSource } from "../actions/import-settings-actions";
import { keyMappingsPath, mappingEditorPath } from "../utils/target-slug";
import { ImportSourceFormDialog } from "./import-source-form-dialog";
import { ImportSourceTokenDialog } from "./import-source-token-dialog";

const TARGETS = Object.values(ImportTargets) as ImportTarget[];

type Props = { sources: ImportSourceListItemDto[] };

/** 送信元の一覧。送信元 × 対象ごとに、マッピングの設定へ進む */
export function ImportSourceList({ sources }: Props) {
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<ImportSourceListItemDto | null>(null);
  const [deleting, setDeleting] = useState<ImportSourceListItemDto | null>(null);
  // 一覧が更新されたら、開いているダイアログにも新しい内容を出すため、ID で持つ
  const [tokenSourceId, setTokenSourceId] = useState<number | null>(null);

  const openForm = (source: ImportSourceListItemDto | null) => {
    setEditing(source);
    setIsFormOpen(true);
  };

  const handleDelete = () => {
    if (!deleting) return;
    const target = deleting;
    startTransition(async () => {
      const result = await deleteImportSource(target.id);
      if (result.success) toast({ title: `送信元「${target.name}」を削除しました` });
      else toast({ title: "送信元を削除できません", description: result.error, variant: "destructive" });
      setDeleting(null);
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => openForm(null)}>
          <Plus className="mr-1 h-4 w-4" />
          送信元を追加
        </Button>
      </div>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>送信元</TableHead>
              {TARGETS.map((target) => (
                <TableHead key={target}>{IMPORT_TARGET_LABELS[target]}のマッピング</TableHead>
              ))}
              <TableHead>キーの対応表</TableHead>
              <TableHead>API トークン</TableHead>
              <TableHead className="w-28" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sources.length === 0 && (
              <TableRow>
                <TableCell colSpan={TARGETS.length + 4} className="py-8 text-center text-muted-foreground">
                  送信元がありません。「送信元を追加」から登録してください。
                </TableCell>
              </TableRow>
            )}
            {sources.map((source) => (
              <TableRow key={source.id}>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    {source.name}
                    {source.isBuiltin && (
                      <Badge variant="outline" className="font-normal text-muted-foreground">
                        月報のデータベースからの取り込みで使用
                      </Badge>
                    )}
                  </div>
                  {source.description && <div className="text-sm text-muted-foreground">{source.description}</div>}
                </TableCell>
                {TARGETS.map((target) => {
                  const mapping = source.mappings.find((item) => item.target === target);
                  return (
                    <TableCell key={target}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button asChild size="sm" variant={mapping ? "outline" : "secondary"}>
                          <Link href={mappingEditorPath(source.id, target)}>{mapping ? "編集" : "設定する"}</Link>
                        </Button>
                        <span className="text-xs text-muted-foreground">
                          {mapping
                            ? `設定済み（${formatDate(new Date(mapping.updatedAt), "YYYY/MM/DD")}${
                                mapping.updatedByName ? ` ${mapping.updatedByName}` : ""
                              }）`
                            : "未設定"}
                        </span>
                      </div>
                    </TableCell>
                  );
                })}
                <TableCell>
                  <Button asChild size="sm" variant="outline">
                    <Link href={keyMappingsPath(source.id)}>開く</Link>
                  </Button>
                </TableCell>
                <TableCell>
                  {/*
                    月報のデータベースからの取り込み（POST /api/import-jobs）は、認証しない
                    （このアプリは社内のネットワークでだけ使うため。2027-01 の判断）。
                    使い道のないトークンを発行させないよう、送信元「月報（MySQL）」には発行のボタンを出さない。
                    認証を戻すときは、この分岐を外して、どの送信元にもボタンを出す（route.ts のコメントを参照）。
                  */}
                  {source.isBuiltin ? (
                    <span className="text-xs text-muted-foreground">不要（認証なしで実行できます）</span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="outline" aria-label={`${source.name} の API トークン`} onClick={() => setTokenSourceId(source.id)}>
                        管理
                      </Button>
                      <span className="text-xs text-muted-foreground">
                        {source.token ? `発行済み（${formatDate(new Date(source.token.issuedAt), "YYYY/MM/DD")}）` : "未発行"}
                      </span>
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <Button size="icon" variant="ghost" aria-label={`${source.name} を変更`} onClick={() => openForm(source)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    {!source.isBuiltin && (
                      <Button size="icon" variant="ghost" aria-label={`${source.name} を削除`} onClick={() => setDeleting(source)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ImportSourceFormDialog open={isFormOpen} onOpenChange={setIsFormOpen} source={editing} />
      <ImportSourceTokenDialog source={sources.find((source) => source.id === tokenSourceId) ?? null} onClose={() => setTokenSourceId(null)} />

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>送信元「{deleting?.name}」を削除しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              この送信元のマッピングも削除されます。これまでに取り込んだデータは消えません。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={isPending}>
              削除する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
