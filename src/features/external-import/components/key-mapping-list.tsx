"use client";

import { useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Trash2 } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import type { ExternalKeyMappingDto } from "@/types/external-import";
import { formatDate } from "@/utils/date-util";
import { deleteKeyMapping, saveKeyMapping } from "../actions/key-mapping-actions";
import { useUserKeyTargets } from "../hooks/use-key-targets";
import { keyMappingFormSchema, type KeyMappingFormValues } from "../schemas";
import { KeyTargetPicker } from "./key-target-picker";

type Props = {
  sourceId: number;
  mappings: ExternalKeyMappingDto[];
};

/** 送信元のキーの対応表（利用者キー → 当システムの利用者）の一覧・登録・削除 */
export function KeyMappingList({ sourceId, mappings }: Props) {
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [deleting, setDeleting] = useState<ExternalKeyMappingDto | null>(null);
  const { data: targets = [], isLoading } = useUserKeyTargets();
  const form = useForm<KeyMappingFormValues>({
    resolver: zodResolver(keyMappingFormSchema),
    defaultValues: { externalKey: "", internalId: "" },
  });
  const userMappings = mappings.filter((mapping) => mapping.kind === "USER");

  const onSubmit = (values: KeyMappingFormValues) => {
    startTransition(async () => {
      const result = await saveKeyMapping({ sourceId, kind: "USER", ...values });
      if (!result.success) {
        toast({ title: "対応を登録できません", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: `「${values.externalKey.trim()}」の対応を登録しました` });
      form.reset();
    });
  };

  const handleDelete = () => {
    if (!deleting) return;
    const mapping = deleting;
    startTransition(async () => {
      const result = await deleteKeyMapping(sourceId, mapping.id);
      if (result.success) toast({ title: `「${mapping.externalKey}」の対応を削除しました` });
      else toast({ title: "対応を削除できません", description: result.error, variant: "destructive" });
      setDeleting(null);
    });
  };

  return (
    <div className="space-y-6">
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="rounded-lg border p-4">
          <div className="mb-3 font-medium">対応を登録する</div>
          <div className="grid items-start gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <FormField
              control={form.control}
              name="externalKey"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>外部の利用者キー</FormLabel>
                  <FormControl>
                    <Input placeholder="例: E-1001" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="internalId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>当システムの利用者</FormLabel>
                  <FormControl>
                    <KeyTargetPicker targets={targets} value={field.value} onSelect={field.onChange} isLoading={isLoading} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" disabled={isPending} className="sm:mt-8">
              登録
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">同じキーの対応がすでにあれば、上書きします。</p>
        </form>
      </Form>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>外部の利用者キー</TableHead>
              <TableHead>当システムの利用者</TableHead>
              <TableHead>更新</TableHead>
              <TableHead className="w-16" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {userMappings.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  登録した対応はありません。利用者キーがユーザーIDと同じなら、登録しなくても対応づきます。
                </TableCell>
              </TableRow>
            )}
            {userMappings.map((mapping) => (
              <TableRow key={mapping.id}>
                <TableCell className="font-mono">{mapping.externalKey}</TableCell>
                <TableCell>
                  {mapping.internalName ? (
                    <>
                      {mapping.internalName}
                      <span className="ml-2 font-mono text-xs text-muted-foreground">{mapping.internalId}</span>
                    </>
                  ) : (
                    <span className="text-destructive">利用者が見つかりません（{mapping.internalId}）</span>
                  )}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {formatDate(new Date(mapping.updatedAt), "YYYY/MM/DD")}
                  {mapping.updatedByName ? ` ${mapping.updatedByName}` : ""}
                </TableCell>
                <TableCell>
                  <Button size="icon" variant="ghost" aria-label={`${mapping.externalKey} の対応を削除`} onClick={() => setDeleting(mapping)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>「{deleting?.externalKey}」の対応を削除しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              次の取り込みから、このキーの行は対応づかなくなります。これまでに取り込んだデータは消えません。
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
