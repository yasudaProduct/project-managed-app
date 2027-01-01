"use client";

import { useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { createImportSource, updateImportSource } from "../actions/import-settings-actions";
import { importSourceSchema, type ImportSourceValues } from "../schemas";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 変更する送信元。追加のときは null */
  source: { id: number; name: string; description: string | null } | null;
};

/** 送信元の追加・変更 */
export function ImportSourceFormDialog({ open, onOpenChange, source }: Props) {
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const form = useForm<ImportSourceValues>({
    resolver: zodResolver(importSourceSchema),
    values: { name: source?.name ?? "", description: source?.description ?? "" },
  });

  const onSubmit = (values: ImportSourceValues) => {
    startTransition(async () => {
      const result = source ? await updateImportSource(source.id, values) : await createImportSource(values);
      if (!result.success) {
        toast({ title: "送信元を保存できません", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: source ? "送信元を変更しました" : "送信元を追加しました" });
      form.reset();
      onOpenChange(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{source ? "送信元を変更" : "送信元を追加"}</DialogTitle>
          <DialogDescription>
            送信元は、データを渡してくる外部のシステムです。送信元ごとに、ファイルの読み替え方（マッピング）を設定します。
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>名前</FormLabel>
                  <FormControl>
                    <Input placeholder="例: 勤怠システム" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>説明（任意）</FormLabel>
                  <FormControl>
                    <Textarea rows={3} placeholder="例: 毎月初に出力する作業実績の CSV" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                キャンセル
              </Button>
              <Button type="submit" disabled={isPending}>
                保存
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
